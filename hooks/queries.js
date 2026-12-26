import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { querySQL, queryOneSQL } from '../services/db'
import Colors from '../constants/colors'
import Category, { TRANSFER_CATEGORY_IDS, TRANSFER_FILTER_ID, UNCATEGORIZED_ID, UNCOUNTED_CATEGORY_IDS } from '../utils/category'
import { normalizeText } from '@utils/normalizeText'

// For a transfer row: 1 when it is a card payment (either half is in a credit card). A pair finds
// its other half by transferId; a row from before transferId knows only its own account, so an old
// payment reads as one on the card's side and as a transfer on the other.
const TRANSFER_IS_CARD = `CASE
  WHEN t.globalCategoryId NOT IN ('transfer_out', 'transfer_in') OR t.globalCategoryId IS NULL THEN 0
  WHEN t.transferId IS NOT NULL THEN COALESCE((SELECT MAX(a2.isCC) FROM transactions t2 JOIN accounts a2 ON a2.id = t2.accountId WHERE t2.transferId = t.transferId), 0)
  ELSE COALESCE(a.isCC, 0) END`

// Totals and charts: transfers and balance adjustments are neither spending nor income
const UNCOUNTED_EXCLUSION = `AND (globalCategoryId IS NULL OR globalCategoryId NOT IN (${UNCOUNTED_CATEGORY_IDS.map(() => '?').join(',')}))`

// Neither a built-in nor a custom category (an empty string counts as none)
const UNCATEGORIZED_SQL = "NULLIF(t.globalCategoryId, '') IS NULL AND NULLIF(t.customCategoryId, '') IS NULL"

// ─── Query Keys ──────────────────────────────────────────────────────────────

export const QK = {
  user: ['user'],
  accounts: ['accounts'],
  transactions: (filters) => ['transactions', filters],
  transactionSearch: (text, type) => ['transactionSearch', text, type],
  monthSummary: (month) => ['monthSummary', month],
  calendarDots: (month) => ['calendarDots', month],
  dayTransactions: (date) => ['dayTransactions', date],
  customCategories: ['customCategories'],
  pendingPayments: ['pendingPayments'],
}

const PAGE_SIZE = 20

// ─── User ─────────────────────────────────────────────────────────────────────

export function useUser() {
  return useQuery({
    queryKey: QK.user,
    queryFn: () => queryOneSQL('SELECT * FROM users LIMIT 1'),
    staleTime: Infinity,
  })
}

// ─── Accounts ─────────────────────────────────────────────────────────────────

export function useAccounts() {
  return useQuery({
    queryKey: QK.accounts,
    queryFn: () => querySQL('SELECT * FROM accounts ORDER BY isCC ASC, rowid ASC'),
    staleTime: 30_000,
  })
}

// ─── Transactions (infinite scroll, with type filter) ─────────────────────────

export function useTransactions({ type = 'all' } = {}) {
  const typeCondition = type === 'all' ? '' : 'AND t.type = ?'
  const typeParam = type === 'all' ? [] : [type]

  return useInfiniteQuery({
    queryKey: QK.transactions({ type }),
    queryFn: async ({ pageParam = 0 }) => {
      return querySQL(
        `SELECT t.*,
           a.name AS accountName, a.icon AS accountIcon, a.cutoffDay AS accountCutoffDay, ${TRANSFER_IS_CARD} AS transferIsCard,
           c.name AS customCategoryName, c.icon AS customCategoryIcon, c.type AS customCategoryType, c.color AS customCategoryColor
         FROM transactions t
         LEFT JOIN accounts a ON t.accountId = a.id
         LEFT JOIN custom_categories c ON t.customCategoryId = c.id
         WHERE 1=1 ${typeCondition}
         ORDER BY t.date DESC, t.rowid DESC
         LIMIT ? OFFSET ?`,
        [...typeParam, PAGE_SIZE, pageParam * PAGE_SIZE]
      )
    },
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === PAGE_SIZE ? pages.length : undefined,
    initialPageParam: 0,
    staleTime: 0,
  })
}

// ─── Search text helpers (normalizeText lives in utils/normalizeText) ──────────

