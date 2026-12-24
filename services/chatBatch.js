import { querySQL } from './db'
import { matchesId } from './aiContext'

// A batch of drafts from the chat: a ticket with several purchases, a bank screenshot or a PDF
// statement (proposal: propuesta-chat-voz-fotos-lotes.md, section 3). Every draft is a `create`
// with the usual shape; the user checks the ones to keep in the batch review (screens/BatchReviewScreen), and each is saved with
// its draft's id as the row's id (the server's clientId), so a second save adds nothing.

const cents = (n) => Math.round(Number(n) * 100)
const DAY = 24 * 60 * 60 * 1000
const dayOf = (iso) => {
  const [y, m, d] = String(iso ?? '').slice(0, 10).split('-').map(Number)
  return y && m && d ? Date.UTC(y, m - 1, d) : null
}
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10)

/**
 * A card's payment in a statement (kind "card_payment", savable: false): shown in the sheet, marked
 * to be recorded as a transfer, and never saved from the batch
 */
export const isCardPayment = (draft) => draft?.kind === 'card_payment' || draft?.savable === false

/** The drafts the sheet can save: everything but a card's payment */
export const savable = (drafts) => drafts.filter((d) => !isCardPayment(d))

/** The signed total of these drafts: incomes add, expenses take away */
export const netTotal = (drafts) =>
  drafts.reduce((sum, d) => {
    const n = Number(d.transaction?.amount)
    if (!Number.isFinite(n)) return sum
    return sum + (d.transaction?.type === 'i' ? n : -n)
  }, 0)

/** Which of these draft ids are already saved on this phone */
export async function savedIds(ids) {
  const found = new Set()
  // SQLite takes up to 999 parameters at once
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    const rows = await querySQL(`SELECT id FROM transactions WHERE id IN (${part.map(() => '?').join(',')})`, part)
    rows.forEach((r) => found.add(String(r.id)))
  }
  return found
}

/**
 * Which of these rows look already recorded on this phone: the same type and amount in the same
 * account, two days or less apart. Each existing row answers for one only, so two equal purchases
 * on a ticket against one recorded purchase leave the second one checked. A row is
 * `{ id, type, amount, date, accountId }` with a local account id; `ignore` are ids that are no
 * match (the batch's own drafts, once saved).
 */
export async function localDuplicates(items, ignore = []) {
  const dupes = new Set()
  const ready = items.map((x) => ({ ...x, day: dayOf(x.date) })).filter((x) => x.accountId != null && x.day != null)
  if (!ready.length) return dupes

  const days = ready.map((x) => x.day)
  const accountIds = [...new Set(ready.map((x) => String(x.accountId)))]
  const skip = new Set(ignore.map(String))
  const rows = await querySQL(
    `SELECT id, accountId, amount, date, type FROM transactions
     WHERE accountId IN (${accountIds.map(() => '?').join(',')}) AND date >= ? AND date <= ?`,
    [...accountIds, isoOf(Math.min(...days) - 2 * DAY), `${isoOf(Math.max(...days) + 2 * DAY)}\uffff`],
  )
  const used = new Set()
  for (const x of ready) {
    const match = rows.find(
      (r) =>
        !used.has(r.id) &&
        !skip.has(String(r.id)) &&
        String(r.accountId) === String(x.accountId) &&
        r.type === x.type &&
        cents(r.amount) === cents(x.amount) &&
        Math.abs(dayOf(r.date) - x.day) <= 2 * DAY,
    )
    if (match) {
      used.add(match.id)
      dupes.add(String(x.id))
    }
  }
  return dupes
}

/** Whether a review row is checked: as the user set it by hand, else unless it looks already recorded */
export const isChecked = (row, dupes, key) => row.picked ?? !dupes.has(key)

/**
 * The rows once duplicates are worked out again (the batch moved to another account): a check set
 * by hand stays, unless that row's duplicate state changed. `keyOf` gives a row's key in the sets.
 */
export const keepPicks = (rows, before, found, keyOf) =>
  rows.map((r) => {
    const key = keyOf(r)
    return key != null && before.has(key) !== found.has(key) ? { ...r, picked: null } : r
  })

/**
 * The IA screen's bank rows (a screenshot or a PDF statement, from /bank-parse) as localDuplicates
 * reads them: they come without ids, so each goes by its localKey, all in the batch's account
 */
