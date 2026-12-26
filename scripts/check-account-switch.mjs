#!/usr/bin/env node
// Checks what signing in with another account does with the previous account's data
// (services/syncService.js: switchAccountData, countNeverUploaded, dropOtherAccountData), on the
// app's own schema with node:sqlite and a fake API (scripts/sync). Rows that never went up exist
// nowhere else: they are never deleted without asking, and "keep" uploads them to the new account.
// Run: npm run check:account-switch
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const shim = (f) => pathToFileURL(path.join(root, 'scripts/sync', f)).href

// syncService.js as it is, with its four imports pointed at the stand-ins
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-sync-src-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const capture = path.join(dir, 'capture.mjs')
writeFileSync(capture, 'export function clearCapture() {}\n')
const monitoring = path.join(dir, 'monitoring.mjs')
writeFileSync(monitoring, 'export function reportSyncFailed() {}\n')
const src = readFileSync(path.join(root, 'services/syncService.js'), 'utf8')
  .replace("from './db'", `from '${shim('db.mjs')}'`)
  .replace("from './apiService'", `from '${shim('api.mjs')}'`)
  .replace("from '../modules/expensia-capture'", `from '${pathToFileURL(capture).href}'`)
  .replace("from './monitoring'", `from '${pathToFileURL(monitoring).href}'`)
const file = path.join(dir, 'syncService.mjs')
writeFileSync(file, src)
const sync = await import(pathToFileURL(file).href)
const { resetDB, runSQL, querySQL, queryOneSQL } = await import(shim('db.mjs'))
const { posted, resetAPI } = await import(shim('api.mjs'))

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
  resetAPI()
  console.log(`  ${name}`)
  try {
    await fn()
  } catch (e) {
    failures++
    console.log(`    FAIL threw: ${e.stack ?? e}`)
  }
}

