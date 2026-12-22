/**
 * Text as searches compare it: no accents, lower case, trimmed. "Nómina" → "nomina",
 * "BANORTE " → "banorte". Used by the transaction search and the bank picker.
 */
export function normalizeText(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}
