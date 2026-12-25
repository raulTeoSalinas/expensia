// Compras a meses (MSI y con intereses). The purchase stays one expense for its full price; the
// plan lives on the same row (installments, installmentAmount, installmentsSettledAt) and the
// card's cutoffDay places each monthly payment on a statement. Everything here is worked out from
// those fields and today's date, never stored, so a new cutoff day recalculates it all.
// Same rules and the same test cases as the API (src/lib/installments.ts); see
// scripts/check-installments.mjs. Pure functions: dates are 'YYYY-MM-DD' strings, money in pesos.

export const INSTALLMENT_CHOICES = [3, 6, 9, 12, 18, 24]
export const MIN_INSTALLMENTS = 2
export const MAX_INSTALLMENTS = 48

const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`
const parts = (date) => String(date).slice(0, 10).split('-').map(Number)
const cents = (amount) => Math.round(Number(amount) * 100)
const pesos = (c) => c / 100

// m: 1–12
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()

// The month `offset` months after (y, m)
const addMonths = (y, m, offset) => {
  const index = y * 12 + (m - 1) + offset
  return [Math.floor(index / 12), (index % 12) + 1]
}

// corte(año, mes) = min(cutoffDay, díasDelMes)
export const cutoffOn = (y, m, cutoffDay) => iso(y, m, Math.min(Number(cutoffDay), daysInMonth(y, m)))

export const isValidDay = (day) => Number.isInteger(day) && day >= 1 && day <= 31
export const isValidInstallments = (n) => Number.isInteger(n) && n >= MIN_INSTALLMENTS && n <= MAX_INSTALLMENTS

// The first statement: the first cutoff on or after the purchase (bought on the cutoff day, it
// goes on that statement)
export function firstStatement(purchaseDate, cutoffDay) {
  const [y, m] = parts(purchaseDate)
  const same = cutoffOn(y, m, cutoffDay)
  if (same >= String(purchaseDate).slice(0, 10)) return same
  const [ny, nm] = addMonths(y, m, 1)
  return cutoffOn(ny, nm, cutoffDay)
}

// Statement k (1 to n): the first statement's month plus k − 1, the day cut to the month's length
export function statementDate(purchaseDate, cutoffDay, k) {
  const [y, m] = parts(firstStatement(purchaseDate, cutoffDay))
  const [ky, km] = addMonths(y, m, k - 1)
  return cutoffOn(ky, km, cutoffDay)
}

// truncar(precio × 100 ÷ n) ÷ 100: the automatic monthly payment
export const baseInstallment = (price, n) => pesos(Math.floor(cents(price) / n))

// Each of the n payments. Automatic: 1 to n − 1 are the base, the last takes the cents left.
// With interest (installmentAmount set): all equal to it.
export function installmentAmounts(price, n, installmentAmount = null) {
  if (installmentAmount != null) return Array.from({ length: n }, () => pesos(cents(installmentAmount)))
  const base = Math.floor(cents(price) / n)
  return Array.from({ length: n }, (_, i) => pesos(i === n - 1 ? cents(price) - base * (n - 1) : base))
}

// installmentAmount × n − precio, only when it's over the base by more than 0.01
export function interestOf(price, n, installmentAmount = null) {
  if (installmentAmount == null) return 0
  const extra = cents(installmentAmount) - Math.floor(cents(price) / n)
  if (extra <= 1) return 0
  return pesos(cents(installmentAmount) * n - cents(price))
}

// What the user may type as the monthly payment: from the base up to the price
export function isValidInstallmentAmount(price, n, amount) {
  const c = cents(amount)
  return Number.isFinite(c) && c >= Math.floor(cents(price) / n) && c <= cents(price)
}

// The value to store as installmentAmount: null when it's the automatic one (within a cent of
// the base), so only a plan with interest keeps it
export function storedInstallmentAmount(price, n, amount) {
  if (amount == null || amount === '') return null
  return interestOf(price, n, amount) > 0 ? pesos(cents(amount)) : null
}

// How many statements are on or before today (at most n); a settled plan counts as all paid
export function paidCount({ date, installments, installmentsSettledAt }, cutoffDay, today) {
  const n = Number(installments)
  if (installmentsSettledAt) return n
  let paid = 0
  for (let k = 1; k <= n; k++) {
    if (statementDate(date, cutoffDay, k) <= today) paid = k
    else break
  }
  return paid
}

// S: the card's latest cutoff on or before today
export function latestStatement(cutoffDay, today) {
  const [y, m] = parts(today)
  const here = cutoffOn(y, m, cutoffDay)
  if (here <= today) return here
  const [py, pm] = addMonths(y, m, -1)
  return cutoffOn(py, pm, cutoffDay)
}

// The first date after the statement whose day is min(dueDay, días del mes)
export function dueDateAfter(statement, dueDay) {
  if (!isValidDay(Number(dueDay))) return null
  const [y, m] = parts(statement)
  const here = iso(y, m, Math.min(Number(dueDay), daysInMonth(y, m)))
  if (here > statement) return here
  const [ny, nm] = addMonths(y, m, 1)
  return iso(ny, nm, Math.min(Number(dueDay), daysInMonth(ny, nm)))
}

export const hasPlan = (tx) => tx?.installments != null && Number(tx.installments) >= MIN_INSTALLMENTS
export const isActivePlan = (tx) => hasPlan(tx) && !tx.installmentsSettledAt

// A plan that still has payments to go on the card's cutoff day: not settled and not finished
// (the API's activePlans). Only these keep a card from losing its cutoff day; without one there's
// no schedule, so none is pending.
export const hasPendingPayments = (tx, cutoffDay, today) =>
  isActivePlan(tx) && isValidDay(Number(cutoffDay)) && paidCount(tx, cutoffDay, today) < Number(tx.installments)

// Everything a screen shows about one purchase's plan, or null without a plan or a cutoff day.
// tx: { amount, date, installments, installmentAmount, installmentsSettledAt }
export function planSummary(tx, cutoffDay, today) {
  if (!hasPlan(tx) || !isValidDay(Number(cutoffDay))) return null
  const n = Number(tx.installments)
  const price = Number(tx.amount)
  const amountOverride = tx.installmentAmount != null ? Number(tx.installmentAmount) : null
  // A stored amount is every payment, even within a cent of the base (the API's payments());
  // it only counts as interest when it's more than a cent over
  const interest = interestOf(price, n, amountOverride)
  const amounts = installmentAmounts(price, n, amountOverride)
  const settled = !!tx.installmentsSettledAt
  const paid = paidCount(tx, cutoffDay, today)
  const remaining = settled ? 0 : pesos(amounts.slice(paid).reduce((sum, a) => sum + cents(a), 0))
  return {
    months: n,
    monthly: amountOverride ?? baseInstallment(price, n),
    amounts,
    total: pesos(amounts.reduce((sum, a) => sum + cents(a), 0)),
    interest,
    withInterest: interest > 0,
    paid,
    remaining,
    settled,
    settledAt: tx.installmentsSettledAt ?? null,
    first: statementDate(tx.date, cutoffDay, 1),
    last: statementDate(tx.date, cutoffDay, n),
    // The statement of the next payment, null once they're all in (or settled)
    next: !settled && paid < n ? statementDate(tx.date, cutoffDay, paid + 1) : null,
  }
}

// What's due on the card from its plans: on S (its latest statement), the payment k of each
// active plan whose statement k is exactly S. dueDate only with a dueDay.
// Also what's left of all its active plans.
export function cardInstallments(plans, cutoffDay, dueDay, today) {
  if (!isValidDay(Number(cutoffDay))) return null
  const statement = latestStatement(cutoffDay, today)
  let due = 0
  let dueCount = 0
  let remaining = 0
  const active = []
  for (const tx of plans) {
    if (!isActivePlan(tx)) continue
    const summary = planSummary(tx, cutoffDay, today)
    if (!summary) continue
    remaining += cents(summary.remaining)
    if (summary.remaining > 0) active.push({ tx, summary })
    for (let k = 1; k <= summary.months; k++) {
      const date = statementDate(tx.date, cutoffDay, k)
      if (date === statement) {
        due += cents(summary.amounts[k - 1])
        dueCount++
      }
      if (date >= statement) break
    }
  }
  return {
    statement,
    dueDate: dueDateAfter(statement, dueDay),
    due: pesos(due),
    // How many plans have a payment on S
    dueCount,
    remaining: pesos(remaining),
    plans: active,
  }
}

// Whether the card sheet shows its "Meses sin intereses" box: while a plan is running, and also in
// the month of a plan's last payment (nothing left to list, but that payment is still due)
export const showsCardInstallments = (status) => !!status && (status.plans.length > 0 || status.due > 0)

// Two plans are the same when they have the same months and charge the same: a stored monthly
// payment within a cent of the base is the automatic one (storedInstallmentAmount), so 1000 stored
// on 12000 over 12 is the same plan as none stored. Each is { amount, installments, installmentAmount }.
const chargedCents = (price, n, amount) => (amount != null && interestOf(price, n, Number(amount)) > 0 ? cents(amount) : null)
export function samePlanTerms(a, b) {
  if (!hasPlan(a) || !hasPlan(b)) return false
  const n = Number(a.installments)
  if (Number(b.installments) !== n) return false
  return chargedCents(Number(a.amount), n, a.installmentAmount) === chargedCents(Number(b.amount), n, b.installmentAmount)
}

// Who can carry a plan: an expense on a credit card that isn't half of a transfer or an adjustment
export const canHavePlan = ({ type, account, globalCategoryId, transferId }) =>
  type === 'e' && !!account?.isCC && !transferId &&
  !['transfer_out', 'transfer_in', 'adjustment_in', 'adjustment_out'].includes(globalCategoryId)

// A statement's days for its card, from /bank-parse's `statement { cutoffDate, dueDate }`
// (YYYY-MM-DD each, or null): { cutoffDay, dueDay }, or null when it doesn't print a cutoff date.
const dayOfIso = (date) => {
  const m = typeof date === 'string' ? date.match(/^\d{4}-\d{2}-(\d{2})$/) : null
  const day = m ? Number(m[1]) : null
  return isValidDay(day) ? day : null
}
export function statementDays(statement) {
  const cutoffDay = dayOfIso(statement?.cutoffDate)
  return cutoffDay ? { cutoffDay, dueDay: dayOfIso(statement?.dueDate) } : null
}

// A statement row's plan, from /bank-parse (`installments`, and `installmentAmount` only with
// interest): { installments, installmentAmount }, or null when it has none or doesn't fit the price.
export function importedPlan({ installments, installmentAmount }, price) {
  const months = Number(installments)
  if (!isValidInstallments(months)) return null
  const typed = installmentAmount != null ? Number(installmentAmount) : null
  const monthly = typed != null && isValidInstallmentAmount(Number(price), months, typed) ? storedInstallmentAmount(Number(price), months, typed) : null
  return { installments: months, installmentAmount: monthly }
}