// ─── Rows as the app leaves them ──────────────────────────────────────────────
let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
async function account({ name = 'Banco', amount = 0, backendId = null, syncStatus = backendId ? 'synced' : 'pending', createSent = 0, isCC = 0 } = {}) {
  const row = id()
  await runSQL('INSERT INTO accounts (id, backendId, name, icon, isCC, amount, syncStatus, createSent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [row, backendId, name, 'bank', isCC, amount, syncStatus, createSent])
  return row
}
async function category({ backendId = null, syncStatus = backendId ? 'synced' : 'pending' } = {}) {
  const row = id()
  await runSQL('INSERT INTO custom_categories (id, backendId, name, type, icon, syncStatus) VALUES (?, ?, ?, ?, ?, ?)',
    [row, backendId, 'Mascotas', 'e', 'paw', syncStatus])
  return row
}
// A transaction and its share of the balance, as addTransaction writes them
async function transaction(accountId, { type = 'e', amount = 7, backendId = null, syncStatus = backendId ? 'synced' : 'pending', createSent = 0, customCategoryId = null, transferId = null, queued = syncStatus === 'pending' } = {}) {
  const row = id()
  await runSQL(
    `INSERT INTO transactions (id, backendId, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus, createSent, transferId)
     VALUES (?, ?, ?, ?, '2026-12-20', 'Café', ?, ?, ?, ?, ?, ?)`,
    [row, backendId, type, amount, accountId, customCategoryId ? null : 'food', customCategoryId, syncStatus, createSent, transferId]
  )
  await runSQL('UPDATE accounts SET amount = amount + ? WHERE id = ?', [type === 'i' ? amount : -amount, accountId])
  if (queued) {
    await runSQL("INSERT INTO sync_queue (entity, operation, localId, payload, createdAt) VALUES ('transaction', 'CREATE', ?, '{}', ?)", [row, new Date().toISOString()])
  }
  return row
}
const rows = (table) => querySQL(`SELECT * FROM ${table} ORDER BY rowid`)
const count = async (table) => (await queryOneSQL(`SELECT COUNT(*) AS n FROM ${table}`)).n
const never = () => { throw new Error('asked when nothing was left unsynced') }

console.log('Signing in with another account')

// The bug this guards against: account A, without Pro, records an expense that never goes up;
// its session ends without a logout; account B signs up on the same iPhone.
await scenario("the earlier repro: A's unsynced account and $7 expense, B signs up, Move them", async () => {
  const acc = await account({ name: 'Efectivo' })
  const exp = await transaction(acc, { amount: 7 })
  let asked = null
  const went = await sync.switchAccountData(async (counts) => { asked = counts; return 'keep' })
  ok(went === true, 'goes on with the sign-in')
  ok(asked?.transactions === 1 && asked?.accounts === 1 && asked?.categories === 0, `asks with the counts (got ${JSON.stringify(asked)})`)
  const [a] = await rows('accounts')
  const [t] = await rows('transactions')
  ok(a?.name === 'Efectivo' && a.syncStatus === 'local' && a.backendId === null, 'the account stays, as a row made without a session')
  ok(t?.amount === 7 && t.syncStatus === 'local' && t.accountId === a?.id, 'the expense stays, on its account')
  ok(a?.amount === -7, 'the balance is as the user saw it')
  ok((await count('sync_queue')) === 0, "A's queued creates are gone (pushLocalOnly sends them)")
  // Its creates never went out, so the server never saw these ids: they keep them
  ok(a?.id === acc && t?.id === exp, 'rows the server never saw keep their ids')

  await sync.syncAll()
  const acct = posted.find((p) => p.key === 'account')
  const tx = posted.find((p) => p.key === 'transaction')
  ok(acct?.body.name === 'Efectivo' && acct.body.amount === 0, `the next sync uploads the account with its opening balance (got ${JSON.stringify(acct?.body)})`)
  ok(tx?.body.amount === 7 && tx.body.idAccount === acct?.id && tx.body.clientId === exp, 'and the expense, on that account')
  ok((await rows('transactions'))[0]?.syncStatus === 'synced', 'both end synced to the new account')
})

await scenario('Delete them: everything of the previous account leaves the device', async () => {
  const acc = await account()
  await transaction(acc)
  const synced = await account({ name: 'Nu', backendId: 'a-1' })
  await transaction(synced, { backendId: 't-1' })
  await runSQL("INSERT INTO sync_tombstones (entity, localId, createdAt) VALUES ('transaction', 'x', '2026-12-20')")
  const went = await sync.switchAccountData(async () => 'discard')
  ok(went === true, 'goes on with the sign-in')
  for (const table of ['accounts', 'transactions', 'custom_categories', 'sync_queue', 'sync_tombstones']) {
    ok((await count(table)) === 0, `${table} is empty`)
  }
})

await scenario('Cancel: nothing on the device changes and the sign-in stops', async () => {
  const acc = await account()
  await transaction(acc)
  const synced = await account({ name: 'Nu', backendId: 'a-1' })
  await transaction(synced, { backendId: 't-1' })
  const before = JSON.stringify([await rows('accounts'), await rows('transactions'), await rows('sync_queue')])
  const went = await sync.switchAccountData(async () => null)
  ok(went === false, 'the sign-in stops')
  ok(JSON.stringify([await rows('accounts'), await rows('transactions'), await rows('sync_queue')]) === before, 'every row, balance and queued change is as it was')
})

await scenario('nothing left unsynced: no question, what reached the cloud leaves the device', async () => {
  const synced = await account({ name: 'Nu', backendId: 'a-1', amount: 0 })
  await transaction(synced, { backendId: 't-1' })
  await category({ backendId: 'c-1' })
  const went = await sync.switchAccountData(never)
  ok(went === true, 'goes on with the sign-in')
  ok((await count('accounts')) + (await count('transactions')) + (await count('custom_categories')) === 0, 'the synced rows are gone')
})

await scenario('every kind of row that never went up is counted: pending, rejected, made without a session', async () => {
  const synced = await account({ name: 'Nu', backendId: 'a-1' })
  await transaction(synced, { backendId: 't-1' })
  await transaction(synced, { syncStatus: 'pending' })
  await transaction(synced, { syncStatus: 'failed', queued: false })
  await transaction(synced, { syncStatus: 'local', queued: false })
  // A synced row with an edit waiting has a backendId: it is in the cloud, it is not counted
  await transaction(synced, { backendId: 't-2', syncStatus: 'pending' })
  await category({ syncStatus: 'local' })
  const counts = await sync.countNeverUploaded()
  ok(counts.transactions === 3 && counts.accounts === 0 && counts.categories === 1, `counts ${JSON.stringify(counts)}`)
})

await scenario('Move them: what an unsynced row needs from the cloud goes with it, as a copy with a new id', async () => {
  const nu = await account({ name: 'Nu', backendId: 'a-1', amount: 100 })
  const pets = await category({ backendId: 'c-1' })
  await transaction(nu, { backendId: 't-1', amount: 30 }) // in A's cloud: it goes
  const mine = await transaction(nu, { amount: 12, customCategoryId: pets })
  await category({ backendId: 'c-2' }) // in A's cloud and not needed: it goes
  await sync.switchAccountData(async () => 'keep')
  const accs = await rows('accounts')
  const cats = await rows('custom_categories')
  const txs = await rows('transactions')
  ok(accs.length === 1 && accs[0].name === 'Nu' && accs[0].backendId === null && accs[0].syncStatus === 'local', 'its account stays, without its backendId')
  ok(accs[0]?.id !== nu, "the account gets a new id (the server knows the old one as A's clientId)")
  ok(cats.length === 1 && cats[0].backendId === null && cats[0].id !== pets, 'its category stays, with a new id; the unused one goes')
  ok(txs.length === 1 && txs[0].id === mine && txs[0].accountId === accs[0]?.id && txs[0].customCategoryId === cats[0]?.id, 'the row stays, pointing at the copies')
  ok(accs[0]?.amount === 100 - 30 - 12, 'the balance stays as the user saw it')

  await sync.syncAll()
  const acct = posted.find((p) => p.key === 'account')
  const tx = posted.find((p) => p.key === 'transaction')
  ok(acct?.body.clientId !== nu && acct?.body.amount === 70, `the account goes up under its new id, opening at 70 (got ${JSON.stringify(acct?.body)})`)
  ok(tx?.body.idCustomCategory === posted.find((p) => p.key === 'customCategory')?.id, 'the row goes up with the copied category')
})

await scenario("Move them: a transfer's other half goes too, even if it had reached the cloud", async () => {
  const a = await account({ name: 'Banco', backendId: 'a-1' })
  const b = await account({ name: 'Efectivo', backendId: 'a-2' })
  const pair = '11111111-1111-4111-8111-111111111111'
  const out = await transaction(a, { amount: 50, backendId: 't-1', transferId: pair })
  await transaction(b, { type: 'i', amount: 50, transferId: pair })
  await sync.switchAccountData(async () => 'keep')
  const txs = await rows('transactions')
  ok(txs.length === 2 && txs.every((t) => t.transferId === pair && t.backendId === null && t.syncStatus === 'local'), 'both halves stay, still a pair')
  ok(!txs.some((t) => t.id === out), 'the half the server knew gets a new id')
  ok((await count('accounts')) === 2, 'with both accounts')
})

await scenario('Move them: a row whose create went out with no answer gets a new id', async () => {
  const acc = await account({ createSent: 1 })
  const exp = await transaction(acc, { createSent: 1 })
  await sync.switchAccountData(async () => 'keep')
  const [a] = await rows('accounts')
  const [t] = await rows('transactions')
  ok(a && a.id !== acc && a.createSent === 0, 'the account: new id, its create not sent')
  ok(t && t.id !== exp && t.createSent === 0 && t.accountId === a?.id, 'the expense: new id, on the account')
})

await scenario('rows made without a session keep their ids and stay', async () => {
  const acc = await account({ syncStatus: 'local' })
  const exp = await transaction(acc, { syncStatus: 'local', queued: false })
  await sync.switchAccountData(async () => 'keep')
  ok((await rows('accounts'))[0]?.id === acc && (await rows('transactions'))[0]?.id === exp, 'same ids')
})

await scenario("Move them on a card: the debt and the unsynced charge stay", async () => {
  const card = await account({ name: 'Tarjeta', isCC: 1, backendId: 'a-9', amount: -1000 })
  await transaction(card, { amount: 250 })
  await sync.switchAccountData(async () => 'keep')
  const [c] = await rows('accounts')
  ok(c?.isCC === 1 && c.amount === -1250 && c.syncStatus === 'local', `card kept with its debt (got ${c?.amount})`)
})

console.log(failures === 0 ? `\n${cases} cases, all passed` : `\n${failures} failure(s) in ${cases} cases`)
process.exit(failures === 0 ? 0 : 1)
