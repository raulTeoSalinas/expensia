// What a crash report may carry (services/monitoring.js): the scrubbing that runs before anything
// leaves the phone, and that nothing starts without a DSN. Run with `npm run check:monitoring`.
// services/monitoring.js as it is, with Sentry, expo-application, expo-constants and expo-updates
// replaced by stand-ins that record what they are given.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const root = path.resolve(import.meta.dirname, '..')
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-monitoring-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

const stub = (name, code) => {
  const file = path.join(dir, name)
  writeFileSync(file, code)
  return pathToFileURL(file).href
}
const sentry = stub('sentry.mjs', `
export const calls = []
export function init(options) { calls.push(['init', options]) }
export function setTag(key, value) { calls.push(['setTag', key, value]) }
export function setUser(user) { calls.push(['setUser', user]) }
export function wrap(c) { calls.push(['wrap']); return c }
export function withScope(fn) {
  const scope = { tags: {}, setTags(t) { Object.assign(this.tags, t) }, setFingerprint(f) { this.fingerprint = f } }
  fn(scope)
  calls.at(-1).push(scope)
}
export function captureException(error) { calls.push(['captureException', error.message]) }
`)
const application = stub('application.mjs', `export const nativeApplicationVersion = '1.1.0'; export const nativeBuildVersion = '42'; export const applicationId = 'com.example.app'`)
const constants = stub('constants.mjs', `export default { expoConfig: { extra: {} } }`)
const updates = stub('updates.mjs', `export const channel = 'production'; export const updateId = 'abc'; export const isEmbeddedLaunch = false`)

const src = readFileSync(path.join(root, 'services/monitoring.js'), 'utf8')
  .replace("from '@sentry/react-native'", `from '${sentry}'`)
  .replace("from 'expo-application'", `from '${application}'`)
  .replace("from 'expo-constants'", `from '${constants}'`)
  .replace("from 'expo-updates'", `from '${updates}'`)

async function load(name, { dsn, dev }) {
  globalThis.__DEV__ = dev
  if (dsn) process.env.EXPO_PUBLIC_SENTRY_DSN = dsn
  else delete process.env.EXPO_PUBLIC_SENTRY_DSN
  const file = path.join(dir, name)
  writeFileSync(file, src)
  return import(pathToFileURL(file).href)
}

let failures = 0
let count = 0
async function check(title, fn) {
  count++
  try {
    await fn()
    console.log(`  ok  ${title}`)
  } catch (e) {
    failures++
    console.log(`  FAIL ${title}\n       ${e.message}`)
  }
}

const { calls } = await import(sentry)

// ─── Off without a DSN, and in development ─────────────────────────────────
const off = await load('off.mjs', { dsn: '', dev: false })
const dev = await load('dev.mjs', { dsn: 'https://key@o0.ingest.sentry.io/0', dev: true })
await check('no DSN, or a dev build: never started, every call does nothing', () => {
  for (const m of [off, dev]) {
    assert.equal(m.monitoringEnabled, false)
    m.initMonitoring()
    m.setMonitoringUser('u1')
    m.reportSyncFailed({ entity: 'transaction', code: 'X' })
    const Root = () => null
    assert.equal(m.wrapRoot(Root), Root)
  }
  assert.equal(calls.length, 0)
})

// ─── On: options and explicit reports ──────────────────────────────────────
const on = await load('on.mjs', { dsn: 'https://key@o0.ingest.sentry.io/0', dev: false })
on.initMonitoring()
const options = calls.find((c) => c[0] === 'init')?.[1]

await check('release build with a DSN: the agreed options', () => {
  assert.ok(options)
  assert.equal(options.sendDefaultPii, false)
  assert.equal(options.tracesSampleRate, 0.1)
  assert.equal(options.release, 'com.example.app@1.1.0+42')
  assert.equal(options.dist, '42')
  assert.equal(options.attachScreenshot, false)
  assert.equal(options.attachViewHierarchy, false)
  assert.equal(options.enableNetworkBreadcrumbs, false)
  assert.equal(options.replaysSessionSampleRate, undefined)
  assert.equal(options.replaysOnErrorSampleRate, undefined)
  const kept = options.integrations([{ name: 'Breadcrumbs' }, { name: 'MobileReplay' }]).map((i) => i.name)
  assert.deepEqual(kept, ['Breadcrumbs'])
  assert.ok(calls.some((c) => c[0] === 'setTag' && c[1] === 'update_id' && c[2] === 'abc'))
})