export const importItems = (rows, accountId) =>
  rows.map((r) => ({ id: r.localKey, type: r.type, amount: parseFloat(r.amountText), date: r.date, accountId }))

/**
 * The drafts that look already recorded, in the accounts the server gave them: the server's own
 * `possibleDuplicate` (it may see rows this phone hasn't pulled yet) and this phone's rows
 */
export async function duplicateIds(drafts, accounts) {
  const flagged = drafts.filter((d) => d.possibleDuplicate).map((d) => String(d.id))
  const items = savable(drafts)
    .filter((d) => !d.possibleDuplicate)
    .map((d) => ({
      id: d.id,
      type: d.transaction?.type,
      amount: d.transaction?.amount,
      date: d.transaction?.date,
      accountId: accounts.find((a) => matchesId(a, d.transaction?.accountId))?.id ?? null,
    }))
  const local = await localDuplicates(items, drafts.map((d) => d.id))
  return new Set([...flagged, ...local])
}

/**
 * The statement's closing balance for the account the batch goes to. `closingBalance` follows
 * account.amount for the account the server read it for (a card's debt negative, `isCreditCard`),
 * so moving the batch between a card and a liquid account turns the printed figure around.
 */
export function closingFor(statement, account, readAsCard) {
  if (statement?.closingBalance == null || !account) return null
  const wasCard = typeof statement.isCreditCard === 'boolean' ? statement.isCreditCard : !!readAsCard
  const printed = wasCard ? -Number(statement.closingBalance) : Number(statement.closingBalance)
  return account.isCC ? -printed : printed
}

/** Whether a statement says when its period ends: without it there is nothing to compare */
export const hasPeriodEnd = (statement) => dayOf(statement?.periodEnd) != null

/**
 * The net of an account's rows dated after the statement's period (incomes add, expenses take
 * away), leaving out the batch's own drafts (`ignore`): what to take from the account's balance now
 * to get its balance at the period's end. A November statement imported on December 24 must not
 * count December's rows against November's closing balance. 0 without a valid `periodEnd`.
 */
export async function netAfter(accountId, periodEnd, ignore = []) {
  const day = String(periodEnd ?? '').slice(0, 10)
  if (accountId == null || dayOf(day) == null) return 0
  const skip = new Set(ignore.map(String))
  const rows = await querySQL('SELECT id, type, amount FROM transactions WHERE accountId = ? AND date > ?', [
    String(accountId),
    // A row's date may carry a time after the day
    `${day}\uffff`,
  ])
  const net = rows.reduce((sum, r) => {
    if (skip.has(String(r.id))) return sum
    const n = Number(r.amount)
    if (!Number.isFinite(n)) return sum
    return sum + (r.type === 'i' ? n : -n)
  }, 0)
  return Math.round(net * 100) / 100
}

/**
 * The statement's closing balance against what the account would have at the period's end once
 * the checked drafts are saved. `closingBalance` follows account.amount (a card's debt is
 * negative), and so does `delta`; `end` and `after` are as the user reads them (a card's as its
 * debt). null without a statement, its account, a closing balance (the server leaves it out of a
 * card's statement with months without interest) or the period's end. `balance` is the account's
 * amount on this phone now; `later` the net of its rows after the period (netAfter); `pending` the
 * drafts still to be saved.
 */
export function statementCheck(statement, account, balance, later, pending) {
  if (!statement || !account || statement.closingBalance == null) return null
  if (!hasPeriodEnd(statement)) return null
  const closing = Number(statement.closingBalance)
  if (!Number.isFinite(closing)) return null
  const isCC = !!account.isCC
  const atPeriodEnd = (Number(balance) || 0) - (Number(later) || 0)
  const projected = Math.round((atPeriodEnd + netTotal(pending)) * 100) / 100
  const delta = Math.round((closing - projected) * 100) / 100
  return { end: isCC ? -closing : closing, after: isCC ? -projected : projected, isCC, delta }
}

/** The #30 adjustment's target for a statement: a card's real debt, or the real balance */
export const statementTarget = (statement, isCC) =>
  isCC ? { isCreditCard: true, realDebt: -Number(statement.closingBalance) } : { realBalance: Number(statement.closingBalance) }
