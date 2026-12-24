#!/usr/bin/env node
// Checks the timing of the Pro modals that come up by themselves (utils/proNudgeRules): who counts
// as active, the weekly invitation's rhythm, the quick-close pause, the 10th-expense card's day,
// the shared weekly cap and its priority, the copy rotation and the lost-Pro reminder.
// Run: npm run check:pro-nudges
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const r = await import(pathToFileURL(path.join(root, 'utils/proNudgeRules.js')).href)
const D = r.DAY, t0 = new Date('2027-01-10T10:00:00').getTime()
let failures = 0
const ok = (c, m) => {
  if (!c) {
    failures++
    console.log(`  FAIL ${m}`)
  }
}
// activity
let a = null
a = r.withOpen(a, t0); a = r.withOpen(a, t0 + 1000)
ok(!r.isActive(a, t0), '1 day not active')
a = r.withOpen(a, t0 + 2 * D); a = r.withOpen(a, t0 + 4 * D)
ok(r.isActive(a, t0 + 4 * D), '3 days in 7 active')
ok(!r.isActive(a, t0 + 9 * D), 'old opens expire')
let b = r.withSaves(null, 4, t0); ok(!r.isActive(b, t0), '4 saves not active')
b = r.withSaves(b, 1, t0 + D); ok(r.isActive(b, t0 + D), '5 saves active')
ok(!r.isActive(b, t0 + 8 * D), 'saves expire after 7 days')
// rhythm: 7 days after the 1st showing, 14 after the 2nd, then every 30
let s = null
ok(r.inviteDue(s, t0), 'first due')
s = r.inviteShown(s, t0)
ok(!r.inviteDue(s, t0 + 6 * D), 'after 1st: not at 6d'); ok(r.inviteDue(s, t0 + 7 * D), 'after 1st: 7d')
s = r.inviteShown(s, t0 + 7 * D)
ok(!r.inviteDue(s, t0 + 20 * D), 'after 2nd: not at 13d'); ok(r.inviteDue(s, t0 + 21 * D), 'after 2nd: 14d')
s = r.inviteShown(s, t0 + 21 * D)
ok(!r.inviteDue(s, t0 + 50 * D), 'after 3rd: not at 29d'); ok(r.inviteDue(s, t0 + 51 * D), 'after 3rd: 30d')
s = r.inviteShown(s, t0 + 51 * D)
ok(!r.inviteDue(s, t0 + 80 * D) && r.inviteDue(s, t0 + 81 * D), 'after 4th: 30d')
ok(r.GRACE === 3 * D, 'grace 3 days')
// the 10th-expense card's day
ok(r.tenthCardBlocks({ state: 'due', dueAt: t0 - 5 * D }, t0), 'card on Home blocks')
ok(r.tenthCardBlocks({ state: 'done', doneAt: t0 - 3600e3 }, t0), 'closed today blocks')
ok(!r.tenthCardBlocks({ state: 'done', doneAt: t0 - D }, t0), 'closed yesterday does not')
ok(!r.tenthCardBlocks({ state: 'counting', count: 4 }, t0) && !r.tenthCardBlocks(null, t0), 'no card no block')
// quick closes
let q = { first: t0, last: t0 }
q = r.inviteClosed(q, 500, false, t0); q = r.inviteClosed(q, 2900, false, t0)
ok(q.quickCloses === 2, '2.9 s counts as quick')
q = r.inviteClosed(q, 3000, false, t0); ok(q.quickCloses === 0 && !q.pausedUntil, '3 s resets streak')
q = r.inviteClosed(q, 500, false, t0); q = r.inviteClosed(q, 500, false, t0); q = r.inviteClosed(q, 500, false, t0)
ok(q.pausedUntil === t0 + 60 * D, '3 quick closes pause 60d')
ok(!r.inviteDue({ ...q, last: t0 - 30 * D }, t0 + 59 * D), 'paused'); ok(r.inviteDue({ ...q, last: t0 - 30 * D }, t0 + 60 * D), 'pause ends')
ok(r.inviteClosed({}, 100, true, t0).quickCloses === 0, 'to paywall is never quick')
// cap and priority
ok(r.capOpen(null, t0) && !r.capOpen(t0, t0 + 6 * D) && r.capOpen(t0, t0 + 7 * D), 'weekly cap')
ok(r.pickNudge({ capOpen: true, billing: true, lapsed: true, saveAccount: true, invite: true }) === 'billing', 'billing first')
ok(r.pickNudge({ capOpen: true, lapsed: true, saveAccount: true, invite: true }) === 'lapsed', 'lapsed next')
ok(r.pickNudge({ capOpen: true, saveAccount: true, invite: true }) === 'saveAccount', 'save next')
ok(r.pickNudge({ capOpen: true, invite: true }) === 'invite', 'invite last')
ok(r.pickNudge({ capOpen: false, billing: true }) === null, 'cap blocks all')
// variants
const v = [0, 1, 2, 3].map((c) => r.inviteVariant(c, { monthExpenses: 4, localExpenses: 9, backedUp: false }))
ok(v.join() === 'month,local,photo,month', 'rotation ' + v.join())
ok(r.inviteVariant(1, { monthExpenses: 4, localExpenses: 9, backedUp: true }) === 'photo', 'no local when backed up')
ok(r.inviteVariant(0, { monthExpenses: 0, localExpenses: 0, backedUp: false }) === 'photo', 'photo when no data')
// lapsed unchanged
const n1 = r.nextReminder(null, 'unknown', t0); ok(n1 && n1.count === 1, 'lapse first')
ok(r.nextReminder(n1, 'unknown', t0 + 2 * D) === null && !!r.nextReminder(n1, 'unknown', t0 + 3 * D), 'lapse 3d')

if (failures) {
  console.log(`${failures} failed`)
  process.exit(1)
}
console.log('Pro nudges: all checks pass')