await check('the user is its id only, and null on logout', () => {
  on.setMonitoringUser(7)
  on.setMonitoringUser(null)
  const users = calls.filter((c) => c[0] === 'setUser').map((c) => c[1])
  assert.deepEqual(users, [{ id: '7' }, null])
})

await check('explicit reports carry tags only, with a fixed message', () => {
  calls.length = 0
  on.reportSyncFailed({ entity: 'transaction', operation: 'CREATE', status: 422, code: 'invalid_amount', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'chat', status: 500, errorType: 'SERVER' })
  on.reportAiRequestFailed({ route: 'chat', errorType: 'NETWORK' }) // not reported
  on.reportMigrationFailed({ stage: 'columns', table: 'transactions', error: new Error('Error code : 13 database or disk is full') })
  on.reportIapFailed({ stage: 'verify', status: 400, code: 'INVALID' })
  const captured = calls.filter((c) => c[0] === 'captureException')
  assert.equal(captured.length, 4)
  assert.deepEqual(captured.map((c) => c[1]), [
    'Sync: rows were refused and marked failed',
    'AI request failed',
    'SQLite migration failed',
    'In-app purchase failed',
  ])
  assert.deepEqual(captured[0][2].tags, { kind: 'sync_failed', entity: 'transaction', operation: 'CREATE', status: '422', code: 'invalid_amount', errorType: 'CLIENT' })
  assert.deepEqual(captured[0][2].fingerprint, ['sync_failed', 'transaction', 'invalid_amount'])
  assert.equal(captured[2][2].tags.sqliteCode, '13')
})

// ─── Scrubbing ─────────────────────────────────────────────────────────────
await check('console breadcrumbs are dropped', () => {
  assert.equal(on.scrubBreadcrumb({ category: 'console', message: 'saved OXXO -$85.50' }), null)
})

await check('a tap keeps component names, never labels or text', () => {
  const crumb = on.scrubBreadcrumb({
    category: 'touch',
    message: 'Touch event within element: bus, UBER TRIP, Transporte · Amex vieja, -$120.00',
    data: { path: [{ name: 'Pressable', label: 'bus, UBER TRIP, -$120.00' }, { name: 'TransactionRow', file: 'Row.js' }] },
  })
  assert.equal(crumb.message, 'Touch event within element: Pressable')
  assert.deepEqual(crumb.data.path.map((p) => p.label), [undefined, undefined])
  assert.ok(!JSON.stringify(crumb).includes('UBER'))
})

await check('requests keep method, status and the URL without its query or body', () => {
  const crumb = on.scrubBreadcrumb({
    category: 'fetch',
    data: { method: 'POST', status_code: 422, url: 'https://api.expensia.org/api/transactions?q=renta&since=2026', request_body_size: 10, body: '{"amount":5}' },
  })
  assert.deepEqual(crumb.data, { method: 'POST', status_code: 422, url: 'https://api.expensia.org/api/transactions' })
})

await check('expected AI refusals are not reported: a file too big, locked or too long, and 429', () => {
  calls.length = 0
  on.reportAiRequestFailed({ route: 'chat', status: 413, code: 'attachment_too_large', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'chat', status: 422, code: 'pdf_password', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'chat', status: 422, code: 'pdf_too_many_pages', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'chat', status: 429, errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'bank-parse', status: 413, errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'bank-parse', status: 422, code: 'pdf_locked', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'bank-parse', status: 422, code: 'pdf_too_long', errorType: 'CLIENT' })
  assert.equal(calls.filter((c) => c[0] === 'captureException').length, 0)
  // An unreadable statement or a server error still is
  on.reportAiRequestFailed({ route: 'bank-parse', status: 422, code: 'pdf_unreadable', errorType: 'CLIENT' })
  on.reportAiRequestFailed({ route: 'chat', status: 500, errorType: 'SERVER' })
  assert.equal(calls.filter((c) => c[0] === 'captureException').length, 2)
})

await check('a refused purchase is reported once, whichever answer comes first; the next attempt again', () => {
  calls.length = 0
  const purchases = on.purchaseFailureReporter()
  purchases.begin()
  purchases.fail('purchase', 'E_UNKNOWN') // the error event
  purchases.fail('buy', 'E_UNKNOWN') // buy() throwing, same attempt
  purchases.begin()
  purchases.fail('buy', 'E_NETWORK')
  purchases.fail('purchase', 'E_NETWORK')
  const captured = calls.filter((c) => c[0] === 'captureException')
  assert.equal(captured.length, 2)
  assert.deepEqual(captured.map((c) => [c[2].tags.stage, c[2].tags.code]), [['purchase', 'E_UNKNOWN'], ['buy', 'E_NETWORK']])
})

