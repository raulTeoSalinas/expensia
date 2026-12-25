import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { initDB, runSQL, querySQL, queryOneSQL, inTransaction } from '../services/db'
import { stageChange, pushChanges, SYNC_PAUSED, onPlanDropped } from '../services/syncService'
import { ErrorType } from '../services/apiService'
import { getIsOnline } from '../hooks/useNetworkStatus'
import { useAuth } from './authContext'
import { QK } from '../hooks/queries'
import Toast from 'react-native-toast-message'
import { es, en } from '../utils/languages'
import { getAuthLanguage } from '@utils/authLanguage'
import { findTransferPartner } from '@utils/transfers'
import { isAdjustmentCategory } from '@utils/category'
import { canHavePlan, hasPendingPayments, hasPlan, isValidDay, isValidInstallmentAmount, isValidInstallments, samePlanTerms } from '@utils/installments'
import getCurrentDate from '@utils/getCurrentDay'
import { noteSaves } from '@utils/proNudges'
import { clearCapture, endActivities } from '../modules/expensia-capture'

export const ExpensiaContext = createContext(null)

// addTransaction's error when its Apple Pay payment was already saved as an expense
export const PENDING_ALREADY_SAVED = 'PENDING_ALREADY_SAVED'
// addTransaction's error when a row with the id it was given already exists (a chat draft saved
// from its card and from the form, or a double tap)
export const ID_ALREADY_SAVED = 'ID_ALREADY_SAVED'
// setCardDays' error when it would take the cutoff day off a card with active plans (the API
// answers 409 cutoff_in_use for the same thing)
export const CUTOFF_IN_USE = 'CUTOFF_IN_USE'

// A day of the month (1–31) or null
const dayOrNull = (day) => {
  const n = day == null || day === '' ? null : Number(day)
  return isValidDay(n) ? n : null
}

// The days a new account keeps: only a card has them
const cardDays = (isCC, { cutoffDay, dueDay } = {}) =>
  isCC ? { cutoffDay: dayOrNull(cutoffDay), dueDay: dayOrNull(dueDay) } : { cutoffDay: null, dueDay: null }

// Writes a card's days (each key given; one left out stays) and returns what it wrote. A card with
// plans that still have payments to go keeps its cutoff day: taking it off throws CUTOFF_IN_USE
// (changing it is fine). Finished plans don't count, and keep their fields (the API's rule 6).
async function writeCardDays(tx, id, days) {
  const set = {}
  if ('cutoffDay' in days) set.cutoffDay = dayOrNull(days.cutoffDay)
  if ('dueDay' in days) set.dueDay = dayOrNull(days.dueDay)
  if ('cutoffDay' in set && set.cutoffDay == null) {
    const card = await tx.queryOne('SELECT cutoffDay FROM accounts WHERE id = ?', [id])
    const plans = await tx.query(
      'SELECT date, installments, installmentsSettledAt FROM transactions WHERE accountId = ? AND installments IS NOT NULL AND installmentsSettledAt IS NULL',
      [id]
    )
    const today = getCurrentDate()
    if (plans.some((p) => hasPendingPayments(p, card?.cutoffDay, today))) throw new Error(CUTOFF_IN_USE)
  }
  for (const [column, value] of Object.entries(set)) {
    await tx.run(`UPDATE accounts SET ${column} = ? WHERE id = ?`, [value, id])
  }
  return set
}

// [installments, installmentAmount] to store for a plan, or [null, null] when there is none or
// the row can't carry one (utils/installments canHavePlan). A new plan needs the card's cutoff
// day; one the row already had (`kept`) stays without it, as the API keeps it (a finished plan on
// a card whose cutoff day was taken off). A monthly amount that no longer fits the price goes back
// to automatic and the plan stays (the contract's adjustment 2).
function planValues(plan, { type, amount, account, globalCategoryId }, kept = false) {
  if (!plan || !hasPlan(plan)) return [null, null]
  const months = Number(plan.installments)
  if (!isValidInstallments(months) || (!kept && !account?.cutoffDay) || !canHavePlan({ type, account: { isCC: !!account?.isCC }, globalCategoryId })) {
    return [null, null]
  }
  let monthly = plan.installmentAmount != null ? Math.round(Number(plan.installmentAmount) * 100) / 100 : null
  if (monthly != null && !isValidInstallmentAmount(Number(amount), months, monthly)) monthly = null
  return [months, monthly]
}

