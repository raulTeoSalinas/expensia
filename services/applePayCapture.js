import { Platform } from 'react-native'
import { router } from 'expo-router'
import Category from '@utils/category'
import { categoryColor } from '@theme/colors'
import { symbolFor } from '@utils/symbols'
import { accountKeys, matchAccount } from '@utils/cardMatch'
import { endActivities, isCaptureAvailable, readPending, removePending, setCaptureContext } from '../modules/expensia-capture'
import { querySQL, queryOneSQL, runSQL } from './db'

// Apple Pay payments captured by the "Registrar pago con Apple Pay" Shortcuts action (Wallet's
// Transaction automation). The action saves each one in the App Group and shows a Live Activity
// with category buttons. The app imports every one into pending_payments, the local "por completar"
// inbox, each time it comes to the foreground (never while iOS runs it in the background for the
// action): nothing becomes an expense until the user reviews it in the form and taps Save. A tap on
// the activity opens that payment's form (expensia://pending?id=..., with &cat= and &kind= when it
// was a category button). The activity stays until its payment is saved or discarded, or for an
// hour at most. No server change: the inbox never leaves the device.
//
// amount 0 in pending_payments means Wallet's amount couldn't be read: the form asks for it.
// currency is set only when the payment wasn't in pesos ("USD"); the amount is never converted.

export const captureSupported = () => Platform.OS === 'ios' && isCaptureAvailable()

// Shown on the activity when the user has few expenses of their own yet
const DEFAULT_CATEGORIES = ['food', 'groceries', 'transport']
// Three categories; the activity adds a fourth button, Other, that opens the payment in the app
const BUTTONS = 3
// Recent habits: the last 90 days of expenses
const WINDOW_DAYS = 90

