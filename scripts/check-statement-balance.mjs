#!/usr/bin/env node
// Checks how the chat's batch review compares a statement's closing balance with the account
// (services/chatBatch.js: netAfter, statementCheck, closingFor), on the app's own schema with
// node:sqlite (scripts/sync/db.mjs). The closing balance is the one at the period's end, so rows
// dated after it don't count against it, and the batch's own drafts never count as "after".
// Run: npm run check:statement-balance
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const shim = pathToFileURL(path.join(root, 'scripts/sync/db.mjs')).href

// chatBatch.js as it is, with its two imports pointed at stand-ins
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-statement-src-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const aiContext = path.join(dir, 'aiContext.mjs')
writeFileSync(aiContext, 'export const matchesId = (row, id) => id != null && String(row?.backendId ?? row?.id) === String(id)\n')
const src = readFileSync(path.join(root, 'services/chatBatch.js'), 'utf8')
  .replace("from './db'", `from '${shim}'`)
  .replace("from './aiContext'", `from '${pathToFileURL(aiContext).href}'`)
const file = path.join(dir, 'chatBatch.mjs')
writeFileSync(file, src)
const { netAfter, statementCheck, closingFor, hasPeriodEnd } = await import(pathToFileURL(file).href)
const { resetDB, runSQL } = await import(shim)

let failures = 0
let cases = 0
const ok = (cond, message) => {
  if (!cond) {
    failures++
    console.log(`    FAIL ${message}`)
  }
}
async function scenario(name, fn) {
  cases++
  resetDB()
  console.log(`  ${name}`)
  try {
    await fn()
  } catch (e) {
    failures++
    console.log(`    FAIL threw: ${e.stack ?? e}`)
  }
}

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
async function account({ amount = 0, isCC = 0 } = {}) {
  const row = id()
  await runSQL('INSERT INTO accounts (id, name, icon, isCC, amount, syncStatus) VALUES (?, ?, ?, ?, ?, ?)', [row, 'Prueba', 'bank', isCC, amount, 'synced'])
  return { id: row, amount, isCC: !!isCC }
}
async function tx(accountId, type, amount, date, rowId = id()) {
  await runSQL('INSERT INTO transactions (id, type, amount, date, description, accountId, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    rowId, type, amount, date, 'Prueba', accountId, 'synced',
  ])
  return rowId
}
const draft = (type, amount) => ({ transaction: { type, amount } })

console.log('Statement balance')

await scenario('November statement on December 24: December rows do not count', async () => {
  // Balance at Nov 30: 10,000. In December: salary +5,000, rent -3,000. Balance today: 12,000.
  const acc = await account({ amount: 12000 })
  await tx(acc.id, 'i', 5000, '2026-12-15')
  await tx(acc.id, 'e', 3000, '2026-12-01')
  await tx(acc.id, 'e', 200, '2026-11-30') // on the period's last day: inside the period
  const later = await netAfter(acc.id, '2026-11-30')
  ok(later === 2000, `net after the period is 2000, got ${later}`)
  const statement = { accountId: acc.id, isCreditCard: false, periodStart: '2026-11-01', periodEnd: '2026-11-30', closingBalance: 10000 }
  const check = statementCheck(statement, acc, acc.amount, later, [])
  ok(check?.delta === 0, `matches the statement, delta ${check?.delta}`)
  ok(check?.after === 10000, `balance at period end 10000, got ${check?.after}`)
  // Before the fix the comparison used today's 12,000 and offered -2,000, undoing December
  const old = statementCheck(statement, acc, acc.amount, 0, [])
  ok(old?.delta === -2000, `with no rows after, the old comparison would be off by -2000, got ${old?.delta}`)
})

await scenario('Checked drafts add to the balance at period end', async () => {
  const acc = await account({ amount: 12000 })
  await tx(acc.id, 'i', 5000, '2026-12-15')
  await tx(acc.id, 'e', 3000, '2026-12-01')
  const statement = { accountId: acc.id, isCreditCard: false, periodEnd: '2026-11-30', closingBalance: 9500 }
  const later = await netAfter(acc.id, statement.periodEnd)
  const check = statementCheck(statement, acc, acc.amount, later, [draft('e', 450), draft('e', 50)])
  ok(check?.delta === 0, `two November expenses of 500 make it match, delta ${check?.delta}`)
})

await scenario("The batch's own drafts, once saved, are not counted as after the period", async () => {
  const acc = await account({ amount: 11550 })
  await tx(acc.id, 'i', 2000, '2026-12-10')
  const saved = await tx(acc.id, 'e', 450, '2026-12-02') // a draft dated after periodEnd, already saved
  const later = await netAfter(acc.id, '2026-11-30', [saved])
  ok(later === 2000, `the saved draft is left out, got ${later}`)
  const all = await netAfter(acc.id, '2026-11-30')
  ok(all === 1550, `without ignore it would count, got ${all}`)
})

await scenario('Dates with a time and other accounts', async () => {
  const acc = await account({ amount: 0 })
  const other = await account({ amount: 0 })
  await tx(acc.id, 'e', 100, '2026-11-30T23:10:00')
  await tx(acc.id, 'e', 40, '2026-12-01T00:05:00')
  await tx(other.id, 'e', 999, '2026-12-05')
  const later = await netAfter(acc.id, '2026-11-30')
  ok(later === -40, `only this account's rows from Dec 1 on, got ${later}`)
})

await scenario('A card: debt grows with expenses after the cut', async () => {
  // Debt at the cut: 8,000 (amount -8,000). After the cut: purchase 1,200, payment +3,000.
  const card = await account({ amount: -6200, isCC: 1 })
  await tx(card.id, 'e', 1200, '2026-12-05')
  await tx(card.id, 'i', 3000, '2026-12-10')
  const statement = { accountId: card.id, isCreditCard: true, periodEnd: '2026-11-28', closingBalance: -8000 }
  const later = await netAfter(card.id, statement.periodEnd)
  const here = { ...statement, closingBalance: closingFor(statement, card) }
  const check = statementCheck(here, card, card.amount, later, [])
  ok(check?.delta === 0, `the debt at the cut matches, delta ${check?.delta}`)
  ok(check?.end === 8000 && check?.after === 8000, `read as debt: ${check?.end} / ${check?.after}`)
})

await scenario('Without periodEnd there is no comparison', async () => {
  const acc = await account({ amount: 500 })
  const statement = { accountId: acc.id, isCreditCard: false, closingBalance: 1000 }
  ok(!hasPeriodEnd(statement), 'no period end')
  ok(statementCheck(statement, acc, acc.amount, 0, []) === null, 'no line')
  ok((await netAfter(acc.id, undefined)) === 0, 'netAfter is 0')
  ok(statementCheck({ ...statement, periodEnd: 'noviembre' }, acc, acc.amount, 0, []) === null, 'an unreadable period end is none')
})

await scenario('A card with months without interest: closingBalance null, no comparison', async () => {
  const card = await account({ amount: -5000, isCC: 1 })
  const statement = { accountId: card.id, isCreditCard: true, periodEnd: '2026-11-28', closingBalance: null }
  ok(closingFor(statement, card) === null, 'closingFor is null')
  const here = { ...statement, closingBalance: closingFor(statement, card) }
  ok(statementCheck(here, card, card.amount, 0, [draft('e', 100)]) === null, 'no line and no offer')
})

console.log(failures ? `\n${failures} failed of ${cases} cases` : `\n${cases} cases, all passed`)
process.exit(failures ? 1 : 0)
