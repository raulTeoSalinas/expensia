#!/usr/bin/env node
// Checks a card's cutoff and due dates (utils/cardDates.js): short months, a due date in the next
// month, a reminder days before that falls in another month (at most one per due date), the move
// of saved settings to that one choice, and what the dates sheet, the reminders and Resumen's
// calendar read from them.
// Run: npm run check:card-dates
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
// utils/cardDates.js as it is, its import of ./installments pointed at the file
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-card-dates-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const file = path.join(dir, 'cardDates.mjs')
writeFileSync(file, readFileSync(path.join(root, 'utils/cardDates.js'), 'utf8')
  .replace("from './installments'", `from '${pathToFileURL(path.join(root, 'utils/installments.js')).href}'`))
const {
  addDays, daysBetween, dueForPurchasesAfter, FIRST_DATES, firstDates, monthDates, nextCutoff, nextDueDate, normalizeCardReminder, reminderDates, statementCycle,
} = await import(pathToFileURL(file).href)

let failures = 0
let cases = 0
const eq = (actual, expected, message) => {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) {
    failures++
    console.log(`    FAIL ${message}: got ${a}, expected ${e}`)
  }
}
function scenario(name, fn) {
  cases++
  console.log(`  ${name}`)
  try {
    fn()
  } catch (e) {
    failures++
    console.log(`    FAIL threw: ${e.stack ?? e}`)
  }
}
const ON = { dueAlert: 3, cutoff: true }

scenario('short months: a day past the end is the month\'s last day', () => {
  eq(nextCutoff(31, '2027-02-10'), '2027-02-28', 'cutoff 31 in February')
  eq(nextCutoff(31, '2028-02-10'), '2028-02-29', 'cutoff 31 in a leap February')
  eq(nextCutoff(29, '2027-02-01'), '2027-02-28', 'cutoff 29 in February')
  eq(nextCutoff(31, '2027-04-30'), '2027-04-30', 'cutoff 31 in April, on the day')
  eq(nextCutoff(31, '2027-05-01'), '2027-05-31', 'the next one after April')
  eq(monthDates(10, 30, 2027, 2).map((d) => [d.kind, d.date]), [['cutoff', '2027-02-10'], ['due', '2027-02-28']], 'due 30 in February is the 28th')
  eq(monthDates(10, 30, 2027, 3).find((d) => d.kind === 'due').date, '2027-03-30', 'and the 30th in March')
  // The reminders on the last day too, not skipped in the short month
  const dates = reminderDates({ cutoffDay: 31, dueDay: null }, { cutoff: true }, '2027-01-31', { months: 3, nowTime: '10:00' })
  eq(dates.map((d) => d.date), ['2027-02-28', '2027-03-31', '2027-04-30'], 'cutoff reminders at each month\'s end (today\'s at 9:00 already gone)')
})

scenario('a due date in the next month, and the sheet\'s timeline', () => {
  eq(statementCycle(15, 5, '2026-12-10'), { start: '2026-11-16', cutoff: '2026-12-15', due: '2027-01-05', gap: 21, odd: false }, 'before the cutoff')
  eq(statementCycle(15, 5, '2026-12-15'), { start: '2026-11-16', cutoff: '2026-12-15', due: '2027-01-05', gap: 21, odd: false }, 'on the cutoff day it is still that statement')
  eq(statementCycle(15, 5, '2026-12-26'), { start: '2026-12-16', cutoff: '2027-01-15', due: '2027-02-05', gap: 21, odd: false }, 'after it, the next')
  eq(statementCycle(15, 20, '2026-12-10').due, '2026-12-20', 'a due day after the cutoff day stays in the month')
  eq(statementCycle(15, null, '2026-12-10'), { start: '2026-11-16', cutoff: '2026-12-15', due: null, gap: null, odd: false }, 'no due day')
  eq(statementCycle(31, 5, '2027-02-10'), { start: '2027-02-01', cutoff: '2027-02-28', due: '2027-03-05', gap: 5, odd: true }, 'cutoff 31 in February starts the day after January 31')
  eq(nextDueDate(15, 5, '2027-01-03'), '2027-01-05', 'the latest statement\'s due date, still ahead')
  eq(nextDueDate(15, 5, '2027-01-05'), '2027-01-05', 'on the day')
  eq(nextDueDate(15, 5, '2027-01-06'), '2027-02-05', 'past it, the next statement\'s')
  eq(nextDueDate(15, null, '2027-01-06'), null, 'no due day')
  eq(dueForPurchasesAfter('2026-12-15', 15, 5), '2027-02-05', 'bought after the Dec 15 cutoff: paid by Feb 5')
})

