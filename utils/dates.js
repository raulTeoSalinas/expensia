import getCurrentDate from './getCurrentDay'

/** Today's date (or `date`'s) as YYYY-MM-DD in the device's timezone, for the API's clientDate */
export function formatLocalDate(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseIso(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function shiftIso(iso, days) {
  const d = parseIso(iso)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Hoy" / "Ayer" / "lunes, 14 de diciembre" (adds the year when it isn't the current one). */
export function formatDayHeader(iso, lang = 'es') {
  if (!iso) return ''
  const today = getCurrentDate()
  if (iso === today) return lang === 'en' ? 'Today' : 'Hoy'
  if (iso === shiftIso(today, -1)) return lang === 'en' ? 'Yesterday' : 'Ayer'
  const sameYear = iso.slice(0, 4) === today.slice(0, 4)
  try {
    const s = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      ...(sameYear ? {} : { year: 'numeric' }),
    }).format(parseIso(iso))
    return s.charAt(0).toUpperCase() + s.slice(1)
  } catch {
    return iso
  }
}

/** Groups rows (already sorted by date desc) into SectionList sections keyed by day. */
export function groupByDay(rows) {
  const sections = []
  let current = null
  for (const row of rows) {
    if (!current || current.date !== row.date) {
      current = { date: row.date, data: [] }
      sections.push(current)
    }
    current.data.push(row)
  }
  return sections
}
