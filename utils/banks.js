import BANKS from '@constants/banks.json'
import FEATURED from '@constants/banksFeatured.json'
import { normalizeText } from '@utils/normalizeText'

/**
 * Bank logos for accounts. An account that shows its bank's logo stores `bank:<id>` in its `icon`
 * field (the API takes any string there), where <id> is an entry of constants/banks.json.
 *
 * The catalog keeps only what the app reads (id, name, countries, kind, brandColor, aliases).
 * theme/colors imports this module for brand colors, so nothing here is built at startup: the
 * lookup is made the first time a bank icon is actually read, and the search index the first
 * time the picker lists banks. The logo images live in constants/bankLogos, loaded only by the tiles.
 */
export const BANK_ICON_PREFIX = 'bank:'

let byIdCache = null
const byId = () => (byIdCache ??= new Map(BANKS.map((b) => [b.id, b])))

export const bankIcon = (id) => `${BANK_ICON_PREFIX}${id}`

/** The id in a `bank:<id>` icon, known to this build or not; null for an ordinary icon. */
export function bankIdOf(icon) {
  return typeof icon === 'string' && icon.startsWith(BANK_ICON_PREFIX) ? icon.slice(BANK_ICON_PREFIX.length) : null
}

/** The catalog entry an account icon points to, or null for an ordinary icon or an unknown id. */
export function bankOf(icon) {
  const id = bankIdOf(icon)
  return id === null ? null : byId().get(id) ?? null
}

/** The icon an account falls back to without a bank logo or a picked icon. */
export const accountFallbackIcon = (isCC) => (isCC ? 'credit-card-outline' : 'bank')

/**
 * The account name after picking `picked` in an account sheet whose icon was `previousIcon`:
 * - an empty name takes the bank's name;
 * - a name that is still exactly the one the app put there for the previous bank follows the new one;
 * - anything the user wrote or edited stays as it is.
 * So BBVA then Nu gives "Nu", but "BBVA Nómina" then Nu keeps "BBVA Nómina".
 */
export function nameForPickedBank(name, previousIcon, picked) {
  if (!String(name ?? '').trim()) return picked.name
  const previous = bankOf(previousIcon)
  return previous && name === previous.name ? picked.name : name
}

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
let searchCache = null
const search = () =>
  (searchCache ??= {
    keys: new Map(BANKS.map((b) => [b.id, [b.name, ...(b.aliases ?? [])].map(normalizeText)])),
    byName: [...BANKS].sort((a, b) => normalizeText(a.name).localeCompare(normalizeText(b.name))),
  })

/**
 * The whole catalog for the picker, split in two: the most used banks for the app's language
 * (constants/banksFeatured.json, in that order) and then every other one A–Z. No bank is ever left
 * out for its language or country; the language only decides which ones come first. With a query,
 * both lists keep only the banks whose name or an alias contains it.
 */
export function bankSections(language, query = '') {
  const { keys, byName } = search()
  const featuredIds = FEATURED[language === 'en' ? 'en' : 'es'] ?? []
  const featured = featuredIds.map((id) => byId().get(id)).filter(Boolean)
  const featuredSet = new Set(featured.map((b) => b.id))
  const rest = byName.filter((b) => !featuredSet.has(b.id))
  const q = normalizeText(query)
  if (!q) return { featured, rest }
  const hit = (b) => keys.get(b.id).some((k) => k.includes(q))
  // A name or alias that starts with the query ranks first, then one with a word that does, then
  // the rest: "banorte" → Banorte, Afore XXI Banorte, then Bineo (whose aliases mention it)
  const score = (b) => {
    const k = keys.get(b.id)
    if (k.some((x) => x.startsWith(q))) return 0
    return k.some((x) => x.includes(` ${q}`)) ? 1 : 2
  }
  const rank = (list) => list.filter(hit).sort((x, y) => score(x) - score(y))
  return { featured: rank(featured), rest: rank(rest) }
}
