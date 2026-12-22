import { bankOf } from './banks'
import { normalizeText } from './normalizeText'

// Wallet card names ("BBVA Azul", "Nu", "Tarjeta Banorte") against Expensia accounts. The same
// rules as PaymentStore.matchAccount in targets/payment-activity/_shared (the Shortcuts action uses
// them to show the account on the Live Activity); the app's import is the one that counts. Both
// must pass scripts/apple-pay/card-match-cases.json: npm run check:apple-pay.

/** Lower case, no accents, words separated by single spaces. */
export const cardWords = (text) => normalizeText(text).replace(/[^a-z0-9]+/g, ' ').trim()

const padded = (s) => ` ${s} `

/** The names an account answers to besides its own: its bank's name and aliases, as cardWords. */
export function accountKeys(account) {
  const bank = bankOf(account?.icon)
  if (!bank) return []
  return [...new Set([bank.name, ...(bank.aliases ?? [])].map(cardWords).filter((k) => k.length >= 2))]
}

/**
 * The account a card name means, or null. The account named exactly like the card; else the one
 * whose name appears in the card's as whole words (or the other way round); else the one whose
 * bank the card names. Only when exactly one account fits.
 */
export function matchAccount(cardName, accounts) {
  const c = cardWords(cardName)
  if (c.length < 2 || !accounts?.length) return null
  const exact = accounts.filter((a) => cardWords(a.name) === c)
  if (exact.length === 1) return exact[0]
  const byName = accounts.filter((a) => {
    const n = cardWords(a.name)
    return n.length >= 2 && (padded(c).includes(padded(n)) || padded(n).includes(padded(c)))
  })
  if (byName.length === 1) return byName[0]
  if (byName.length > 1) return null
  const byBank = accounts.filter((a) => accountKeys(a).some((k) => padded(c).includes(padded(k))))
  return byBank.length === 1 ? byBank[0] : null
}
