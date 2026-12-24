#!/usr/bin/env node
// Checks "Ya registrado" in the IA screen's bank mode (a screenshot or a PDF statement from
// /bank-parse), with the helpers the review sheet uses (services/chatBatch.js: importItems,
// localDuplicates, isChecked, keepPicks) on the app's own schema with node:sqlite
// (scripts/sync/db.mjs). A row looks recorded when the batch's account has one with the same
// type and amount to the cent, two days or less apart, and each recorded row answers for one.
// Run: npm run check:import-duplicates
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const shim = pathToFileURL(path.join(root, 'scripts/sync/db.mjs')).href

// chatBatch.js as it is, with its two imports pointed at stand-ins
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-import-src-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const aiContext = path.join(dir, 'aiContext.mjs')
writeFileSync(aiContext, 'export const matchesId = (row, id) => id != null && String(row?.backendId ?? row?.id) === String(id)\n')
const src = readFileSync(path.join(root, 'services/chatBatch.js'), 'utf8')
  .replace("from './db'", `from '${shim}'`)
  .replace("from './aiContext'", `from '${pathToFileURL(aiContext).href}'`)
const file = path.join(dir, 'chatBatch.mjs')
writeFileSync(file, src)
const { importItems, localDuplicates, isChecked, keepPicks } = await import(pathToFileURL(file).href)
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
async function account(name) {
  const row = id()
  await runSQL('INSERT INTO accounts (id, name, icon, isCC, amount, syncStatus) VALUES (?, ?, ?, ?, ?, ?)', [row, name, 'bank', 0, 0, 'synced'])
  return row
}
async function tx(accountId, type, amount, date) {
  await runSQL('INSERT INTO transactions (id, type, amount, date, description, accountId, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    id(), type, amount, date, 'Ya guardado', accountId, 'synced',
  ])
}
// Rows as the review sheet keeps them for the IA import
const row = (i, type, amount, date) => ({ localKey: `row-${i}`, type, amountText: String(amount), date, picked: null })
const keyOf = (r) => r.localKey
const chosen = (rows, dupes) => rows.filter((r) => isChecked(r, dupes, r.localKey)).map((r) => r.localKey)

console.log('IA import duplicates')

await scenario('A row already recorded starts unchecked; the rest are checked', async () => {
  const bank = await account('Banco')
  await tx(bank, 'e', 45.5, '2026-12-19') // a day before the statement's row
  const rows = [row(0, 'e', 45.5, '2026-12-20'), row(1, 'e', 99.9, '2026-12-21'), row(2, 'i', 300, '2026-12-22')]
  const dupes = await localDuplicates(importItems(rows, bank))
  ok(dupes.has('row-0') && dupes.size === 1, `only row-0 looks recorded, got ${[...dupes]}`)
  ok(chosen(rows, dupes).join() === 'row-1,row-2', `checked: ${chosen(rows, dupes)}`)
  // The user can still check it
  const picked = rows.map((r) => (r.localKey === 'row-0' ? { ...r, picked: true } : r))
  ok(chosen(picked, dupes).length === 3, 'checked by hand, it is saved too')
})

await scenario('Not a duplicate: other type, other cents, three days apart', async () => {
  const bank = await account('Banco')
  await tx(bank, 'i', 45.5, '2026-12-20')
  await tx(bank, 'e', 45.51, '2026-12-20')
  await tx(bank, 'e', 45.5, '2026-12-17')
  const dupes = await localDuplicates(importItems([row(0, 'e', 45.5, '2026-12-20')], bank))
  ok(dupes.size === 0, `nothing matches, got ${[...dupes]}`)
})

await scenario('Two equal rows against one recorded: only one is marked', async () => {
  const bank = await account('Banco')
  await tx(bank, 'e', 120, '2026-12-05')
  const rows = [row(0, 'e', 120, '2026-12-05'), row(1, 'e', 120, '2026-12-05')]
  const dupes = await localDuplicates(importItems(rows, bank))
  ok(dupes.size === 1, `one of the two, got ${[...dupes]}`)
  ok(chosen(rows, dupes).length === 1, 'the other one stays checked')
})

await scenario('Moving the batch rechecks against the new account', async () => {
  const bank = await account('Banco')
  const cash = await account('Efectivo')
  await tx(bank, 'e', 45.5, '2026-12-20')
  await tx(cash, 'e', 99.9, '2026-12-21')
  let rows = [row(0, 'e', 45.5, '2026-12-20'), row(1, 'e', 99.9, '2026-12-21'), row(2, 'e', 10, '2026-12-22')]
  const onBank = await localDuplicates(importItems(rows, bank))
  ok([...onBank].join() === 'row-0', `on Banco: row-0, got ${[...onBank]}`)
  // The user unchecks row-2 by hand, then moves the batch to Efectivo
  rows = rows.map((r) => (r.localKey === 'row-2' ? { ...r, picked: false } : r))
  const onCash = await localDuplicates(importItems(rows, cash))
  ok([...onCash].join() === 'row-1', `on Efectivo: row-1, got ${[...onCash]}`)
  rows = keepPicks(rows, onBank, onCash, keyOf)
  ok(rows.find((r) => r.localKey === 'row-2').picked === false, 'the hand-set uncheck stays (its duplicate state did not change)')
  ok(chosen(rows, onCash).join() === 'row-0', `on Efectivo only row-0 is checked, got ${chosen(rows, onCash)}`)
  // A hand-set check on a row whose state changes goes back to the rule
  rows = rows.map((r) => (r.localKey === 'row-1' ? { ...r, picked: true } : r))
  const back = await localDuplicates(importItems(rows, bank))
  rows = keepPicks(rows, onCash, back, keyOf)
  ok(rows.find((r) => r.localKey === 'row-1').picked === null, 'row-1 stopped being a duplicate: its hand-set check is reset')
  ok(chosen(rows, back).join() === 'row-1', `back on Banco: row-1 checked, row-0 recorded, row-2 still off; got ${chosen(rows, back)}`)
})

await scenario('No account yet: nothing is marked', async () => {
  const dupes = await localDuplicates(importItems([row(0, 'e', 45.5, '2026-12-20')], null))
  ok(dupes.size === 0, 'empty')
})

console.log(failures ? `\n${failures} failed of ${cases} cases` : `\n${cases} cases, all passed`)
process.exit(failures ? 1 : 0)