scenario('the warning: under 10 or over 30 days between cutoff and due date', () => {
  eq(statementCycle(15, 20, '2026-12-10').odd, true, '5 days')
  eq(statementCycle(15, 25, '2026-12-10').odd, false, '10 days')
  eq(statementCycle(1, 31, '2027-01-01').odd, false, '30 days')
  eq(statementCycle(5, 5, '2026-12-01'), { start: '2026-11-06', cutoff: '2026-12-05', due: '2027-01-05', gap: 31, odd: true }, 'the same day: a month later, 31 days')
})

scenario('a reminder days before that falls in another month', () => {
  // Cutoff 15, due 2: the Dec 15 statement is paid by Jan 2; 3 days before is Dec 30
  const dates = reminderDates({ cutoffDay: 15, dueDay: 2 }, ON, '2026-12-20')
  eq(dates[0], { kind: 'before', date: '2026-12-30', due: '2027-01-02', cutoff: '2026-12-15', daysBefore: 3 }, '3 days before Jan 2')
  eq(dates[1], { kind: 'cutoff', date: '2027-01-15', due: '2027-03-02', cutoff: '2027-01-15' }, 'then the next cutoff, its purchases paid by Mar 2: no second one for Jan 2')
  const five = reminderDates({ cutoffDay: 20, dueDay: 3 }, { dueAlert: 5 }, '2027-02-01')
  eq(five[0].date, '2027-02-26', '5 days before Mar 3, back in February')
  eq(addDays('2028-03-01', -1), '2028-02-29', 'leap day')
  eq(daysBetween('2026-12-15', '2027-01-05'), 21, 'days across the year')
})

scenario('what has gone is left out; today only before the hour', () => {
  const dates = reminderDates({ cutoffDay: 15, dueDay: 2 }, ON, '2027-01-01')
  eq(dates[0].kind + ' ' + dates[0].date, 'cutoff 2027-01-15', 'Dec 30 (3 days before Jan 2) has gone: nothing for Jan 2')
  eq(dates[1].kind + ' ' + dates[1].date, 'before 2027-01-30', 'then 3 days before Feb 2')
  const early = reminderDates({ cutoffDay: 15, dueDay: 2 }, { dueAlert: 0 }, '2027-01-02', { nowTime: '08:00' })
  eq(early[0]?.date, '2027-01-02', 'today at 9:00, before 9:00')
  const late = reminderDates({ cutoffDay: 15, dueDay: 2 }, { dueAlert: 0 }, '2027-01-02', { nowTime: '09:30' })
  eq(late[0]?.date, '2027-02-02', 'after 9:00, next month\'s')
})

scenario('only what the card has and what is on', () => {
  eq(reminderDates({ cutoffDay: 15, dueDay: null }, ON, '2026-12-20').map((d) => d.kind), ['cutoff', 'cutoff'], 'no due day: cutoff reminders only')
  eq(reminderDates({ cutoffDay: null, dueDay: 5 }, ON, '2026-12-20'), [], 'no cutoff day: none')
  eq(reminderDates({ cutoffDay: 15, dueDay: 5 }, { dueAlert: null, cutoff: false }, '2026-12-20'), [], 'all off: none')
  const two = reminderDates({ cutoffDay: 15, dueDay: 5 }, ON, '2026-12-20')
  eq(two.length, 4, 'two months: one per due date, one per cutoff')
  eq(two.map((d) => d.date), ['2027-01-02', '2027-01-15', '2027-02-02', '2027-02-15'], 'in order')
  const onDay = reminderDates({ cutoffDay: 15, dueDay: 5 }, { dueAlert: 0 }, '2026-12-20')
  eq(onDay.map((d) => d.kind + ' ' + d.date), ['onDay 2027-01-05', 'onDay 2027-02-05'], 'on the day: one per due date')
  eq(reminderDates({ cutoffDay: 15, dueDay: 5 }, { dueAlert: 2 }, '2026-12-20'), [], 'a value that is not a choice: none')
})