// For LIKE ... ESCAPE '\\': makes %, _ and \\ in user text literal
function escapeLike(str) {
  return str.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

// Typed amount → the digits SQLite prints for it. Amounts are REAL, so 1250.50 prints as "1250.5" and
// 100.00 as "100.0": drop thousands separators, the currency sign and trailing zeros after the point.
// Returns null when the text isn't a number (needs at least one digit, at most one point).
function searchableAmount(text) {
  const raw = text.replace(/[$\s,]/g, '')
  if (!/^\d*\.?\d*$/.test(raw) || !/\d/.test(raw)) return null
  return raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') || null : raw
}

function accentStripSQL(col) {
  const pairs = [
    ['á','a'],['Á','a'],['é','e'],['É','e'],['í','i'],['Í','i'],
    ['ó','o'],['Ó','o'],['ú','u'],['Ú','u'],['ü','u'],['Ü','u'],
    ['ñ','n'],['Ñ','n'],
  ]
  let expr = col
  for (const [from, to] of pairs) {
    expr = `REPLACE(${expr},'${from}','${to}')`
  }
  return `LOWER(${expr})`
}

// ─── Transaction search (hits SQLite directly — no pagination) ─────────────────

export function useTransactionSearch(text, filters = {}) {
  const { type = 'all', categoryId = null, categoryIsCustom = false, accountId = null, dateFrom = null, dateTo = null } = filters
  const normalized = normalizeText(text)

  const conditions = []
  const params = []

  // One box searches everything a row shows: its description, category (built-in names in
  // either language, or the custom one's name), account, and amount ("1,250", "$1250.5" and
  // "1250.50" all work). % and _ are escaped so they match themselves, not anything.
  const like = `%${escapeLike(normalized)}%`
  const amountText = searchableAmount(text)
  const builtInIds = normalized
    ? Category.filter((c) => normalizeText(c.nameES).includes(normalized) || normalizeText(c.nameEN).includes(normalized)).map((c) => c.id)
    : []
  const anyOf = [
    `${accentStripSQL('t.description')} LIKE ? ESCAPE '\\'`,
    `${accentStripSQL('c.name')} LIKE ? ESCAPE '\\'`,
    `${accentStripSQL('a.name')} LIKE ? ESCAPE '\\'`,
  ]
  params.push(like, like, like)
  if (amountText) {
    anyOf.push('CAST(ABS(t.amount) AS TEXT) LIKE ?')
    params.push(`%${amountText}%`)
  }
  if (builtInIds.length) {
    anyOf.push(`t.globalCategoryId IN (${builtInIds.map(() => '?').join(', ')})`)
    params.push(...builtInIds)
  }
  conditions.push(`(${anyOf.join(' OR ')})`)

  if (type === 'e' || type === 'i') { conditions.push('t.type = ?'); params.push(type) }
  if (categoryId === TRANSFER_FILTER_ID) {
    // "Transferencias": both halves, sent and received
    conditions.push(`t.globalCategoryId IN (${TRANSFER_CATEGORY_IDS.map(() => '?').join(', ')})`)
    params.push(...TRANSFER_CATEGORY_IDS)
  } else if (categoryId === UNCATEGORIZED_ID) {
    conditions.push(`(${UNCATEGORIZED_SQL})`)
  } else if (categoryId) {
    conditions.push(categoryIsCustom ? 't.customCategoryId = ?' : 't.globalCategoryId = ?')
    params.push(categoryId)
  }
  if (accountId) { conditions.push('t.accountId = ?'); params.push(accountId) }
  if (dateFrom) { conditions.push('t.date >= ?'); params.push(dateFrom) }
  if (dateTo)   { conditions.push('t.date <= ?'); params.push(dateTo) }

  return useQuery({
    queryKey: ['transactionSearch', text, filters],
    queryFn: () => querySQL(
      `SELECT t.*,
         a.name AS accountName, a.icon AS accountIcon, a.cutoffDay AS accountCutoffDay, ${TRANSFER_IS_CARD} AS transferIsCard,
         c.name AS customCategoryName, c.icon AS customCategoryIcon, c.type AS customCategoryType, c.color AS customCategoryColor
       FROM transactions t
       LEFT JOIN accounts a ON t.accountId = a.id
       LEFT JOIN custom_categories c ON t.customCategoryId = c.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY t.date DESC, t.rowid DESC
       LIMIT 200`,
      params
    ),
    // A blank query would match every row
    enabled: normalized.length > 0,
    staleTime: 0,
  })
}

// ─── Filtered transactions (category, date range, sort — no pagination) ────────

export function useFilteredTransactions(filters = {}, { enabled = true } = {}) {
  const {
    type = 'all',
    categoryId = null,
    categoryIsCustom = false,
    accountId = null,
    dateFrom = null,
    dateTo = null,
    sortBy = 'date',
    sortOrder = 'DESC',
  } = filters

  const conditions = ['1=1']
  const params = []

  if (type === 'e' || type === 'i') { conditions.push('t.type = ?'); params.push(type) }
  if (categoryId === TRANSFER_FILTER_ID) {
    // "Transferencias": both halves, sent and received
    conditions.push(`t.globalCategoryId IN (${TRANSFER_CATEGORY_IDS.map(() => '?').join(', ')})`)
    params.push(...TRANSFER_CATEGORY_IDS)
  } else if (categoryId === UNCATEGORIZED_ID) {
    conditions.push(`(${UNCATEGORIZED_SQL})`)
  } else if (categoryId) {
    conditions.push(categoryIsCustom ? 't.customCategoryId = ?' : 't.globalCategoryId = ?')
    params.push(categoryId)
  }
  if (accountId) { conditions.push('t.accountId = ?'); params.push(accountId) }
  if (dateFrom) { conditions.push('t.date >= ?'); params.push(dateFrom) }
  if (dateTo)   { conditions.push('t.date <= ?'); params.push(dateTo) }

  const excludeTransfers = filters.excludeTransfers === true
  if (excludeTransfers) {
    conditions.push(
      `(t.globalCategoryId IS NULL OR t.globalCategoryId NOT IN (${UNCOUNTED_CATEGORY_IDS.map(() => '?').join(',')}))`
    )
    params.push(...UNCOUNTED_CATEGORY_IDS)
  }

  const orderCol = sortBy === 'amount' ? 'CAST(t.amount AS REAL)' : 't.date'

  return useQuery({
    queryKey: ['filteredTransactions', filters],
    queryFn: () => querySQL(
      `SELECT t.*,
         a.name AS accountName, a.icon AS accountIcon, a.cutoffDay AS accountCutoffDay, ${TRANSFER_IS_CARD} AS transferIsCard,
         c.name AS customCategoryName, c.icon AS customCategoryIcon, c.type AS customCategoryType, c.color AS customCategoryColor
       FROM transactions t
       LEFT JOIN accounts a ON t.accountId = a.id
       LEFT JOIN custom_categories c ON t.customCategoryId = c.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${orderCol} ${sortOrder}, t.rowid DESC
       LIMIT 500`,
      params
    ),
    enabled,
    staleTime: 0,
  })
}

/** Last calendar day of month as `YYYY-MM-DD` (for inclusive `dateTo`). */
export function lastDayOfMonthIso(monthYYYYMM) {
  const [y, m] = monthYYYYMM.split('-').map(Number)
  const last = new Date(y, m, 0)
  return `${y}-${String(m).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`
}

/** Transactions in `month` for one category (pie legend drill-down). */
export function usePieChartCategoryTransactions(month, type, categoryId, categoryIsCustom) {
  const dateFrom = month ? `${month}-01` : null
  const dateTo = month ? lastDayOfMonthIso(month) : null
  const enabled =
    !!month &&
    !!categoryId &&
    (type === 'e' || type === 'i')

  return useFilteredTransactions(
    {
      type,
      categoryId,
      categoryIsCustom,
      dateFrom,
      dateTo,
      sortBy: 'date',
      sortOrder: 'DESC',
      excludeTransfers: true,
    },
    { enabled }
  )
}

// ─── Month summary (income + expenses totals) ──────────────────────────────────

/**
 * Income and expense totals for `month` ('YYYY-MM'). With `throughDay`, only days 1..throughDay
 * count, so a month in progress can be compared against the same stretch of another month.
 */
export function useMonthSummary(month, throughDay) {
  return useQuery({
    queryKey: [...QK.monthSummary(month), throughDay ?? 'all'],
    queryFn: async () => {
      const [year, monthNum] = month.split('-').map(Number)
      const daysInMonth = new Date(year, monthNum, 0).getDate()
      const next = throughDay && throughDay < daysInMonth
        ? `${month}-${String(throughDay + 1).padStart(2, '0')}`
        : monthNum === 12
          ? `${year + 1}-01-01`
          : `${year}-${String(monthNum + 1).padStart(2, '0')}-01`
      const start = `${month}-01`

      const rows = await querySQL(
        `SELECT type, SUM(amount) as total
         FROM transactions
         WHERE date >= ? AND date < ?
         ${UNCOUNTED_EXCLUSION}
         GROUP BY type`,
        [start, next, ...UNCOUNTED_CATEGORY_IDS]
      )

      let income = 0, expenses = 0
      for (const row of rows) {
        if (row.type === 'i') income = row.total
        else if (row.type === 'e') expenses = row.total
      }
      return { income, expenses }
    },
    staleTime: 0,
  })
}

// ─── Calendar dots (which dates have transactions in the month) ────────────────

export function useCalendarDots(month) {
  return useQuery({
    queryKey: QK.calendarDots(month),
    queryFn: async () => {
      const [year, monthNum] = month.split('-').map(Number)
      const next = monthNum === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(monthNum + 1).padStart(2, '0')}-01`
      const start = `${month}-01`

      const rows = await querySQL(
        `SELECT date, type FROM transactions
         WHERE date >= ? AND date < ?`,
        [start, next]
      )

      // Build { 'YYYY-MM-DD': { dots: [{key:'income',...},{key:'expense',...}] } }
      const dots = {}
      for (const row of rows) {
        if (!dots[row.date]) dots[row.date] = { dots: [] }
        const existing = dots[row.date].dots
        const key = row.type === 'i' ? 'income' : 'expense'
        if (!existing.some(d => d.key === key)) {
          existing.push(
            row.type === 'i'
              ? { key: 'income', color: Colors.secondary }
              : { key: 'expense', color: Colors.accent }
          )
        }
      }
      return dots
    },
    staleTime: 0,
  })
}

// ─── Pie chart data (category breakdown for a month) ──────────────────────────

export function useMonthCategoryBreakdown(month) {
  return useQuery({
    queryKey: ['monthCategoryBreakdown', month],
    queryFn: async () => {
      const [year, monthNum] = month.split('-').map(Number)
      const next = monthNum === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(monthNum + 1).padStart(2, '0')}-01`
      const start = `${month}-01`

      const rows = await querySQL(
        `SELECT type,
           COALESCE(NULLIF(globalCategoryId, ''), NULLIF(customCategoryId, ''), '${UNCATEGORIZED_ID}') AS categoryId,
           SUM(amount) as total
         FROM transactions
         WHERE date >= ? AND date < ?
         ${UNCOUNTED_EXCLUSION}
         GROUP BY type, categoryId
         ORDER BY type ASC, total DESC`,
        [start, next, ...UNCOUNTED_CATEGORY_IDS]
      )

      // Largest first, except "Sin categoría", which always goes last
      const typeI = {}, typeE = {}
      const ordered = [...rows.filter((r) => r.categoryId !== UNCATEGORIZED_ID), ...rows.filter((r) => r.categoryId === UNCATEGORIZED_ID)]
      for (const row of ordered) {
        if (row.type === 'i') typeI[row.categoryId] = row.total
        else typeE[row.categoryId] = row.total
      }
      return { typeI, typeE }
    },
    staleTime: 0,
  })
}

