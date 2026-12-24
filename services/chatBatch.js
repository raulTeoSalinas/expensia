import { querySQL } from './db'
import { localRefs, localValues } from './chatDrafts'
import { matchesId } from './aiContext'

// A batch of drafts from the chat: a ticket with several purchases, a bank screenshot or a PDF
// statement (proposal: propuesta-chat-voz-fotos-lotes.md, section 3). Every draft is a `create`
// with the usual shape; the user checks the ones to keep in the review sheet, and each is saved with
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
 * The drafts that look already recorded on this phone: the same amount in the same account, two
 * days or less apart. Each existing row answers for one draft only, so two equal purchases on a
 * ticket against one recorded purchase leave the second one checked. The server's own
 * `possibleDuplicate` counts too: it may see rows this phone hasn't pulled yet.
 */
export async function duplicateIds(drafts, accounts) {
  const dupes = new Set(drafts.filter((d) => d.possibleDuplicate).map((d) => d.id))
  const withAccount = savable(drafts)
    .map((d) => ({ d, account: accounts.find((a) => matchesId(a, d.transaction?.accountId)), day: dayOf(d.transaction?.date) }))
    .filter((x) => x.account && x.day != null)
  if (!withAccount.length) return dupes

  const days = withAccount.map((x) => x.day)
  const accountIds = [...new Set(withAccount.map((x) => String(x.account.id)))]
  const draftIds = new Set(drafts.map((d) => String(d.id)))
  const rows = await querySQL(
    `SELECT id, accountId, amount, date, type FROM transactions
     WHERE accountId IN (${accountIds.map(() => '?').join(',')}) AND date >= ? AND date <= ?`,
    [...accountIds, isoOf(Math.min(...days) - 2 * DAY), `${isoOf(Math.max(...days) + 2 * DAY)}\uffff`],
  )
  const used = new Set()
  for (const { d, account, day } of withAccount) {
    if (dupes.has(d.id)) continue
    const match = rows.find(
      (r) =>
        !used.has(r.id) &&
        !draftIds.has(String(r.id)) &&
        String(r.accountId) === String(account.id) &&
        r.type === d.transaction.type &&
        cents(r.amount) === cents(d.transaction.amount) &&
        Math.abs(dayOf(r.date) - day) <= 2 * DAY,
    )
    if (match) {
      used.add(match.id)
      dupes.add(d.id)
    }
  }
  return dupes
}

/**
 * The rows to save for these drafts, with local ids, and the drafts whose account or category isn't
 * on this phone, or whose amount or date doesn't work (those open the form instead)
 */
export function batchRows(drafts, accounts, customCats) {
  const rows = []
  const incomplete = new Set()
  for (const d of drafts) {
    const tx = d.transaction ?? {}
    const refs = localRefs(tx, accounts, customCats)
    if (!refs.complete || !(Number(tx.amount) > 0) || dayOf(tx.date) == null) incomplete.add(d.id)
    else rows.push({ id: d.id, ...localValues(tx, refs) })
  }
  return { rows, incomplete }
}

/**
 * The statement's closing balance against what the account would have once the checked drafts are
 * saved. `closingBalance` follows account.amount (a card's debt is negative), and so does `delta`;
 * `end` and `after` are as the user reads them (a card's as its debt). null without a statement,
 * its account, or a closing balance. `balance` is the account's amount on this phone now;
 * `pending` the drafts still to be saved.
 */
export function statementCheck(statement, account, balance, pending) {
  if (!statement || !account || statement.closingBalance == null) return null
  const closing = Number(statement.closingBalance)
  if (!Number.isFinite(closing)) return null
  const isCC = !!account.isCC
  const projected = Math.round(((Number(balance) || 0) + netTotal(pending)) * 100) / 100
  const delta = Math.round((closing - projected) * 100) / 100
  return { end: isCC ? -closing : closing, after: isCC ? -projected : projected, isCC, delta }
}

/** The #30 adjustment's target for a statement: a card's real debt, or the real balance */
export const statementTarget = (statement, isCC) =>
  isCC ? { isCreditCard: true, realDebt: -Number(statement.closingBalance) } : { realBalance: Number(statement.closingBalance) }
