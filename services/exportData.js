import { querySQL } from './db'
import Category, { ADJUSTMENT_CATEGORY_IDS, TRANSFER_CATEGORY_IDS, UNCOUNTED_CATEGORY_IDS } from '../utils/category'

// What Ajustes > Exportar datos puts in a file: the transactions of a period in some or all
// accounts, read from the phone's SQLite only, with the totals the app shows (transfers, card
// payments and balance adjustments are neither income nor spending).

export const PERIODS = ['thisMonth', 'lastMonth', 'thisYear', 'all', 'custom']
export const FORMATS = ['csv', 'xlsx', 'pdf']
/** The formats that need Pro: the CSV is free */
export const PRO_FORMATS = ['xlsx', 'pdf']

const pad = (n) => String(n).padStart(2, '0')
/** A Date as the app stores dates: YYYY-MM-DD, local */
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const lastDayOf = (y, m) => new Date(y, m, 0).getDate() // m: 1-12

/**
 * The days a period covers, both included, and the part of its file name after "expensia-":
 * { start, end, slug }. start/end are null for "all" (the whole history). `custom`: { start, end }
 * as YYYY-MM-DD, swapped when backwards.
 */
export function periodRange(kind, today = new Date(), custom = null, lang = 'es') {
  const y = today.getFullYear()
  const m = today.getMonth() + 1
  switch (kind) {
    case 'thisMonth':
      return { kind, start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`, slug: `${y}-${pad(m)}` }
    case 'lastMonth': {
      const py = m === 1 ? y - 1 : y
      const pm = m === 1 ? 12 : m - 1
      return { kind, start: `${py}-${pad(pm)}-01`, end: `${py}-${pad(pm)}-${pad(lastDayOf(py, pm))}`, slug: `${py}-${pad(pm)}` }
    }
    case 'thisYear':
      return { kind, start: `${y}-01-01`, end: `${y}-12-31`, slug: `${y}` }
    case 'custom': {
      let a = custom?.start ?? isoDay(today)
      let b = custom?.end ?? isoDay(today)
      if (a > b) [a, b] = [b, a]
      return { kind, start: a, end: b, slug: a === b ? a : `${a}_${b}` }
    }
    default:
      return { kind: 'all', start: null, end: null, slug: lang === 'en' ? 'all' : 'todo' }
  }
}

// For a transfer row: 1 when it is a card payment (either half is in a credit card). Same rule as
// hooks/queries.js (TRANSFER_IS_CARD): a pair finds its other half by transferId; a row from
// before transferId knows only its own account.
const TRANSFER_IS_CARD = `CASE
  WHEN t.globalCategoryId NOT IN ('transfer_out', 'transfer_in') OR t.globalCategoryId IS NULL THEN 0
  WHEN t.transferId IS NOT NULL THEN COALESCE((SELECT MAX(a2.isCC) FROM transactions t2 JOIN accounts a2 ON a2.id = t2.accountId WHERE t2.transferId = t.transferId), 0)
  ELSE COALESCE(a.isCC, 0) END`

/** "AND t.date within the period's days" (a date may carry a time after the day) and its params */
function dateWhere({ start, end }) {
  const parts = []
  const params = []
  if (start) {
    parts.push('t.date >= ?')
    params.push(start)
  }
  if (end) {
    parts.push('t.date <= ?')
    params.push(`${end}\uffff`)
  }
  return { sql: parts.length ? `AND ${parts.join(' AND ')}` : '', params }
}

function accountWhere(accountIds) {
  if (!accountIds) return { sql: '', params: [] }
  if (!accountIds.length) return { sql: 'AND 0', params: [] }
  return { sql: `AND t.accountId IN (${accountIds.map(() => '?').join(',')})`, params: accountIds }
}

/** How many transactions an export would have: shown on the screen before exporting */
export async function countExport(range, accountIds = null) {
  const d = dateWhere(range)
  const a = accountWhere(accountIds)
  const rows = await querySQL(`SELECT COUNT(*) AS n FROM transactions t WHERE 1=1 ${d.sql} ${a.sql}`, [...d.params, ...a.params])
  return rows[0]?.n ?? 0
}

/**
 * The transactions of a period, oldest first, with what a file needs from their account and
 * category. `accountIds`: null for all accounts.
 */
export async function loadExportRows(range, accountIds = null) {
  const d = dateWhere(range)
  const a = accountWhere(accountIds)
  return querySQL(
    `SELECT t.id, t.type, t.amount, t.date, t.description, t.accountId, t.globalCategoryId, t.customCategoryId, t.transferId,
       t.installments, t.installmentAmount, t.installmentsSettledAt,
       a.name AS accountName, a.isCC AS accountIsCC, ${TRANSFER_IS_CARD} AS transferIsCard,
       c.name AS customCategoryName
     FROM transactions t
     LEFT JOIN accounts a ON t.accountId = a.id
     LEFT JOIN custom_categories c ON t.customCategoryId = c.id
     WHERE 1=1 ${d.sql} ${a.sql}
     ORDER BY t.date ASC, t.rowid ASC`,
    [...d.params, ...a.params]
  )
}

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100

/**
 * Each exported account's balance when the period ends: its balance now minus what was recorded
 * after that day (cards: the debt, negative). For "all", the balance now.
 */
export async function loadBalances(range, accountIds = null) {
  const accounts = await querySQL('SELECT id, name, isCC, amount FROM accounts ORDER BY isCC ASC, rowid ASC')
  const chosen = accountIds ? accounts.filter((acc) => accountIds.includes(acc.id)) : accounts
  const later = new Map()
  if (range.end) {
    const rows = await querySQL(
      `SELECT accountId, SUM(CASE WHEN type = 'i' THEN amount ELSE -amount END) AS net FROM transactions WHERE date > ? GROUP BY accountId`,
      [`${range.end}\uffff`]
    )
    for (const r of rows) later.set(r.accountId, r.net ?? 0)
  }
  return chosen.map((acc) => ({ id: acc.id, name: acc.name, isCC: !!acc.isCC, balance: cents((acc.amount ?? 0) - (later.get(acc.id) ?? 0)) }))
}

/** The amount as it moves its account: income positive, expenses (and a transfer out) negative */
export const signedAmount = (row) => cents(row.type === 'i' ? Math.abs(row.amount) : -Math.abs(row.amount))

/** expense | income | transfer | cardPayment | adjustment */
export function rowKind(row) {
  if (TRANSFER_CATEGORY_IDS.includes(row.globalCategoryId)) return row.transferIsCard ? 'cardPayment' : 'transfer'
  if (ADJUSTMENT_CATEGORY_IDS.includes(row.globalCategoryId)) return 'adjustment'
  return row.type === 'i' ? 'income' : 'expense'
}

/** Whether a row counts as income or spending in the totals */
export const counts = (row) => !UNCOUNTED_CATEGORY_IDS.includes(row.globalCategoryId)

const byId = new Map(Category.map((c) => [c.id, c]))
/** The category's name in the app's language, '' without one */
export function categoryName(row, lang = 'es') {
  if (row.customCategoryId && row.customCategoryName) return row.customCategoryName
  const cat = byId.get(row.globalCategoryId)
  if (!cat) return ''
  return lang === 'en' ? cat.nameEN : cat.nameES
}

/**
 * The period's totals: income, expenses and net (counted rows only), expenses and income by
 * category (largest first), and income, expenses and net by month (YYYY-MM, oldest first).
 */
export function summarize(rows, lang = 'es', noCategory = '') {
  let income = 0
  let expenses = 0
  const cats = { e: new Map(), i: new Map() }
  const months = new Map()
  for (const row of rows) {
    if (!counts(row)) continue
    const amount = Math.abs(Number(row.amount) || 0)
    const type = row.type === 'i' ? 'i' : 'e'
    if (type === 'i') income += amount
    else expenses += amount
    const key = row.customCategoryId ? `c:${row.customCategoryId}` : `g:${row.globalCategoryId ?? ''}`
    const name = categoryName(row, lang) || noCategory
    const cat = cats[type].get(key) ?? { name, total: 0, count: 0 }
    cat.total += amount
    cat.count += 1
    cats[type].set(key, cat)
    const month = String(row.date).slice(0, 7)
    const mo = months.get(month) ?? { month, income: 0, expenses: 0 }
    if (type === 'i') mo.income += amount
    else mo.expenses += amount
    months.set(month, mo)
  }
  const list = (map, total) =>
    [...map.values()]
      .map((c) => ({ ...c, total: cents(c.total), share: total > 0 ? c.total / total : 0 }))
      .sort((x, y) => y.total - x.total || x.name.localeCompare(y.name))
  return {
    income: cents(income),
    expenses: cents(expenses),
    net: cents(income - expenses),
    expenseCategories: list(cats.e, expenses),
    incomeCategories: list(cats.i, income),
    months: [...months.values()]
      .sort((x, y) => x.month.localeCompare(y.month))
      .map((mo) => ({ month: mo.month, income: cents(mo.income), expenses: cents(mo.expenses), net: cents(mo.income - mo.expenses) })),
  }
}

/** Everything a file is made from */
export async function loadExport(range, accountIds = null, lang = 'es', noCategory = '') {
  const [rows, balances] = await Promise.all([loadExportRows(range, accountIds), loadBalances(range, accountIds)])
  return { range, rows, balances, summary: summarize(rows, lang, noCategory), accountIds }
}
