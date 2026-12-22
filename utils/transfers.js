import { TRANSFER_CATEGORY_IDS } from './category'
import { normalizeText } from './normalizeText'

export const isTransferCategory = (id) => TRANSFER_CATEGORY_IDS.includes(id)

/**
 * The other half of a transfer row: the one other row with its transferId, or null. A row without
 * transferId is never paired here (old transfers are linked on the server, and a new sign-in brings
 * them down linked), so the caller deletes only that half and says so.
 * `query(sql, params)` returns rows: querySQL, or a transaction's own `tx.query`.
 */
export async function findTransferPartner(query, row) {
  if (!row?.transferId || !isTransferCategory(row.globalCategoryId)) return null
  const rows = await query('SELECT * FROM transactions WHERE transferId = ? AND id != ?', [row.transferId, row.id])
  return rows.length === 1 ? rows[0] : null
}

// Words that alone give an expense away as a card payment: whole words, compared without case or
// accents ("tc" too, never inside another word). "pago" alone doesn't: "Pago de luz" is an expense.
const CARD_WORDS = ['tarjeta', 'tarjetas', 'tdc', 'tc']
const PAY_WORDS = ['pago', 'pagos']

/**
 * Whether an expense looks like the payment of a credit card. Only with cards. It does when the
 * category is "Deudas" (or a transfer out, as ExpensIA may suggest), or the description has
 * "tarjeta", "tdc" or "tc", the whole name of one of the cards, or "pago" with a word of a card's
 * name ("pago bbva"). Returns { card } (the card it names, or null) when it does, null when not.
 */
export function cardPaymentHint({ type, globalCategoryId, description, accounts }) {
  if (type !== 'e') return null
  const cards = (accounts ?? []).filter((a) => a.isCC)
  if (!cards.length) return null
  const text = normalizeText(description ?? '')
  const words = text.split(/[^a-z0-9]+/).filter(Boolean)
  const wordsOf = (name) => normalizeText(name ?? '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  // The whole name ("BBVA Oro") counts on its own; a word of it ("BBVA") says which card when it
  // names just one, and with "pago" gives the hint
  const named = text ? cards.find((c) => {
    const name = normalizeText(c.name ?? '')
    return name.length >= 3 && text.includes(name)
  }) ?? null : null
  const byNameWord = cards.filter((c) => wordsOf(c.name).some((w) => words.includes(w)))
  const card = named ?? (byNameWord.length === 1 ? byNameWord[0] : null)
  const has = (list) => list.some((w) => words.includes(w))
  const looksLikeIt = globalCategoryId === 'debt' || globalCategoryId === 'transfer_out'
    || has(CARD_WORDS) || !!named || (has(PAY_WORDS) && byNameWord.length > 0)
  return looksLikeIt ? { card } : null
}