/**
 * How many expenses and incomes in `month` have no category, for the notice on Resumen. Its key
 * starts like the breakdown's, so the same invalidation refreshes it.
 */
export function useUncategorizedCount(month) {
  return useQuery({
    queryKey: ['monthCategoryBreakdown', month, 'uncategorized'],
    queryFn: async () => {
      const rows = await querySQL(
        `SELECT t.type, COUNT(*) AS n
         FROM transactions t
         WHERE t.date >= ? AND t.date <= ? AND ${UNCATEGORIZED_SQL}
         GROUP BY t.type`,
        [`${month}-01`, lastDayOfMonthIso(month)]
      )
      const count = { e: 0, i: 0 }
      for (const row of rows) if (row.type === 'e' || row.type === 'i') count[row.type] = row.n
      return count
    },
    staleTime: 0,
  })
}

// ─── Day transactions ──────────────────────────────────────────────────────────

export function useDayTransactions(date) {
  return useQuery({
    queryKey: QK.dayTransactions(date),
    queryFn: () => querySQL(
      `SELECT t.*,
         a.name AS accountName, a.icon AS accountIcon, a.cutoffDay AS accountCutoffDay, ${TRANSFER_IS_CARD} AS transferIsCard,
         c.name AS customCategoryName, c.icon AS customCategoryIcon, c.type AS customCategoryType, c.color AS customCategoryColor
       FROM transactions t
       LEFT JOIN accounts a ON t.accountId = a.id
       LEFT JOIN custom_categories c ON t.customCategoryId = c.id
       WHERE t.date = ?
       ORDER BY t.rowid DESC`,
      [date]
    ),
    staleTime: 0,
  })
}

