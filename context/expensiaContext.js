import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { initDB, runSQL, querySQL, queryOneSQL, inTransaction } from '../services/db'
import { syncOne } from '../services/syncService'
import { ErrorType } from '../services/apiService'
import { getIsOnline } from '../hooks/useNetworkStatus'
import { useAuth } from './authContext'
import { QK } from '../hooks/queries'
import Toast from 'react-native-toast-message'
import { es, en } from '../utils/languages'
import { getAuthLanguage } from '@utils/authLanguage'

export const ExpensiaContext = createContext(null)

function generateId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

function showToast(errorType, isLoggedIn, logoutFn, t) {
  if (!isLoggedIn) {
    if (errorType === null) Toast.show({ type: 'success', text1: t.savedLocal })
    else Toast.show({ type: 'error', text1: t.saveFailed })
    return
  }
  if (errorType === null) {
    Toast.show({ type: 'success', text1: t.savedSynced })
  } else if (errorType === ErrorType.NETWORK || errorType === ErrorType.SERVER) {
    console.log('error type', errorType)
    Toast.show({ type: 'info', text1: t.savedOfflineTitle, text2: t.savedOfflineSub })
  } else if (errorType === ErrorType.CLIENT) {
    Toast.show({ type: 'error', text1: t.serverErrorTitle, text2: t.serverErrorSub })
  } else if (errorType === ErrorType.SESSION_EXPIRED) {
    // The API layer already ended the session. Don't call logout: it wipes the
    // device, and this change is still queued for when the user logs back in.
    Toast.show({ type: 'error', text1: t.sessionExpiredTitle, text2: t.sessionExpiredSub })
  }
}

