// When the chat asks which account a file is from (a statement, a screenshot, a ticket) and the
// user types the answer instead of tapping a button, this says which of the offered accounts the
// text names, or null. Only an answer that is just the account counts ("Nu", "es de BBVA", "la de
// Nu Débito"): a question that mentions an account ("¿cuánto debo en Nu?") is something else, and
// so is a name that fits two accounts ("Nu" with Nu Débito and Nu Crédito).

// Words an answer may carry around the account's name
const FILLER = new Set([
  'es', 'de', 'del', 'la', 'el', 'lo', 'los', 'las', 'mi', 'mis', 'cuenta', 'tarjeta', 'con', 'en', 'a', 'y', 'pues', 'si',
  'its', 'it', 's', 'is', 'from', 'my', 'the', 'account', 'card', 'with', 'on', 'in', 'yes', 'paid', 'pague', 'pagado',
])

// Lowercase, no accents, words split on anything that isn't a letter or digit
const words = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

export function accountFromAnswer(text, choices) {
  const said = words(text)
  if (!said.length || !Array.isArray(choices) || !choices.length) return null
  const named = choices.map((c) => ({ choice: c, name: words(c.name) })).filter((c) => c.name.length)

  // The whole answer is one account's name
  const whole = said.join(' ')
  const exact = named.filter((c) => c.name.join(' ') === whole)
  if (exact.length === 1) return exact[0].choice
  if (exact.length > 1) return null

  // Otherwise every word that isn't filler belongs to the name of one account, and only one
  const meant = said.filter((w) => !FILLER.has(w))
  if (!meant.length) return null
  const fits = named.filter((c) => meant.every((w) => c.name.includes(w)))
  return fits.length === 1 ? fits[0].choice : null
}