await check('an error nobody caught keeps its type and stack, never a message with figures, a path or a name', () => {
  const event = on.scrubEvent({
    exception: { values: [
      // A server's reason passed on as the message: replaced whole
      { type: 'Error', value: 'No se pudo guardar 1500 en OXXO Insurgentes (85.5)', stacktrace: { frames: [{ function: 'save', filename: 'app:///index.bundle', lineno: 10, vars: { amount: 1500 } }] } },
      { type: 'Error', value: 'Cannot open file:///var/mobile/Containers/Data/Application/AB12/Documents/Estado de cuenta Ana López.pdf' },
      // The engine's own: kept, with digits, paths and quoted text taken out
      { type: 'TypeError', value: "Cannot read property 'amount' of undefined" },
      { type: 'TypeError', value: "undefined is not an object (evaluating 'row.account.name')" },
      { type: 'SyntaxError', value: 'JSON Parse error: Unexpected identifier "OXXO 1500"' },
      { type: 'Error', value: 'Text strings must be rendered within a <Text> component. at file:///var/mobile/Containers/Estado de cuenta Ana.pdf' },
      { type: 'Error <script>', value: 'Sync: rows were refused and marked failed' },
    ] },
  })
  const [server, file, prop, evaluating, json, text, fixed] = event.exception.values
  assert.equal(server.type, 'Error')
  assert.equal(server.value, on.REMOVED_MESSAGE)
  assert.equal(server.stacktrace.frames[0].function, 'save')
  assert.equal(server.stacktrace.frames[0].lineno, 10)
  assert.equal(server.stacktrace.frames[0].vars, undefined)
  assert.equal(file.value, on.REMOVED_MESSAGE)
  assert.equal(prop.type, 'TypeError')
  assert.equal(prop.value, "Cannot read property 'amount' of undefined")
  assert.equal(evaluating.value, "undefined is not an object (evaluating 'row.account.name')")
  assert.equal(json.value, 'JSON Parse error: Unexpected identifier "…"')
  assert.equal(text.value, 'Text strings must be rendered within a <Text> component. at [file]')
  assert.equal(fixed.type, 'Error') // a type that isn't a name
  assert.equal(fixed.value, 'Sync: rows were refused and marked failed')
  const all = JSON.stringify(event)
  for (const secret of ['1500', '85.5', 'OXXO', 'Insurgentes', 'Ana', 'López', 'Estado de cuenta', '/var/mobile']) {
    assert.ok(!all.includes(secret), `"${secret}" left the phone`)
  }
})

await check('free text loses every digit, paths, quoted text and its length; versions are not amounts', () => {
  assert.equal(on.maskText('Pago 1500 a "Renta casa" el 2026-12-01'), 'Pago #### a "…" el ####-##-##')
  assert.equal(on.maskText("cuenta 'Amex vieja' y 'amount'"), "cuenta '…' y 'amount'")
  assert.equal(on.maskText('open /private/var/mobile/Estado de cuenta.pdf'), 'open [path]')
  assert.equal(on.maskText('v1.10.2'), 'v#.##.#')
  assert.ok(on.maskText('x'.repeat(500)).length <= 121)
  // Sentry's breadcrumb of an earlier error repeats its message: cleaned as the error
  const crumb = on.scrubBreadcrumb({ category: 'sentry.exception', message: 'No hay saldo en BBVA Nómina 4521' })
  assert.equal(crumb.message, on.REMOVED_MESSAGE)
})