export function generateId() {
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
  } else if (errorType === SYNC_PAUSED) {
    // No plan with sync: saved on the device, as without an account. The home screen's banner
    // says the backup is paused; a toast on every save would only nag.
    Toast.show({ type: 'success', text1: t.savedDevice })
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
  // Set by createUser when the onboarding ends where Apple Pay can be captured: once the Pro offer (if
  // any) closes, the app opens on its setup step (app/apple-pay-setup) instead of Summary, once. In
  // memory only, so a relaunch skips it.
  const [applePayOffer, setApplePayOffer] = useState(false)
  // Expensia Pro's paywall right after the onboarding creates the user (app/pro-offer), before the
  // Apple Pay step, once, in memory only. `proOfferNext`: a first action picked on "Ya eres Pro",
  // opened over the tabs once both steps have closed.
  const [proOffer, setProOffer] = useState(false)
  const [proOfferNext, setProOfferNext] = useState(null)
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

  // A purchase a meses the server refused for its plan (another device took the card's cutoff day
  // off, or made it a debit account, while this one was offline): sync saved it without months.
  // A quiet notice, and the lists show it as it is now.
  useEffect(() => onPlanDropped(({ description, code }) => {
    const t = toastT()
    Toast.show({ type: 'info', text1: t.planDroppedTitle(description?.trim() || null), text2: t.planDroppedSub(code) })
    invalidateTransactionQueries()
  }), [])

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

  async function createUser(name, language, { offerApplePay = false, offerPro = false } = {}) {
    const id = generateId()
    await runSQL(
      'INSERT INTO users (id, name, language, isPrivacyEnabled) VALUES (?, ?, ?, 0)',
      [id, name, language]
    )
    const newUser = { id, name, language, isPrivacyEnabled: 0 }
    await finishOnboarding()
    languageRef.current = language
    // Same render as the user, so the stack swaps straight to the Apple Pay step (or the paywall)
    setApplePayOffer(offerApplePay)
    setProOffer(offerPro)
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
    await runSQL('DELETE FROM sync_tombstones')
    await runSQL('DELETE FROM pending_payments')
    clearCapture()
    // Their payments are gone with the inbox: every activity still showing ends (older than 0 s)
    endActivities([], 0)
    setApplePayOffer(false)
    setProOffer(false)
    setProOfferNext(null)
    setUser(null)
    qc.clear()
  }

  // ─── Accounts ─────────────────────────────────────────────────────────────

  // With a session, each change is staged (stageChange) in the same SQLite transaction as the
  // change itself, so a sync running meanwhile always finds it waiting and never puts the
  // server's copy over it. sendChange then sends it behind the save: a save ends when it is in
  // SQLite, never waiting for the network or the uploads ahead of it. The toast comes when the
  // upload ends; `after` refreshes what its answer changed (the cloud icons).
  function sendChange(entity, ids, after) {
    void (async () => {
      let errorType
      try {
        errorType = await pushChanges(entity, ids, await getIsOnline())
      } catch {
        errorType = ErrorType.NETWORK
      }
      after?.()
      showToast(errorType, true, logout, toastT())
    })()
  }

  // `color` is a picked color's name (theme/colors itemColors, from the palette of its kind), or null for the automatic one
  // days: a card's { cutoffDay, dueDay } (compras a meses), each 1–31 or null
  async function addAccount(name, icon, isCC, initialAmount = 0, color = null, days = {}) {
    const id = generateId()
    const { cutoffDay, dueDay } = cardDays(isCC, days)
    try {
      await inTransaction(async (tx) => {
        await tx.run(
          'INSERT INTO accounts (id, name, icon, isCC, amount, color, cutoffDay, dueDay, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, name, icon, isCC ? 1 : 0, initialAmount, color ?? null, cutoffDay, dueDay, isLoggedIn ? 'pending' : 'local']
        )
        if (isLoggedIn) await stageChange(tx, 'account', 'CREATE', id, { name, icon, isCC: !!isCC, amount: initialAmount, color: color ?? null, cutoffDay, dueDay })
      })
      invalidateAccountQueries()

      if (isLoggedIn) {
        sendChange('account', [id], invalidateAccountQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
      return id
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save account')
    }
  }

  // days: a card's { cutoffDay, dueDay }, left as they are when not given
  async function editAccount(id, name, icon, color = null, days = undefined) {
    try {
      await inTransaction(async (tx) => {
        await tx.run('UPDATE accounts SET name = ?, icon = ?, color = ? WHERE id = ?', [name, icon, color ?? null, id])
        const set = days ? await writeCardDays(tx, id, days) : null
        if (isLoggedIn) await stageChange(tx, 'account', 'UPDATE', id, { name, icon, color: color ?? null, ...(set ?? {}) })
      })
      invalidateAccountQueries()

      if (isLoggedIn) {
        sendChange('account', [id], invalidateAccountQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch (e) {
      if (e?.message === CUTOFF_IN_USE) throw e
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update account')
    }
  }

  // A card's cutoff and due days alone (the cutoff sheet of the form, the card's sheet in Cartera).
  // Throws CUTOFF_IN_USE when it would take the cutoff off a card with active plans.
  async function setCardDays(id, days) {
    try {
      await inTransaction(async (tx) => {
        const set = await writeCardDays(tx, id, days)
        if (isLoggedIn) await stageChange(tx, 'account', 'UPDATE', id, set)
      })
      invalidateAccountQueries()
      invalidateTransactionQueries()
      if (isLoggedIn) sendChange('account', [id], invalidateAccountQueries)
    } catch (e) {
      if (e?.message === CUTOFF_IN_USE) throw e
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update account')
    }
  }

  async function deleteAccount(id) {
    try {
      await inTransaction(async (tx) => {
        if (isLoggedIn) {
          // The server deletes the account's transactions with it, but only the ones it has in
          // this account. A row with a change of its own still waiting (moved here, and the move
          // not sent yet) or refused (failed) may be in another account there: each of those
          // gets its own DELETE, ahead of the account's. One not uploaded yet gets a tombstone.
          const own = await tx.query(
            `SELECT id FROM transactions WHERE accountId = ? AND (syncStatus != 'synced'
               OR id IN (SELECT localId FROM sync_queue WHERE entity = 'transaction'))`,
            [id]
          )
          for (const t of own) await stageChange(tx, 'transaction', 'DELETE', t.id)
          await stageChange(tx, 'account', 'DELETE', id)
        }
        // ON DELETE CASCADE does not run inside a transaction (see inTransaction): its
        // transactions go by hand, with what is queued for them, except their DELETEs.
        await tx.run(`DELETE FROM sync_queue WHERE entity = 'transaction' AND operation != 'DELETE'
          AND localId IN (SELECT id FROM transactions WHERE accountId = ?)`, [id])
        await tx.run('DELETE FROM transactions WHERE accountId = ?', [id])
        await tx.run('DELETE FROM accounts WHERE id = ?', [id])
      })
      invalidateAccountQueries()
      invalidateTransactionQueries()
      if (isLoggedIn) {
        sendChange('account', [id])
      } else {
        showToast(null, false, logout, toastT())
      }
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

  // A transfer between two accounts, or the payment of a card from a liquid account: an expense
  // in the origin (transfer_out) and an income in the destination (transfer_in), tied by one
  // transferId so they are shown, deleted and synced as a pair. The descriptions come from the
  // caller, in the user's language ("Pago a BBVA Oro" / "Pago desde Nu"). `transferId` (a UUID) is
  // optional: the chat passes its draft's id, to know the transfer was saved. A pair with that
  // transferId already there (a double tap, or saved from the card and the form): nothing is added
  // and this throws ID_ALREADY_SAVED.
  async function addTransfer({ fromAccountId, toAccountId, amount, outDescription, inDescription, date, transferId: givenTransferId }) {
    const now = new Date()
    const day = date ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const parsed = parseFloat(amount)
    const expenseId = generateId()
    const incomeId = generateId()
    const transferId = givenTransferId ?? generateId()
    try {
      // Rows and balances in one transaction: a sync working out the balances meanwhile sees
      // both or neither (see withBalance)
      await withBalance(async (tx) => {
        if (givenTransferId && (await tx.queryOne('SELECT id FROM transactions WHERE transferId = ?', [transferId]))) {
          throw new Error(ID_ALREADY_SAVED)
        }
        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, transferId, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [expenseId, 'e', parsed, day, outDescription, fromAccountId, 'transfer_out', null, transferId, isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount - ? WHERE id = ?', [parsed, fromAccountId])

        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, transferId, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [incomeId, 'i', parsed, day, inDescription, toAccountId, 'transfer_in', null, transferId, isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [parsed, toAccountId])
        if (isLoggedIn) {
          await stageChange(tx, 'transaction', 'CREATE', expenseId)
          await stageChange(tx, 'transaction', 'CREATE', incomeId)
        }
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        sendChange('transaction', [expenseId, incomeId], invalidateTransactionQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch (e) {
      if (e?.message === ID_ALREADY_SAVED) throw e
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save transfer')
    }
  }

  // Moves a transfer or card payment to another day: both halves (the row with the same transferId)
  // in one SQLite transaction, each staged as an UPDATE like any edit (its PATCH sends the date;
  // the API ignores transferId there). A row without a pair moves alone. Balances don't change.
  async function updateTransferDate(id, date) {
    try {
      const moved = await withBalance(async (tx) => {
        const row = await tx.queryOne('SELECT * FROM transactions WHERE id = ?', [id])
        if (!row) return []
        const partner = await findTransferPartner(tx.query, row)
        const rows = (partner ? [row, partner] : [row]).filter((r) => r.date !== date)
        for (const r of rows) {
          await tx.run('UPDATE transactions SET date = ? WHERE id = ?', [date, r.id])
          if (isLoggedIn) await stageChange(tx, 'transaction', 'UPDATE', r.id)
        }
        return rows.map((r) => r.id)
      })
      if (!moved.length) return

      invalidateTransactionQueries()
      invalidateAccountQueries()
      if (isLoggedIn) {
        sendChange('transaction', moved, invalidateTransactionQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to change the transfer date')
    }
  }

  // Deletes a transfer or card payment: both halves and what each did to its balance, with a
  // DELETE for each one for the server (it doesn't cascade), in one SQLite transaction. The pair
  // is the row with the same transferId, found again inside it; a row without one goes alone.
  async function removeTransfer(id) {
    try {
      const removed = await withBalance(async (tx) => {
        const row = await tx.queryOne('SELECT * FROM transactions WHERE id = ?', [id])
        if (!row) return []
        const partner = await findTransferPartner(tx.query, row)
        const rows = partner ? [row, partner] : [row]
        for (const r of rows) {
          if (isLoggedIn) await stageChange(tx, 'transaction', 'DELETE', r.id)
          const reverseDelta = r.type === 'i' ? -parseFloat(r.amount) : parseFloat(r.amount)
          await tx.run('DELETE FROM transactions WHERE id = ?', [r.id])
          await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [reverseDelta, r.accountId])
        }
        return rows.map((r) => r.id)
      })
      if (!removed.length) return

      invalidateTransactionQueries()
      invalidateAccountQueries()
      if (isLoggedIn) {
        sendChange('transaction', removed)
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to delete transfer')
    }
  }

  // pendingId: an Apple Pay payment of the "por completar" inbox becoming this expense. It leaves
  // the inbox in the same SQLite transaction, so it can't become two expenses (two forms, a double
  // tap): if it's already gone, nothing is added and this throws PENDING_ALREADY_SAVED.
  // id: the new row's id when the caller has one (a chat draft's, which the server then gets as
  // its clientId). A row with that id already there: nothing is added and this throws
  // ID_ALREADY_SAVED.
  // plan: a purchase's { installments, installmentAmount } (compras a meses), or none
  async function addTransaction({ id: givenId, type, amount, accountId, date, globalCategoryId, customCategoryId, description, pendingId, plan }) {
    const id = givenId ?? generateId()
    try {
      const delta = type === 'i' ? parseFloat(amount) : -parseFloat(amount)
      await withBalance(async (tx) => {
        const account = plan ? await tx.queryOne('SELECT isCC, cutoffDay FROM accounts WHERE id = ?', [accountId]) : null
        const [installments, installmentAmount] = planValues(plan, { type, amount, account, globalCategoryId })
        if (givenId && (await tx.queryOne('SELECT id FROM transactions WHERE id = ?', [id]))) {
          throw new Error(ID_ALREADY_SAVED)
        }
        if (pendingId) {
          const taken = await tx.run('DELETE FROM pending_payments WHERE id = ?', [String(pendingId)])
          if (!taken?.changes) throw new Error(PENDING_ALREADY_SAVED)
        }
        await tx.run(
          `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId,
             installments, installmentAmount, planChanged, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, type, parseFloat(amount), date, description ?? null, accountId,
           globalCategoryId ?? null, customCategoryId ?? null, installments, installmentAmount, installments != null ? 1 : 0,
           isLoggedIn ? 'pending' : 'local']
        )
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [delta, accountId])
        if (isLoggedIn) await stageChange(tx, 'transaction', 'CREATE', id)
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()
      // A balance adjustment isn't a transaction the user logged
      if (!isAdjustmentCategory(globalCategoryId)) void noteSaves(1)

      if (isLoggedIn) {
        sendChange('transaction', [id], invalidateTransactionQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
      return id
    } catch (e) {
      if (e?.message === PENDING_ALREADY_SAVED || e?.message === ID_ALREADY_SAVED) throw e
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save transaction')
    }
  }

  // Bulk insert (bank screenshot flow): one balance update, one invalidation, one toast.
  // A statement's rows may carry a plan (`item.plan`, /bank-parse's installments) and the card its
  // days (`days`, the statement's cutoff for a card without one): the days are written and staged
  // first, so the card's cutoff reaches the server before the purchases a meses.
  async function addTransactionsBulk(items, accountId, { days = null } = {}) {
    let inserted = []
    let daysSet = false
    try {
      // All the rows and the balance land together, or none of them
      await withBalance(async (tx) => {
        if (days) {
          const set = await writeCardDays(tx, accountId, days)
          if (isLoggedIn) await stageChange(tx, 'account', 'UPDATE', accountId, set)
          daysSet = true
        }
        const account = items.some((i) => i.plan) ? await tx.queryOne('SELECT isCC, cutoffDay FROM accounts WHERE id = ?', [accountId]) : null
        const rows = []
        for (const item of items) {
          const id = generateId()
          const parsed = parseFloat(item.amount)
          const [installments, installmentAmount] = planValues(item.plan, { type: item.type, amount: parsed, account, globalCategoryId: item.globalCategoryId })
          await tx.run(
            `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId,
               installments, installmentAmount, planChanged, syncStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, item.type, parsed, item.date, item.description ?? null, accountId,
             item.globalCategoryId ?? null, item.customCategoryId ?? null, installments, installmentAmount, installments != null ? 1 : 0,
             isLoggedIn ? 'pending' : 'local']
          )
          rows.push({ ...item, id, amount: parsed })
          if (isLoggedIn) await stageChange(tx, 'transaction', 'CREATE', id)
        }
        const netDelta = rows.reduce((sum, t) => sum + (t.type === 'i' ? t.amount : -t.amount), 0)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [netDelta, accountId])
        inserted = rows
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()
      void noteSaves(inserted.length)

      if (isLoggedIn) {
        // One run for all of them, behind the save: the queue goes in order, the card's days first
        sendChange('transaction', inserted.map(t => t.id), () => {
          invalidateTransactionQueries()
          if (daysSet) invalidateAccountQueries()
        })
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

  // The chat's batch (a ticket, a screenshot, a statement): each row comes with its id (the
  // draft's, the server's clientId) and its own account. A row whose id is already there (saved
  // from its form, or a second tap) is skipped. All of them and the balances land together, or
  // none. Returns the ids it saved now and the ones that were there already.
  async function addDraftRows(items) {
    let inserted = []
    let existing = []
    try {
      await withBalance(async (tx) => {
        const rows = []
        const had = []
        const deltas = new Map()
        for (const item of items) {
          if (await tx.queryOne('SELECT id FROM transactions WHERE id = ?', [item.id])) {
            had.push(item.id)
            continue
          }
          const parsed = parseFloat(item.amount)
          await tx.run(
            `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [item.id, item.type, parsed, item.date, item.description || null, item.accountId,
             item.globalCategoryId ?? null, item.customCategoryId ?? null, isLoggedIn ? 'pending' : 'local']
          )
          const key = String(item.accountId)
          deltas.set(key, (deltas.get(key) ?? { id: item.accountId, sum: 0 }))
          deltas.get(key).sum += item.type === 'i' ? parsed : -parsed
          rows.push(item.id)
          if (isLoggedIn) await stageChange(tx, 'transaction', 'CREATE', item.id)
        }
        for (const { id, sum } of deltas.values()) {
          await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [sum, id])
        }
        inserted = rows
        existing = had
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()
      if (inserted.length) void noteSaves(inserted.length)

      if (isLoggedIn) {
        if (inserted.length) sendChange('transaction', inserted, invalidateTransactionQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
      return { saved: inserted, existing }
    } catch (e) {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save the batch')
    }
  }

  // plan: { installments, installmentAmount } to set, null to take it off, undefined to keep it.
  // A plan the row can no longer carry (moved to a debit account or to a card without a cutoff day,
  // made an income) goes either way, as the server drops it.
  async function editTransaction(id, { type, amount, accountId, date, globalCategoryId, customCategoryId, description, plan = undefined }) {
    try {
      await withBalance(async (tx) => {
        // Read inside the transaction: a sync may have just written this row
        const old = await tx.queryOne('SELECT * FROM transactions WHERE id = ?', [id])
        const account = await tx.queryOne('SELECT isCC, cutoffDay FROM accounts WHERE id = ?', [accountId])
        const keeping = plan === undefined && hasPlan(old)
        const kept = keeping ? { installments: old.installments, installmentAmount: old.installmentAmount } : plan
        // A plan kept on its own card needs no cutoff day (a finished one whose day was taken off);
        // moved to another card, it does
        const keptHere = keeping && old.accountId === accountId
        let [installments, installmentAmount] = planValues(kept, { type, amount, account, globalCategoryId }, keptHere)
        // The same plan (months, and what it charges: an amount stored within a cent of the base is
        // the automatic one) keeps its settled day, and its stored amount while the price is the
        // same, so editing only the note never undoes a Liquidar. A changed or no plan starts over.
        const samePlan = samePlanTerms(old, { amount: parseFloat(amount), installments, installmentAmount })
        if (samePlan && Number(old.amount) === parseFloat(amount)) installmentAmount = old.installmentAmount ?? null
        const settledAt = samePlan ? old.installmentsSettledAt ?? null : null
        // The server hears about the plan only when it changed here (planChanged)
        const planEdited = (old.installments ?? null) !== installments
          || (old.installmentAmount ?? null) !== installmentAmount
          || (old.installmentsSettledAt ?? null) !== settledAt

        const reverseDelta = old.type === 'i' ? -parseFloat(old.amount) : parseFloat(old.amount)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [reverseDelta, old.accountId])

        const newDelta = type === 'i' ? parseFloat(amount) : -parseFloat(amount)
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [newDelta, accountId])

        await tx.run(
          `UPDATE transactions SET type=?, amount=?, date=?, description=?, accountId=?, globalCategoryId=?, customCategoryId=?,
             installments=?, installmentAmount=?, installmentsSettledAt=?, planChanged = MAX(planChanged, ?) WHERE id=?`,
          [type, parseFloat(amount), date, description ?? null, accountId,
           globalCategoryId ?? null, customCategoryId ?? null, installments, installmentAmount, settledAt, planEdited ? 1 : 0, id]
        )
        if (isLoggedIn) await stageChange(tx, 'transaction', 'UPDATE', id)
      })

      invalidateTransactionQueries()
      invalidateAccountQueries()

      if (isLoggedIn) {
        sendChange('transaction', [id], invalidateTransactionQueries)
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update transaction')
    }
  }

  // Liquidar antes de tiempo: the plan is done as of `date` (today); null undoes it. The payment
  // itself is recorded apart, with Pagar.
  async function settleInstallments(id, date) {
    try {
      await inTransaction(async (tx) => {
        const row = await tx.queryOne('SELECT installments FROM transactions WHERE id = ?', [id])
        if (!hasPlan(row)) return
        await tx.run('UPDATE transactions SET installmentsSettledAt = ?, planChanged = 1 WHERE id = ?', [date ?? null, id])
        if (isLoggedIn) await stageChange(tx, 'transaction', 'UPDATE', id)
      })
      invalidateTransactionQueries()
      if (isLoggedIn) sendChange('transaction', [id], invalidateTransactionQueries)
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to update transaction')
    }
  }

  async function removeTransaction(id) {
    try {
      // The row, its share of the balance and its DELETE for the server go together
      const removed = await withBalance(async (tx) => {
        const row = await tx.queryOne('SELECT type, amount, accountId FROM transactions WHERE id = ?', [id])
        if (!row) return false
        if (isLoggedIn) await stageChange(tx, 'transaction', 'DELETE', id)
        const reverseDelta = row.type === 'i' ? -parseFloat(row.amount) : parseFloat(row.amount)
        await tx.run('DELETE FROM transactions WHERE id = ?', [id])
        await tx.run('UPDATE accounts SET amount = amount + ? WHERE id = ?', [reverseDelta, row.accountId])
        return true
      })
      if (!removed) return

      invalidateTransactionQueries()
      invalidateAccountQueries()
      if (isLoggedIn) {
        sendChange('transaction', [id])
      } else {
        showToast(null, false, logout, toastT())
      }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to delete transaction')
    }
  }

  // ─── Custom Categories ─────────────────────────────────────────────────────

  // `id` lets the sheet preview the automatic color, which comes from the id, before saving
  async function addCustomCategory(name, type, icon, color = null, id = generateId()) {
    try {
      await inTransaction(async (tx) => {
        await tx.run(
          'INSERT INTO custom_categories (id, name, type, icon, color, syncStatus) VALUES (?, ?, ?, ?, ?, ?)',
          [id, name, type, icon, color ?? null, isLoggedIn ? 'pending' : 'local']
        )
        if (isLoggedIn) await stageChange(tx, 'customCategory', 'CREATE', id, { name, type, icon, color: color ?? null })
      })
      qc.invalidateQueries({ queryKey: QK.customCategories })

      if (isLoggedIn) {
        sendChange('customCategory', [id], () => qc.invalidateQueries({ queryKey: QK.customCategories }))
      } else {
        showToast(null, false, logout, toastT())
      }
      return { id, name, type, icon, color: color ?? null }
    } catch {
      showToast('LOCAL_ERROR', isLoggedIn, logout, toastT())
      throw new Error('Failed to save category')
    }
  }

  async function editCustomCategory(id, name, icon, color = null) {
    try {
      await inTransaction(async (tx) => {
        await tx.run('UPDATE custom_categories SET name = ?, icon = ?, color = ? WHERE id = ?', [name, icon, color ?? null, id])
        if (isLoggedIn) await stageChange(tx, 'customCategory', 'UPDATE', id, { name, icon, color: color ?? null })
      })
      qc.invalidateQueries({ queryKey: QK.customCategories })

      if (isLoggedIn) {
        sendChange('customCategory', [id], () => qc.invalidateQueries({ queryKey: QK.customCategories }))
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
      await inTransaction(async (tx) => {
        if (isLoggedIn) await stageChange(tx, 'customCategory', 'DELETE', id)
        await tx.run('DELETE FROM custom_categories WHERE id = ?', [id])
      })
      qc.invalidateQueries({ queryKey: QK.customCategories })
      if (isLoggedIn) {
        sendChange('customCategory', [id])
      } else {
        showToast(null, false, logout, toastT())
      }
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
    applePayOffer,
    closeApplePayOffer: () => setApplePayOffer(false),
    proOffer,
    closeProOffer: (next = null) => {
      setProOfferNext(next)
      setProOffer(false)
    },
    proOfferNext,
    clearProOfferNext: () => setProOfferNext(null),
    deleteUser,
    updateUserName,
    editUserLanguage,
    togglePrivacy,
    // Accounts
    addAccount,
    editAccount,
    setCardDays,
    deleteAccount,
    addOrRestAmount,
    addTransfer,
    removeTransfer,
    updateTransferDate,
    // Transactions
    addTransaction,
    addTransactionsBulk,
    addDraftRows,
    editTransaction,
    settleInstallments,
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