scenario('settings saved with the two switches move to the one choice', () => {
  eq(normalizeCardReminder({ before: true, daysBefore: 5, onDay: true, cutoff: true, hour: 8, minute: 30 }), { cutoff: true, hour: 8, minute: 30, dueAlert: 5 }, 'before on: its days (on the day is dropped)')
  eq(normalizeCardReminder({ before: true, daysBefore: 1, onDay: false }), { dueAlert: 1 }, 'before on, 1 day')
  eq(normalizeCardReminder({ before: false, daysBefore: 3, onDay: true, cutoff: false }), { cutoff: false, dueAlert: 0 }, 'only on the day: 0')
  eq(normalizeCardReminder({ before: false, daysBefore: 3, onDay: false, cutoff: true }), { cutoff: true, dueAlert: null }, 'neither: null')
  eq(normalizeCardReminder({ before: true }), { dueAlert: 3 }, 'before on without days: the old default, 3')
  eq(normalizeCardReminder({ dueAlert: 1, cutoff: true }), { dueAlert: 1, cutoff: true }, 'already moved: kept')
  eq(normalizeCardReminder({ dueAlert: 0 }), { dueAlert: 0 }, 'on the day is 0, not none')
  eq(normalizeCardReminder(undefined), {}, 'nothing saved')
})

scenario('the calendar\'s month', () => {
  eq(monthDates(25, 10, 2027, 1).map((d) => [d.kind, d.date, d.statement]), [['due', '2027-01-10', '2026-12-25'], ['cutoff', '2027-01-25', '2027-01-25']], 'due from December\'s statement, then the cutoff')
  eq(monthDates(15, 20, 2027, 1).map((d) => [d.kind, d.date]), [['cutoff', '2027-01-15'], ['due', '2027-01-20']], 'due after the cutoff in the same month')
  eq(monthDates(28, 28, 2027, 3).map((d) => [d.kind, d.date]), [['due', '2027-03-28'], ['cutoff', '2027-03-28']], 'both on one day: one due, one cutoff')
  eq(monthDates(15, null, 2027, 1).map((d) => d.kind), ['cutoff'], 'no due day')
  eq(monthDates(null, 5, 2027, 1), [], 'no cutoff day')
})

scenario('the card dates list, collapsed', () => {
  const ev = (...days) => days.map((d) => ({ date: `2027-01-${String(d).padStart(2, '0')}` }))
  const days = (list) => list.map((e) => Number(e.date.slice(8)))
  eq(days(firstDates(ev(5, 15, 18, 28, 30), '2027-01-01')), [5, 15, 18], 'another month: the first three from the 1st')
  eq(days(firstDates(ev(5, 15, 18, 28, 30), '2027-01-16')), [18, 28, 30], 'this month: the next three from today')
  eq(days(firstDates(ev(5, 15, 18, 28, 30), '2027-01-18')), [18, 28, 30], 'a date today counts as next')
  eq(days(firstDates(ev(5, 15, 18, 28, 30), '2027-01-29')), [18, 28, 30], 'fewer than three left: the latest earlier ones fill in')
  eq(days(firstDates(ev(5, 15, 18, 28), '2027-01-31')), [15, 18, 28], 'none left: the last three')
  eq(days(firstDates(ev(5, 15, 18), '2027-01-20')), [5, 15, 18], 'three or fewer: all of them')
  eq(FIRST_DATES, 3, 'three by default')
})

console.log(failures ? `\n${failures} failed in ${cases} cases` : `\nAll ${cases} cases pass`)
process.exit(failures ? 1 : 0)
