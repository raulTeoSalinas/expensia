// A credit card's cutoff and due dates, month by month: the dates sheet's timeline, the card
// reminders (utils/cardReminders) and the in-app calendar. Built on utils/installments (cutoffOn,
// latestStatement, dueDateAfter), so a cutoff day past the month's end is its last day and a due
// date always falls after its statement's cutoff, as for the plans. Pure functions: dates are
// 'YYYY-MM-DD' strings. See scripts/check-card-dates.mjs.
import { cutoffOn, daysInMonth, dueDateAfter, isValidDay, latestStatement } from './installments'

const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`
const parts = (date) => String(date).slice(0, 10).split('-').map(Number)
const toUtc = (date) => {
  const [y, m, d] = parts(date)
  return Date.UTC(y, m - 1, d)
}
const fromUtc = (ms) => {
  const d = new Date(ms)
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** The date `days` days after (or before, negative) `date` */
export const addDays = (date, days) => fromUtc(toUtc(date) + days * 86400000)

/** Whole days from `a` to `b` */
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000)

// The month `offset` months after (y, m)
const addMonths = (y, m, offset) => {
  const index = y * 12 + (m - 1) + offset
  return [Math.floor(index / 12), (index % 12) + 1]
}

const valid = (day) => isValidDay(Number(day))

/** The first cutoff on or after `today` (today's included: the statement closes that day) */
export function nextCutoff(cutoffDay, today) {
  if (!valid(cutoffDay)) return null
  const [y, m] = parts(today)
  const here = cutoffOn(y, m, cutoffDay)
  if (here >= today) return here
  const [ny, nm] = addMonths(y, m, 1)
  return cutoffOn(ny, nm, cutoffDay)
}

/** The cutoff right after `cutoff` (a cutoff date of the same card) */
export function cutoffAfter(cutoff, cutoffDay) {
  const [y, m] = parts(cutoff)
  const [ny, nm] = addMonths(y, m, 1)
  return cutoffOn(ny, nm, cutoffDay)
}

/** The cutoff right before `cutoff` */
export function cutoffBefore(cutoff, cutoffDay) {
  const [y, m] = parts(cutoff)
  const [py, pm] = addMonths(y, m, -1)
  return cutoffOn(py, pm, cutoffDay)
}

/**
 * The next due date on or after `today`: the latest statement's, if it hasn't passed, else the
 * next statement's. null without both days.
 */
export function nextDueDate(cutoffDay, dueDay, today) {
  if (!valid(cutoffDay) || !valid(dueDay)) return null
  const latest = dueDateAfter(latestStatement(cutoffDay, today), dueDay)
  if (latest >= today) return latest
  return dueDateAfter(cutoffAfter(latestStatement(cutoffDay, today), cutoffDay), dueDay)
}

/**
 * The statement the dates sheet shows: the one that closes next. { start, cutoff, due, gap, odd }:
 * purchases from `start` to `cutoff` go on it, it's paid by `due` (null without a due day), `gap`
 * days after the cutoff; `odd` when that's under 10 or over 30 days (likely a mistyped day).
 */
export function statementCycle(cutoffDay, dueDay, today) {
  const cutoff = nextCutoff(cutoffDay, today)
  if (!cutoff) return null
  const start = addDays(cutoffBefore(cutoff, cutoffDay), 1)
  const due = valid(dueDay) ? dueDateAfter(cutoff, dueDay) : null
  const gap = due ? daysBetween(cutoff, due) : null
  return { start, cutoff, due, gap, odd: gap != null && (gap < 10 || gap > 30) }
}

/** What's bought after `cutoff` is paid by this date (the next statement's due date), or null */
export const dueForPurchasesAfter = (cutoff, cutoffDay, dueDay) =>
  valid(dueDay) ? dueDateAfter(cutoffAfter(cutoff, cutoffDay), dueDay) : null

/**
 * A card's dates in a month (m: 1–12), for the calendar: its cutoff, and the due date that falls
 * in that month (the one after the previous month's or this month's cutoff). Each is
 * { kind: 'cutoff' | 'due', date, statement }; `statement` is the cutoff a due date pays.
 */
export function monthDates(cutoffDay, dueDay, y, m) {
  if (!valid(cutoffDay)) return []
  const out = []
  const cutoff = cutoffOn(y, m, cutoffDay)
  if (valid(dueDay)) {
    const [py, pm] = addMonths(y, m, -1)
    for (const statement of [cutoffOn(py, pm, cutoffDay), cutoff]) {
      const due = dueDateAfter(statement, dueDay)
      const [dy, dm] = parts(due)
      if (dy === y && dm === m) out.push({ kind: 'due', date: due, statement })
    }
  }
  out.push({ kind: 'cutoff', date: cutoff, statement: cutoff })
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'due' ? -1 : 1))
}

/** The due date reminder's choices: on the day (0) or 1, 3 or 5 days before; null is none */
export const DUE_ALERT_CHOICES = [0, 1, 3, 5]
export const isDueAlert = (v) => v !== null && v !== undefined && DUE_ALERT_CHOICES.includes(Number(v))

/**
 * A card's saved reminder settings in today's shape: { dueAlert, cutoff, hour, minute }. Settings
 * saved before there was one choice for the due date ({ before, daysBefore, onDay }) become
 * dueAlert: before's days if it was on, else 0 if onDay was, else null.
 */
export function normalizeCardReminder(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const { before, daysBefore, onDay, ...rest } = raw
  if ('dueAlert' in raw) return { ...rest, dueAlert: isDueAlert(raw.dueAlert) ? Number(raw.dueAlert) : null }
  const days = Number(daysBefore)
  return { ...rest, dueAlert: before ? (days > 0 && isDueAlert(days) ? days : 3) : onDay ? 0 : null }
}

/**
 * Card reminders from `today` for `months` months: what fires when. settings: { dueAlert, cutoff }:
 * dueAlert is null (none) or the days before each due date (0: on the day), so at most one per due
 * date; cutoff a boolean. A date that's already gone (or today, if the time has passed: `nowTime`
 * 'HH:MM' against `time`) is left out. Each is { kind, date, due, cutoff } with `kind` 'before' |
 * 'onDay' | 'cutoff', `due` the due date it is about and `cutoff` the statement ('before' and
 * 'onDay' also carry `daysBefore`).
 */
export function reminderDates({ cutoffDay, dueDay }, settings, today, { months = 2, time = '09:00', nowTime = '00:00' } = {}) {
  if (!valid(cutoffDay) || !settings) return []
  const out = []
  const until = addDays(today, months * 31)
  const upcoming = (date) => date > today || (date === today && time > nowTime)
  // From the statement before the latest, so a reminder days before a due date that's still to come
  // (the latest statement's) is included
  let statement = cutoffBefore(latestStatement(cutoffDay, today), cutoffDay)
  while (statement <= until) {
    const due = valid(dueDay) ? dueDateAfter(statement, dueDay) : null
    // At most one per due date: dueAlert days before it (0: on the day), or none (null)
    if (due && isDueAlert(settings.dueAlert)) {
      const days = Number(settings.dueAlert)
      const date = addDays(due, -days)
      if (upcoming(date) && date <= until) out.push({ kind: days ? 'before' : 'onDay', date, due, cutoff: statement, daysBefore: days })
    }
    if (settings.cutoff && upcoming(statement)) {
      out.push({ kind: 'cutoff', date: statement, due: dueForPurchasesAfter(statement, cutoffDay, dueDay), cutoff: statement })
    }
    statement = cutoffAfter(statement, cutoffDay)
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** 0 = Sunday … 6 = Saturday */
export const weekdayOf = (date) => new Date(toUtc(date)).getUTCDay()

export { daysInMonth }

// Collapsed, Resumen's card dates list shows this many
export const FIRST_DATES = 3

/**
 * The dates the collapsed list shows: the next FIRST_DATES from `start` (today in the current
 * month, the 1st in any other). When fewer are left this month, the latest earlier ones fill in,
 * so the list never collapses to nothing. Kept in date order.
 */
export function firstDates(events, start, count = FIRST_DATES) {
  if (events.length <= count) return events
  const from = events.findIndex((e) => e.date >= start)
  const at = from === -1 ? events.length : from
  const begin = Math.max(0, Math.min(at, events.length - count))
  return events.slice(begin, begin + count)
}
