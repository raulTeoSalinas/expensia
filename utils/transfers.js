import { TRANSFER_CATEGORY_IDS } from './category'
import { normalizeText } from './normalizeText'

export const isTransferCategory = (id) => TRANSFER_CATEGORY_IDS.includes(id)

/**
 * The other half of a transfer row, or null. Rows that share its transferId; for a row from before
 * transferId (null), the one row that mirrors it: same date and amount, the opposite transfer
 * category, another account, and no transferId of its own. With none or several, null: the caller
 * deletes only this half and says so.
 * `query(sql, params)` returns rows: querySQL, or a transaction's own `tx.query`.
 */
export async function findTransferPartner(query, row) {
  if (!row || !isTransferCategory(row.globalCategoryId)) return null
  if (row.transferId) {
    const rows = await query('SELECT * FROM transactions WHERE transferId = ? AND id != ?', [row.transferId, row.id])
    return rows.length === 1 ? rows[0] : null
  }
  const other = row.globalCategoryId === 'transfer_out' ? 'transfer_in' : 'transfer_out'
  const rows = await query(
    `SELECT * FROM transactions
     WHERE transferId IS NULL AND globalCategoryId = ? AND date = ? AND ABS(amount - ?) < 0.005
       AND accountId != ? AND id != ?`,
    [other, row.date, Number(row.amount), row.accountId, row.id]
  )
  return rows.length === 1 ? rows[0] : null
}

// Words that give an expense away as a card payment (compared without case or accents)
const PAYMENT_WORDS = ['pago', 'tarjeta', 'tdc']

/**
 * Whether an expense looks like the payment of a credit card: the "Deudas" category, or a
 * description with "pago", "tarjeta", "tdc" or the name of one of the user's cards. Returns
 * { card } (the card it names, or null) when it does, null when it doesn't. Only with cards.
 */
export function cardPaymentHint({ type, globalCategoryId, description, accounts }) {
  if (type !== 'e') return null
  const cards = (accounts ?? []).filter((a) => a.isCC)
  if (!cards.length) return null
  const text = normalizeText(description ?? '')
  const words = text.split(/[^a-z0-9]+/).filter(Boolean)
  // Its whole name ("BBVA Oro") gives the hint; a word of it ("BBVA") only says which card, when
  // it names just one
  const named = text ? cards.find((c) => {
    const name = normalizeText(c.name ?? '')
    return name.length >= 3 && text.includes(name)
  }) ?? null : null
  const byNameWord = cards.filter((c) =>
    normalizeText(c.name ?? '').split(/[^a-z0-9]+/).some((w) => w.length >= 3 && words.includes(w)))
  const card = named ?? (byNameWord.length === 1 ? byNameWord[0] : null)
  const byWord = PAYMENT_WORDS.some((w) => words.includes(w) || words.includes(`${w}s`))
  if (globalCategoryId === 'debt' || globalCategoryId === 'transfer_out' || byWord || named) return { card }
  return null
}