await check('events lose bodies, headers, extra and the device name; messages lose amounts and emails', () => {
  const event = on.scrubEvent({
    message: 'Failed for ana@example.com',
    request: { url: 'https://api.expensia.org/api/chat?x=1', method: 'POST', data: '{"messages":[]}', headers: { Authorization: 'Bearer x' }, cookies: 'a' },
    user: { id: 'u1', email: 'ana@example.com', ip_address: '1.2.3.4' },
    extra: { row: { description: 'Renta' } },
    contexts: { device: { name: "Ana's iPhone", model: 'iPhone17,1' } },
    exception: { values: [{ type: 'Error', value: 'Cannot save $1,234.56 at https://x.io/a?b=c' }] },
    breadcrumbs: [{ category: 'console', message: 'x' }, { category: 'app.lifecycle', message: 'foreground' }],
  })
  assert.equal(event.message, on.REMOVED_MESSAGE)
  assert.deepEqual(event.request, { method: 'POST', url: 'https://api.expensia.org/api/chat' })
  assert.deepEqual(event.user, { id: 'u1' })
  assert.equal(event.extra, undefined)
  assert.equal(event.contexts.device.name, undefined)
  assert.equal(event.contexts.device.model, 'iPhone17,1')
  assert.equal(event.exception.values[0].value, on.REMOVED_MESSAGE)
  assert.ok(!JSON.stringify(event).includes('ana@example.com'))
  assert.deepEqual(event.breadcrumbs.map((b) => b.category), ['app.lifecycle'])
})

await check('transactions lose query strings in spans', () => {
  const event = on.scrubTransaction({
    transaction: '/transaction?id=1',
    spans: [{ description: 'GET https://api.expensia.org/api/transactions?updatedSince=2026-12-01', data: { url: 'https://api.expensia.org/api/transactions?updatedSince=2026-12-01', 'http.query': 'updatedSince=2026-12-01', 'http.method': 'GET' } }],
  })
  assert.equal(event.transaction, '/transaction')
  assert.equal(event.spans[0].description, 'GET https://api.expensia.org/api/transactions')
  assert.deepEqual(event.spans[0].data, { 'http.method': 'GET' })
})

// ─── One event per sync for the rows the batch route refuses ───────────────
// syncService.js as it is, on the app's schema (node:sqlite) and the fake API of scripts/sync, with
// monitoring replaced by a recorder
await check('a sync whose batches refuse rows sends one event, with how many and their codes', async () => {
  const shim = (f) => pathToFileURL(path.join(root, 'scripts/sync', f)).href
  const recorder = stub('sync-monitoring.mjs', 'export const reports = []\nexport function reportSyncFailed(r) { reports.push(r) }\n')
  const captureStub = stub('capture.mjs', 'export function clearCapture() {}\n')
  const syncFile = path.join(dir, 'syncService.mjs')
  writeFileSync(syncFile, readFileSync(path.join(root, 'services/syncService.js'), 'utf8')
    .replace("from './db'", `from '${shim('db.mjs')}'`)
    .replace("from './apiService'", `from '${shim('api.mjs')}'`)
    .replace("from '../modules/expensia-capture'", `from '${captureStub}'`)
    .replace("from './monitoring'", `from '${recorder}'`))
  const sync = await import(pathToFileURL(syncFile).href)
  const { resetDB, runSQL, querySQL } = await import(shim('db.mjs'))
  const { refuseInBatch, resetAPI } = await import(shim('api.mjs'))
  const { reports } = await import(recorder)
  resetDB()
  resetAPI()
  await runSQL("INSERT INTO accounts (id, backendId, name, icon, isCC, amount, syncStatus) VALUES ('acc', 'srv-acc', 'Banco', 'bank', 0, 0, 'synced')")
  // 450 rows: three batches of the route (200 each); rows 5, 250 and 420 refused
  for (let i = 1; i <= 450; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    await runSQL(
      `INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, syncStatus) VALUES (?, 'e', ?, '2026-12-20', 'Café', 'acc', 'food', 'local')`,
      [id, i]
    )
  }
  refuseInBatch((t) => (t.amount === 5 || t.amount === 250 ? 'invalid_category' : t.amount === 420 ? 'invalid_date' : null))
  await sync.syncAll()
  const failed = await querySQL("SELECT amount FROM transactions WHERE syncStatus = 'failed' ORDER BY amount")
  assert.deepEqual(failed.map((r) => r.amount), [5, 250, 420])
  assert.equal(reports.length, 1)
  assert.deepEqual(reports[0], { entity: 'transaction', operation: 'CREATE', errorType: 'BATCH_REJECTED', code: 'invalid_category', rows: 3, codes: 'invalid_category,invalid_date' })
  // A sync with nothing refused reports nothing
  await sync.syncAll()
  assert.equal(reports.length, 1)
})

console.log(failures ? `\n${failures} of ${count} failed` : `\n${count} cases, all passed`)
process.exit(failures ? 1 : 0)