// ─── Custom categories ─────────────────────────────────────────────────────────

export function useCustomCategories() {
  return useQuery({
    queryKey: QK.customCategories,
    queryFn: () => querySQL('SELECT * FROM custom_categories ORDER BY rowid ASC'),
    staleTime: Infinity,
  })
}

// ─── Apple Pay payments to complete (local only) ──────────────────────────────

export function usePendingPayments() {
  return useQuery({
    queryKey: QK.pendingPayments,
    queryFn: () => querySQL('SELECT * FROM pending_payments ORDER BY createdAt DESC'),
    staleTime: 30_000,
  })
}

// ─── Single transaction (for edit screen) ─────────────────────────────────────

export function useTransaction(id) {
  return useQuery({
    queryKey: ['transaction', id],
    queryFn: () => queryOneSQL(
      `SELECT t.*,
         a.name AS accountName, a.icon AS accountIcon, a.cutoffDay AS accountCutoffDay, ${TRANSFER_IS_CARD} AS transferIsCard,
         c.name AS customCategoryName, c.icon AS customCategoryIcon, c.type AS customCategoryType, c.color AS customCategoryColor
       FROM transactions t
       LEFT JOIN accounts a ON t.accountId = a.id
       LEFT JOIN custom_categories c ON t.customCategoryId = c.id
       WHERE t.id = ? OR t.backendId = ?`,
      [id, id]
    ),
    enabled: !!id,
    staleTime: 0,
  })
}