const ExpensiaContextProvider = ({ children }) => {
  const { isLoggedIn, backendUser, loading: authLoading, logout, needsOnboarding, finishOnboarding } = useAuth()
  const qc = useQueryClient()
  const [user, setUser] = useState(null)
  const [dbReady, setDbReady] = useState(false)

  // Toasts read the language when they show, not from the last render: the onboarding creates
  // the user and then its accounts in one go, before any render has the new user, so the
  // first "Saved" came out in Spanish whatever language was picked.
  const languageRef = useRef(user?.language)
  if (user?.language) languageRef.current = user.language
  const toastT = () => (languageRef.current === 'en' ? en : es).toast

  // ─── Invalidation ─────────────────────────────────────────────────────────

  function invalidateTransactionQueries() {
    qc.invalidateQueries({ queryKey: ['transactions'] })
    qc.invalidateQueries({ queryKey: ['transactionSearch'] })
    qc.invalidateQueries({ queryKey: ['filteredTransactions'] })
    qc.invalidateQueries({ queryKey: ['monthSummary'] })
    qc.invalidateQueries({ queryKey: ['calendarDots'] })
    qc.invalidateQueries({ queryKey: ['monthCategoryBreakdown'] })
    qc.invalidateQueries({ queryKey: ['dayTransactions'] })
    qc.invalidateQueries({ queryKey: ['transaction'] })
  }

  function invalidateAccountQueries() {
    qc.invalidateQueries({ queryKey: QK.accounts })
  }

  // ─── Bootstrap ────────────────────────────────────────────────────────────

  useEffect(() => {
    async function bootstrap() {
      await initDB()
      const row = await queryOneSQL('SELECT * FROM users LIMIT 1')
      setUser(row ?? null)
      setDbReady(true)
    }
    bootstrap()
  }, [])

  // Signed in to an existing account from the welcome screen: create the local profile from it,
  // so the guard shows the tabs. A new account goes through the onboarding instead, which makes
  // the profile with its accounts and cards (createUser).
  useEffect(() => {
    if (!dbReady || authLoading || !isLoggedIn || user || needsOnboarding) return

    let cancelled = false

    async function hydrateLocalUserFromSession() {
      const existing = await queryOneSQL('SELECT * FROM users LIMIT 1')
      if (cancelled) return
      if (existing) {
        setUser(existing)
        qc.setQueryData(QK.user, existing)
        return
      }

      if (!backendUser) return

      const id =
        backendUser.id != null
          ? String(backendUser.id)
          : backendUser.sub != null
            ? String(backendUser.sub)
            : generateId()
      const name =
        (typeof backendUser.name === 'string' && backendUser.name.trim()) ||
        (typeof backendUser.email === 'string' && backendUser.email.split('@')[0]) ||
        'Usuario'
      const language =
        backendUser.language === 'en' || backendUser.language === 'es'
          ? backendUser.language
          : getAuthLanguage() ?? 'es'

      try {
        await runSQL(
          'INSERT INTO users (id, name, language, isPrivacyEnabled) VALUES (?, ?, ?, 0)',
          [id, name, language]
        )
      } catch (e) {
        console.error('hydrateLocalUserFromSession', e)
        return
      }

      if (cancelled) return
      const row = await queryOneSQL('SELECT * FROM users LIMIT 1')
      if (row) {
        setUser(row)
        qc.setQueryData(QK.user, row)
      }
    }

    void hydrateLocalUserFromSession()
    return () => {
      cancelled = true
    }
  }, [dbReady, authLoading, isLoggedIn, backendUser, user, needsOnboarding, qc])

  // ─── User ─────────────────────────────────────────────────────────────────

  async function createUser(name, language) {
    const id = generateId()
    await runSQL(
      'INSERT INTO users (id, name, language, isPrivacyEnabled) VALUES (?, ?, ?, 0)',
      [id, name, language]
    )
    const newUser = { id, name, language, isPrivacyEnabled: 0 }
    await finishOnboarding()
    languageRef.current = language
    setUser(newUser)
    qc.setQueryData(QK.user, newUser)
    return newUser
  }

  async function updateUserName(newName) {
    await runSQL('UPDATE users SET name = ? WHERE id = ?', [newName, user.id])
    const updated = { ...user, name: newName }
    setUser(updated)
    qc.setQueryData(QK.user, updated)
  }

  async function editUserLanguage(language) {
    await runSQL('UPDATE users SET language = ? WHERE id = ?', [language, user.id])
    languageRef.current = language
    const updated = { ...user, language }
    setUser(updated)
    qc.setQueryData(QK.user, updated)
  }

  async function togglePrivacy() {
    const next = user.isPrivacyEnabled ? 0 : 1
    await runSQL('UPDATE users SET isPrivacyEnabled = ? WHERE id = ?', [next, user.id])
    const updated = { ...user, isPrivacyEnabled: next }
    setUser(updated)
    qc.setQueryData(QK.user, updated)
  }

  async function deleteUser() {
    await runSQL('DELETE FROM users')
    await runSQL('DELETE FROM transactions')
    await runSQL('DELETE FROM accounts')
    await runSQL('DELETE FROM custom_categories')
    await runSQL('DELETE FROM sync_queue')
    setUser(null)
    qc.clear()
  }

  async function clearTransactions() {
    await runSQL('DELETE FROM transactions')
    invalidateTransactionQueries()
  }

  // ─── Accounts ─────────────────────────────────────────────────────────────

  async function addAccount(name, icon, isCC, initialAmount = 0) {
    const id = generateId()
    try {
      await runSQL(
        'INSERT INTO accounts (id, name, icon, isCC, amount, syncStatus) VALUES (?, ?, ?, ?, ?, ?)',
        [id, name, icon, isCC ? 1 : 0, initialAmount, isLoggedIn ? 'pending' : 'local']
      )
      invalidateAccountQueries()

      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('account', 'CREATE', id, { name, icon, isCC: !!isCC, amount: initialAmount }, online)
        invalidateAccountQueries()
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      return id
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save account')
    }
  }

  async function editAccount(id, name, icon) {
    try {
      await runSQL('UPDATE accounts SET name = ?, icon = ? WHERE id = ?', [name, icon, id])
      invalidateAccountQueries()

      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('account', 'UPDATE', id, { name, icon }, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update account')
    }
  }

  async function deleteAccount(id) {
    try {
      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('account', 'DELETE', id, {}, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      await runSQL('DELETE FROM accounts WHERE id = ?', [id])
      invalidateAccountQueries()
      invalidateTransactionQueries()
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to delete account')
    }
  }

  // A transaction's row and the balance it moves are written in one transaction. The sync works
  // the balances out from the rows (pullFromBackend); between a separate insert and its
  // balance update it would count the row, and the update would then count it again.
  const withBalance = (fn) => inTransaction(fn)

  async function addOrRestAmount(amount, type, accountId) {
    const delta = type === 'i' ? parseFloat(amount) : -parseFloat(amount)
    await runSQL('UPDATE accounts SET amount = amount + ? WHERE id = ?', [delta, accountId])
    invalidateAccountQueries()
  }

  // ─── Transactions ──────────────────────────────────────────────────────────

  async function addTransfer({ fromAccountId, toAccountId, amount, fromName, toName }) {
    const now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const parsed = parseFloat(amount)
    const expenseId = generateId()
    const incomeId = generateId()
    try {
      // Rows and balances in one transaction: a sync working out the balances meanwhile sees
      // both or neither (see withBalance)
      await withBalance(async (tx) => {
        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [expenseId, 'e', parsed, date, `→ ${toName}`, fromAccountId, 'transfer_out', null, isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount - ? WHERE id = ?', [parsed, fromAccountId])

        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [incomeId, 'i', parsed, date, `← ${fromName}`, toAccountId, 'transfer_in', null, isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [parsed, toAccountId])
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        const fromRow = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [fromAccountId])
        const toRow   = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [toAccountId])
        const online  = await getIsOnline()
        await syncOne('transaction', 'CREATE', expenseId, {
          type: 'e', amount: parsed, date, description: `→ ${toName}`,
          idAccount: fromRow?.backendId ?? null, idCustomCategory: null, idGlobalCategory: 'transfer_out',
        }, online)
        const errorType = await syncOne('transaction', 'CREATE', incomeId, {
          type: 'i', amount: parsed, date, description: `← ${fromName}`,
          idAccount: toRow?.backendId ?? null, idCustomCategory: null, idGlobalCategory: 'transfer_in',
        }, online)
        invalidateTransactionQueries()
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch (e) {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save transfer')
    }
  }

  async function addTransaction({ type, amount, accountId, date, globalCategoryId, customCategoryId, description }) {
    const id = generateId()
    try {
      const delta = type === 'i' ? parseFloat(amount) : -parseFloat(amount)
      await withBalance(async (tx) => {
        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, type, parseFloat(amount), date, description ?? null, accountId,
           globalCategoryId ?? null, customCategoryId ?? null, isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [delta, accountId])
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        const accountRow = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [accountId])
        const catRow = customCategoryId ? await queryOneSQL('SELECT backendId FROM custom_categories WHERE id = ?', [customCategoryId]) : null
        const online = await getIsOnline()
        const errorType = await syncOne('transaction', 'CREATE', id, {
          type, amount: parseFloat(amount), date, description: description ?? null,
          idAccount: accountRow?.backendId ?? null,
          idCustomCategory: catRow?.backendId ?? null,
          idGlobalCategory: globalCategoryId ?? null,
        }, online)
        invalidateTransactionQueries()
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      return id
    } catch (e) {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save transaction')
    }
  }

  // Bulk insert (bank screenshot flow): one balance update, one invalidation, one toast.
  async function addTransactionsBulk(items, accountId) {
    let inserted = []
    try {
      // All the rows and the balance land together, or none of them
      await withBalance(async (tx) => {
        const rows = []
        for (const item of items) {
          const id = generateId()
          const parsed = parseFloat(item.amount)
          await tx.run(
            `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, item.type, parsed, item.date, item.description ?? null, accountId,
             item.globalCategoryId ?? null, item.customCategoryId ?? null, isLoggedIn ? 'pending' : 'local']
          )
          rows.push({ ...item, id, amount: parsed })
        }
        const netDelta = rows.reduce((sum, t) => sum + (t.type === 'i' ? t.amount : -t.amount), 0)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [netDelta, accountId])
        inserted = rows
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        const accountRow = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [accountId])
        const online = await getIsOnline()
        let lastErrorType = null
        for (const t of inserted) {
          const catRow = t.customCategoryId
            ? await queryOneSQL('SELECT backendId FROM custom_categories WHERE id = ?', [t.customCategoryId])
            : null
          const errorType = await syncOne('transaction', 'CREATE', t.id, {
            type: t.type, amount: t.amount, date: t.date, description: t.description ?? null,
            idAccount: accountRow?.backendId ?? null,
            idCustomCategory: catRow?.backendId ?? null,
            idGlobalCategory: t.globalCategoryId ?? null,
          }, online)
          if (errorType) lastErrorType = errorType
        }
        invalidateTransactionQueries()
        showToast(lastErrorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      return inserted.length
    } catch (e) {
      // Saved (the upload is what failed): show the rows
      if (inserted.length) {
        invalidateTransactionQueries()
        invalidateAccountQueries()
      }
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error(`Failed to save bulk transactions (saved ${inserted.length}/${items.length})`)
    }
  }

  async function editTransaction(id, { type, amount, accountId, date, globalCategoryId, customCategoryId, description }) {
    try {
      await withBalance(async (tx) => {
        // Read inside the transaction: a sync may have just written this row
        const old = await tx.queryOne('SELECT * FROM transactions WHERE id = ?', [id])

        const reverseDelta = old.type === 'i' ? -parseFloat(old.amount) : parseFloat(old.amount)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [reverseDelta, old.accountId])

        const newDelta = type === 'i' ? parseFloat(amount) : -parseFloat(amount)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [newDelta, accountId])

        await tx.run(
          `UPDATE transactions SET type=?, amount=?, date=?, description=?, accountId=?, globalCategoryId=?, customCategoryId=? WHERE id=?`,
          [type, parseFloat(amount), date, description ?? null, accountId,
           globalCategoryId ?? null, customCategoryId ?? null, id]
        )
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        const accountRow = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [accountId])
        const catRow = customCategoryId ? await queryOneSQL('SELECT backendId FROM custom_categories WHERE id = ?', [customCategoryId]) : null
        const online = await getIsOnline()
        const errorType = await syncOne('transaction', 'UPDATE', id, {
          type, amount: parseFloat(amount), date, description: description ?? null,
          idAccount: accountRow?.backendId ?? null,
          idCustomCategory: catRow?.backendId ?? null,
          idGlobalCategory: globalCategoryId ?? null,
        }, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update transaction')
    }
  }

  async function removeTransaction(id) {
    try {
      if (!(await queryOneSQL('SELECT id FROM transactions WHERE id = ?', [id]))) return

      // The row and its share of the balance go together
      const deleteLocally = () => withBalance(async (tx) => {
        const row = await tx.queryOne('SELECT type, amount, accountId FROM transactions WHERE id = ?', [id])
        if (!row) return
        const reverseDelta = row.type === 'i' ? -parseFloat(row.amount) : parseFloat(row.amount)
        await tx.run('DELETE FROM transactions WHERE id = ?', [id])
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [reverseDelta, row.accountId])
      })

      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('transaction', 'DELETE', id, {}, online)

        // Only delete locally after a successful sync or when queued for later (a CLIENT error
        // keeps the row and its balance as they are)
        if (errorType === null || errorType === ErrorType.NETWORK || errorType === ErrorType.SERVER || errorType === ErrorType.SESSION_EXPIRED) {
          await deleteLocally()
        }

        invalidateTransactionQueries()
        invalidateAccountQueries()
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        await deleteLocally()
        invalidateTransactionQueries()
        invalidateAccountQueries()
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to delete transaction')
    }
  }

  // ─── Custom Categories ─────────────────────────────────────────────────────

  async function addCustomCategory(name, type, icon) {
    const id = generateId()
    try {
      await runSQL(
        'INSERT INTO custom_categories (id, name, type, icon, syncStatus) VALUES (?, ?, ?, ?, ?)',
        [id, name, type, icon, isLoggedIn ? 'pending' : 'local']
      )
      qc.invalidateQueries({ queryKey: QK.customCategories })

      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('customCategory', 'CREATE', id, { name, type, icon }, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      return { id, name, type, icon }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save category')
    }
  }

  async function editCustomCategory(id, name, icon) {
    try {
      await runSQL('UPDATE custom_categories SET name = ?, icon = ? WHERE id = ?', [name, icon, id])
      qc.invalidateQueries({ queryKey: QK.customCategories })

      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('customCategory', 'UPDATE', id, { name, icon }, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update category')
    }
  }

  async function deleteCustomCategory(id) {
    try {
      if (isLoggedIn) {
        const online = await getIsOnline()
        const errorType = await syncOne('customCategory', 'DELETE', id, {}, online)
        showToast(errorType, isLoggedIn, logout, toastT())
      } else {
        showToast(null, false, logout, toastT())
      }
      await runSQL('DELETE FROM custom_categories WHERE id = ?', [id])
      qc.invalidateQueries({ queryKey: QK.customCategories })
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to delete category')
    }
  }

  // ─── Context value ─────────────────────────────────────────────────────────

  const value = {
    user,
    dbReady,
    // User
    createUser,
    deleteUser,
    updateUserName,
    editUserLanguage,
    togglePrivacy,
    clearTransactions,
    // Accounts
    addAccount,
    editAccount,
    deleteAccount,
    addOrRestAmount,
    addTransfer,
    // Transactions
    addTransaction,
    addTransactionsBulk,
    editTransaction,
    removeTransaction,
    // Custom Categories
    addCustomCategory,
    editCustomCategory,
    deleteCustomCategory,
  }

  return (
    <ExpensiaContext.Provider value={value}>
      {children}
    </ExpensiaContext.Provider>
  )
}

export function useExpensia() {
  return useContext(ExpensiaContext)
}

export default ExpensiaContextProvider
