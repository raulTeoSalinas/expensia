import BANKS from '@constants/banks.json'
import FEATURED from '@constants/banksFeatured.json'
import { BANK_LOGOS } from '@constants/bankLogos'

/**
 * Bank logos for accounts. An account that shows its bank's logo stores `bank:<id>` in its `icon`
 * field (the API takes any string there), where <id> is an entry of constants/banks.json.
 */
export const BANK_ICON_PREFIX = 'bank:'

const byId = new Map(BANKS.map((b) => [b.id, b]))

export const bankIcon = (id) => `${BANK_ICON_PREFIX}${id}`

/** The catalog entry an account icon points to, or null for an ordinary icon or an unknown id. */
export function bankOf(icon) {
  if (typeof icon !== 'string' || !icon.startsWith(BANK_ICON_PREFIX)) return null
  return byId.get(icon.slice(BANK_ICON_PREFIX.length)) ?? null
}

export const isBankIcon = (icon) => bankOf(icon) !== null

export const bankLogo = (bank) => (bank ? BANK_LOGOS[bank.id] ?? null : null)

/** Up to two letters for the fallback tile: "Bank of America" → "BA", "Nu" → "NU", "U.S. Bank" → "US". */
export function bankInitials(bank) {
  const words = String(bank?.name ?? '')
    .replace(/[^A-Za-z0-9ÁÉÍÓÚÑÜáéíóúñü\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const skip = new Set(['of', 'the', 'de', 'del', 'la', 'el', 'y', 'and', '&'])
  const main = words.filter((w) => !skip.has(w.toLowerCase()))
  const list = main.length ? main : words
  if (list.length >= 2) return (list[0][0] + list[1][0]).toUpperCase()
  return (list[0] ?? '?').slice(0, 2).toUpperCase()
}

// Accents and case don't matter when searching: "banorte" finds Banorte, "nomina" finds Nómina.
const ACCENTS = { á: 'a', à: 'a', ä: 'a', â: 'a', ã: 'a', é: 'e', è: 'e', ë: 'e', ê: 'e', í: 'i', ì: 'i', ï: 'i', î: 'i', ó: 'o', ò: 'o', ö: 'o', ô: 'o', õ: 'o', ú: 'u', ù: 'u', ü: 'u', û: 'u', ñ: 'n', ç: 'c' }
export const foldText = (s) => String(s ?? '').toLowerCase().replace(/[áàäâãéèëêíìïîóòöôõúùüûñç]/g, (ch) => ACCENTS[ch]).trim()

const searchKeys = new Map(BANKS.map((b) => [b.id, [b.name, ...(b.aliases ?? [])].map(foldText)]))

const byName = [...BANKS].sort((a, b) => foldText(a.name).localeCompare(foldText(b.name)))

/**
 * The whole catalog for the picker, split in two: the most used banks for the app's language
 * (constants/banksFeatured.json, in that order) and then every other one A–Z. No bank is ever left
 * out for its language or country; the language only decides which ones come first. With a query,
 * both lists keep only the banks whose name or an alias contains it.
 */
export function bankSections(language, query = '') {
  const featuredIds = FEATURED[language === 'en' ? 'en' : 'es'] ?? []
  const featured = featuredIds.map((id) => byId.get(id)).filter(Boolean)
  const featuredSet = new Set(featured.map((b) => b.id))
  const rest = byName.filter((b) => !featuredSet.has(b.id))
  const q = foldText(query)
  if (!q) return { featured, rest }
  const hit = (b) => searchKeys.get(b.id).some((k) => k.includes(q))
  // A name or alias that starts with the query ranks first, then one with a word that does, then
  // the rest: "banorte" → Banorte, Afore XXI Banorte, then Bineo (whose aliases mention it)
  const score = (b) => {
    const keys = searchKeys.get(b.id)
    if (keys.some((k) => k.startsWith(q))) return 0
    return keys.some((k) => k.includes(` ${q}`)) ? 1 : 2
  }
  const rank = (list) => list.filter(hit).sort((x, y) => score(x) - score(y))
  return { featured: rank(featured), rest: rank(rest) }
}

export const BANK_COUNT = BANKS.length