// A card's purchases with a plan (compras a meses), newest first: utils/installments works out
// what's paid, left and due from them. Under 'transactions', so every save refreshes it.
/** Every credit card's purchases a meses, for the card dates under Resumen's calendar (components/summary/CardDates) */
export function useAllCardPlans() {
  return useQuery({
    queryKey: ['transactions', 'plans', 'all'],
    queryFn: () => querySQL(
      `SELECT t.* FROM transactions t JOIN accounts a ON a.id = t.accountId
       WHERE a.isCC = 1 AND t.installments IS NOT NULL AND t.type = 'e'
       ORDER BY t.date DESC, t.rowid DESC`
    ),
  })
}

export function useCardPlans(accountId) {
  return useQuery({
    queryKey: ['transactions', 'plans', accountId],
    queryFn: () => querySQL(
      `SELECT * FROM transactions
       WHERE accountId = ? AND installments IS NOT NULL AND type = 'e'
       ORDER BY date DESC, rowid DESC`,
      [accountId]
    ),
    enabled: !!accountId,
  })
}

// ─── Invalidation helpers ──────────────────────────────────────────────────────

export function useInvalidateAll() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['transactions'] })
    qc.invalidateQueries({ queryKey: ['transactionSearch'] })
    qc.invalidateQueries({ queryKey: ['filteredTransactions'] })
    qc.invalidateQueries({ queryKey: ['monthSummary'] })
    qc.invalidateQueries({ queryKey: ['calendarDots'] })
    qc.invalidateQueries({ queryKey: ['monthCategoryBreakdown'] })
    qc.invalidateQueries({ queryKey: ['dayTransactions'] })
    qc.invalidateQueries({ queryKey: QK.accounts })
  }
}