const isoDaysAgo = (days) => {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const globalOption = (cat, lang) => ({
  id: cat.id,
  kind: 'global',
  name: lang === 'en' ? cat.nameEN : cat.nameES,
  symbol: symbolFor(cat.icon)?.sf ?? 'tag.fill',
  color: categoryColor(cat),
})

const customOption = (row) => ({
  id: row.id,
  kind: 'custom',
  name: row.name,
  symbol: symbolFor(row.icon)?.sf ?? 'tag.fill',
  color: categoryColor({ id: row.id, type: 'e', isCustom: true, color: row.color }),
})

/** The user's most used expense categories (then the defaults), as the activity's buttons. */
async function topCategories(lang) {
  const rows = await querySQL(
    `SELECT globalCategoryId, customCategoryId, COUNT(*) AS n FROM transactions
     WHERE type = 'e' AND date >= ?
       AND (globalCategoryId IS NULL OR globalCategoryId NOT IN ('transfer_out', 'transfer_in', 'adjustment_out', 'adjustment_in'))
     GROUP BY globalCategoryId, customCategoryId ORDER BY n DESC LIMIT 12`,
    [isoDaysAgo(WINDOW_DAYS)]
  )
  const customs = await querySQL("SELECT * FROM custom_categories WHERE type = 'e'")
  const options = []
  const add = (option) => {
    if (option && options.length < BUTTONS && !options.some((o) => o.kind === option.kind && o.id === option.id)) options.push(option)
  }
  for (const r of rows) {
    if (r.customCategoryId) {
      const row = customs.find((c) => c.id === r.customCategoryId)
      add(row ? customOption(row) : null)
    } else if (r.globalCategoryId) {
      const cat = Category.find((c) => c.id === r.globalCategoryId && c.type === 'e' && !c.isTransfer && !c.isAdjustment)
      add(cat ? globalOption(cat, lang) : null)
    }
  }
  for (const id of DEFAULT_CATEGORIES) add(globalOption(Category.find((c) => c.id === id), lang))
  return options
}

/** Writes the category buttons and the accounts to the App Group, for the action and the activity. */
export async function writeCaptureContext(lang) {
  if (!captureSupported()) return
  const accounts = await querySQL('SELECT id, name, icon FROM accounts')
  setCaptureContext({
    categories: await topCategories(lang),
    accounts: accounts.map((a) => ({ id: String(a.id), name: a.name, keys: accountKeys(a) })),
    lang: lang === 'en' ? 'en' : 'es',
  })
}

let running = null

/**
 * Imports the payments the action captured into the inbox. Returns how many came in. Runs one at a
 * time; a call while another runs waits for it.
 */
export function importCapturedPayments() {
  if (!captureSupported()) return Promise.resolve(0)
  running ??= importNow().finally(() => {
    running = null
  })
  return running
}

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const DAY = /^\d{4}-\d{2}-\d{2}$/

async function importNow() {
  // Activities past their hour end; the others stay until their payment is saved or discarded
  endActivities([], 3600)
  const captured = readPending()
  if (!captured.length) return 0
  const accounts = await querySQL('SELECT * FROM accounts')
  const done = []
  let toInbox = 0
  for (const p of captured) {
    // An entry without an id can't be imported or named: removePending drops it with the rest
    const id = text(p?.id)
    if (!id) continue
    const amount = Number(p.amount) > 0 ? Number(p.amount) : 0
    const account = accounts.find((a) => String(a.id) === String(p.accountId)) ?? matchAccount(p.card, accounts)
    const created = Number(p.createdAt) > 0 ? Number(p.createdAt) * 1000 : Date.now()
    try {
      // OR IGNORE: imported once, even if the App Group still lists it after a failed cleanup
      await runSQL(
        `INSERT OR IGNORE INTO pending_payments
           (id, amount, currency, merchant, cardName, accountId, date, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, amount, text(p.currency), text(p.merchant), text(p.card), account?.id ?? null,
         DAY.test(p.date ?? '') ? p.date : isoDaysAgo(0), new Date(created).toISOString()]
      )
      toInbox++
      done.push(id)
    } catch {
      // Stays in the App Group: the next opening tries again
    }
  }
  removePending(done)
  return toInbox
}

/** Discards an inbox payment, and ends its activity. */
export async function deletePendingPayment(id) {
  await runSQL('DELETE FROM pending_payments WHERE id = ?', [String(id)])
  endActivities([String(id)])
}

/**
 * A category from the activity's link (expensia://pending?...&cat=&kind=), if it still exists:
 * { globalCategoryId } or { customCategoryId }, else {}.
 */
export async function linkCategory(cat, kind) {
  if (!cat) return {}
  if (kind === 'custom') {
    const row = await queryOneSQL("SELECT id FROM custom_categories WHERE id = ? AND type = 'e'", [String(cat)]).catch(() => null)
    return row ? { customCategoryId: row.id } : {}
  }
  return Category.some((c) => c.id === cat && c.type === 'e' && !c.isTransfer && !c.isAdjustment) ? { globalCategoryId: String(cat) } : {}
}

// The inbox payments whose form is open right now: a second tap on the same activity (or its link
// arriving twice) brings the user back to that form instead of opening another one
const openForms = new Set()
export const pendingFormOpened = (id) => {
  openForms.add(String(id))
  return () => openForms.delete(String(id))
}
export const isPendingFormOpen = (id) => openForms.has(String(id))

/** Opens the expense form with an inbox payment, which saving takes out of the inbox. */
export function openPendingPayment(p, { replace = false } = {}) {
  const params = {
    typeTrans: 'e',
    pendingId: p.id,
    // Without an amount (0) the form starts empty and asks for it
    ...(Number(p.amount) > 0 ? { prefillAmount: String(p.amount) } : {}),
    ...(p.currency ? { pendingCurrency: p.currency } : {}),
    prefillDescription: p.merchant ?? '',
    prefillDate: p.date,
    ...(p.accountId ? { prefillLocalAccountId: String(p.accountId) } : {}),
    ...(p.globalCategoryId ? { prefillGlobalCategoryId: p.globalCategoryId } : {}),
    ...(p.customCategoryId ? { prefillLocalCustomCategoryId: String(p.customCategoryId) } : {}),
  }
  const go = replace ? router.replace : router.push
  go({ pathname: '/transaction', params })
}
