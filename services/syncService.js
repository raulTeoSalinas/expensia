import { runSQL, querySQL, queryOneSQL, inTransaction } from './db'
import { callAPI as requestAPI, ErrorType } from './apiService'
import { clearCapture } from '../modules/expensia-capture'
import { reportSyncFailed } from './monitoring'

function generateId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

// syncStatus of every local row:
//   local   — created without a session; pushLocalOnly uploads it
//   pending — created or changed with a session; its change waits in sync_queue
//   synced  — the server has it (backendId is set)
//   failed  — the server rejected it; retryItem sends it again

// ─── Queue helpers ────────────────────────────────────────────────────────────

async function enqueue(entity, operation, localId, payload) {
  await runSQL(
    `INSERT INTO sync_queue (entity, operation, localId, payload, createdAt)
     VALUES (?, ?, ?, ?, ?)`,
    [entity, operation, localId, JSON.stringify(payload), new Date().toISOString()]
  )
}

async function dequeue(id) {
  await runSQL('DELETE FROM sync_queue WHERE id = ?', [id])
}

// An account's values for the server. cutoffDay and dueDay (compras a meses) go with every
// account; an API from before them ignores them.
const accountBody = (row) => ({
  name: row.name, icon: row.icon, isCC: !!row.isCC, color: row.color ?? null,
  cutoffDay: row.cutoffDay ?? null, dueDay: row.dueDay ?? null,
})

// A purchase's plan (utils/installments.js) for the server: all three, null without a plan, so a
// PATCH that takes the plan off also clears its amount and its settled day
const planBody = (row) => {
  const months = row.installments != null ? Number(row.installments) : null
  return {
    installments: months,
    installmentAmount: months != null && row.installmentAmount != null ? Number(row.installmentAmount) : null,
    installmentsSettledAt: months != null ? row.installmentsSettledAt ?? null : null,
  }
}

// Whether an upload carries the plan: only when it was set, changed or taken off here
// (planChanged), or a create that has one. Otherwise the fields stay out and the server keeps the
// plan it has, which may have been set elsewhere (Claude through MCP, another phone) since the
// last pull: a PATCH of the note must not erase it.
const sendsPlan = (row, create) => !!row.planChanged || (create && row.installments != null)

// The codes a plan gets refused with (contrato-msi.md): the row itself is fine without it
const PLAN_CODES = new Set(['cutoff_required', 'installments_not_allowed', 'invalid_installments', 'invalid_installment_amount'])
const isPlanRefusal = (res) => res?.status === 422 && PLAN_CODES.has(res.errorCode)

// A plan the server refused: the card lost its cutoff day or stopped being a card on another
// device while this one was offline, or the plan doesn't fit any more. The purchase goes up
// without it, and the user hears that its plan wasn't saved (onPlanDropped).
//   sent with a plan     → the plan is dropped here and the row goes again without plan fields
//   sent without fields  → the server holds a plan it won't keep: the row goes again with
//                          installments: null (an UPDATE only)
//   sent with null       → nothing left to try: false, and the row is rejected
// Returns whether to send it again.
async function dropRefusedPlan(localId, body, update, code) {
  if (body?.installments != null) {
    const row = await queryOneSQL('SELECT description FROM transactions WHERE id = ?', [localId])
    if (!row) return false
    await runSQL(
      'UPDATE transactions SET installments = NULL, installmentAmount = NULL, installmentsSettledAt = NULL, planChanged = 0 WHERE id = ?',
      [localId]
    )
    planDroppedListeners.forEach(listener => listener({ id: localId, description: row.description ?? null, code }))
    return true
  }
  if (update && body && !('installments' in body)) {
    await runSQL('UPDATE transactions SET planChanged = 1 WHERE id = ?', [localId])
    return true
  }
  return false
}

const planDroppedListeners = new Set()

// Called with { id, description, code } when an upload left a purchase's plan out (dropRefusedPlan)
export function onPlanDropped(listener) {
  planDroppedListeners.add(listener)
  return () => planDroppedListeners.delete(listener)
}

// The plan the server sent, or undefined from an API from before plans (it sends none of the
// three): then the row keeps the plan it has here
function remotePlan(remote) {
  if (!('installments' in remote)) return undefined
  const months = remote.installments != null ? Number(remote.installments) : null
  const day = remote.installmentsSettledAt
  return {
    installments: months,
    installmentAmount: months != null && remote.installmentAmount != null ? Number(remote.installmentAmount) : null,
    installmentsSettledAt: months != null && day ? String(day).slice(0, 10) : null,
  }
}

// Same for an account's cutoff and due days
const remoteDays = (acc) => ('cutoffDay' in acc || 'dueDay' in acc)
  ? { cutoffDay: acc.cutoffDay ?? null, dueDay: acc.dueDay ?? null }
  : undefined

async function setStatus(entity, localId, status) {
  await runSQL(`UPDATE ${entityTable(entity)} SET syncStatus = ? WHERE id = ?`, [status, localId])
}

// The server refused the row for good. Reported with the request's code and status only, never
// the row (services/monitoring).
async function markFailed(entity, localId, operation, res) {
  await setStatus(entity, localId, 'failed')
  reportFailed(entity, operation, res)
}

function reportFailed(entity, operation, res) {
  reportSyncFailed({ entity, operation, status: res?.status, code: res?.errorCode, errorType: res?.errorType })
}

function queueIn(tx, entity, operation, localId, payload) {
  return tx.run(
    'INSERT INTO sync_queue (entity, operation, localId, payload, createdAt) VALUES (?, ?, ?, ?, ?)',
    [entity, operation, localId, JSON.stringify(payload), new Date().toISOString()]
  )
}

const hasQueued = async (tx, entity, localId) =>
  !!(await tx.queryOne('SELECT 1 AS n FROM sync_queue WHERE entity = ? AND localId = ? LIMIT 1', [entity, localId]))

// The body of an UPDATE with the row's values now (a transaction's is built when it is sent)
async function updatePayloadIn(tx, entity, localId) {
  if (entity === 'transaction') return {}
  const row = await tx.queryOne(`SELECT * FROM ${entityTable(entity)} WHERE id = ?`, [localId])
  if (entity === 'account') return accountBody(row)
  return { name: row.name, type: row.type, icon: row.icon, color: row.color ?? null }
}

// The server has a row this device created (a create answered, or one it already had): record
// its backendId. A row deleted here before that answer is deleted there too: its tombstone
// becomes a DELETE. Returns the row ({ localVersion }), or null when it is gone.
async function linkCreated(tx, entity, localId, backendId) {
  const table = entityTable(entity)
  const row = await tx.queryOne(`SELECT localVersion FROM ${table} WHERE id = ?`, [localId])
  if (!row) {
    const buried = await tx.run('DELETE FROM sync_tombstones WHERE entity = ? AND localId = ?', [entity, localId])
    if (buried.changes > 0) await queueIn(tx, entity, 'DELETE', localId, { backendId })
    return null
  }
  await tx.run(`UPDATE ${table} SET backendId = ? WHERE id = ?`, [backendId, localId])
  return row
}

// A create is answered. The row is 'synced' unless something else of it waits, or it changed
// after the values that went up were read (`sentVersion`): then its values now go up as an
// UPDATE, so the pull doesn't put the old ones back. sentVersion null: the queue carries any
// edit (stageChange queued an UPDATE behind the create).
async function settleCreated(tx, entity, localId, backendId, sentVersion) {
  const row = await linkCreated(tx, entity, localId, backendId)
  if (!row) return
  const queued = await hasQueued(tx, entity, localId)
  const changed = sentVersion != null && Number(row.localVersion) !== Number(sentVersion)
  if (changed && !queued) await queueIn(tx, entity, 'UPDATE', localId, await updatePayloadIn(tx, entity, localId))
  const pending = changed || queued
  await tx.run(`UPDATE ${entityTable(entity)} SET syncStatus = ?${pending ? '' : planSettled(entity)} WHERE id = ?`,
    [pending ? 'pending' : 'synced', localId])
}

// A synced transaction's plan is the server's: planChanged goes back to 0
const planSettled = (entity) => (entity === 'transaction' ? ', planChanged = 0' : '')

// Notes that these rows' creates are going out, right before the request: from then on a delete
// leaves a tombstone (stageChange). Returns the ids still here; one deleted before this isn't sent.
async function markCreateSent(entity, ids) {
  const sent = []
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    const table = entityTable(entity)
    await runSQL(`UPDATE ${table} SET createSent = 1 WHERE id IN (${placeholders(chunk)})`, chunk)
    const rows = await querySQL(`SELECT id FROM ${table} WHERE id IN (${placeholders(chunk)})`, chunk)
    sent.push(...rows.map(r => r.id))
  }
  return sent
}

// A queued request is done: drop it and record the backendId. The row is 'synced' only once
// nothing else of it waits (an edit made while its create was on its way keeps it 'pending').
async function settleItem(item, backendId) {
  await inTransaction(async (tx) => {
    await tx.run('DELETE FROM sync_queue WHERE id = ?', [item.id])
    if (item.operation === 'DELETE') return
    if (item.operation === 'CREATE' && backendId) {
      await settleCreated(tx, item.entity, item.localId, backendId, null)
      return
    }
    const more = await hasQueued(tx, item.entity, item.localId)
    await tx.run(
      `UPDATE ${entityTable(item.entity)} SET backendId = COALESCE(?, backendId)${more ? '' : `, syncStatus = 'synced'${planSettled(item.entity)}`} WHERE id = ?`,
      [backendId ?? null, item.localId]
    )
  })
}

// ─── Staging a change made with a session ─────────────────────────────────────
// Called by the app inside the same SQLite transaction as the change itself (the row, its
// balance), and before deleting a row. From the moment the change lands the row is 'pending' and
// its request waits in sync_queue, so a page of the pull written right after it never takes the
// row for an untouched one and puts the server's copy over the edit. pushChange then sends it.
export async function stageChange(tx, entity, operation, localId, payload = {}) {
  const table = entityTable(entity)
  const row = await tx.queryOne(`SELECT backendId, syncStatus, createSent FROM ${table} WHERE id = ?`, [localId])

  if (operation === 'DELETE') {
    if (!row) return
    if (!row.backendId) {
      // No backendId yet: its queued create and edits go. If the create went out, it may have
      // reached the server anyway (on its way now, or its answer lost), so the delete is
      // remembered: that answer (linkCreated) or the next pull sends a DELETE for it.
      await tx.run('DELETE FROM sync_queue WHERE entity = ? AND localId = ?', [entity, localId])
      if (row.createSent) {
        await tx.run('INSERT OR REPLACE INTO sync_tombstones (entity, localId, createdAt) VALUES (?, ?, ?)',
          [entity, localId, new Date().toISOString()])
      }
      return
    }
    // The DELETE keeps the backendId: the row is deleted right after
    await queueIn(tx, entity, 'DELETE', localId, { backendId: row.backendId })
    return
  }
  // An upload on its way compares this to the version it sent (settleCreated)
  await tx.run(`UPDATE ${table} SET localVersion = localVersion + 1 WHERE id = ?`, [localId])
  // Not uploaded and no create queued (made without a session, or rejected): pushLocalOnly
  // uploads it with its new values
  if (operation === 'UPDATE' && !row?.backendId && (row?.syncStatus === 'local' || row?.syncStatus === 'failed')) {
    await tx.run(`UPDATE ${table} SET syncStatus = 'local' WHERE id = ?`, [localId])
    return
  }
  await queueIn(tx, entity, operation, localId, payload)
  await tx.run(`UPDATE ${table} SET syncStatus = 'pending' WHERE id = ?`, [localId])
}

function entityTable(entity) {
  const map = {
    account: 'accounts',
    transaction: 'transactions',
    customCategory: 'custom_categories',
  }
  return map[entity]
}

function responseId(data) {
  return data?.account?.id ?? data?.transaction?.id ?? data?.category?.id ?? null
}

// The local row for a server row: by backendId, or by clientId when a create
// reached the server but its response never came back. `queued`: a change of it waits in
// sync_queue.
function findLocalRow(tx, entity, remote) {
  return tx.queryOne(
    `SELECT r.*, EXISTS (SELECT 1 FROM sync_queue q WHERE q.entity = ? AND q.localId = r.id) AS queued
     FROM ${entityTable(entity)} r WHERE r.backendId = ? OR (r.backendId IS NULL AND r.id = ?)`,
    [entity, remote.id, remote.clientId ?? null]
  )
}

// Local ids of rows deleted here before their create was answered (stageChange)
async function tombstones(tx, entity) {
  const rows = await tx.query('SELECT localId FROM sync_tombstones WHERE entity = ?', [entity])
  return new Set(rows.map(r => r.localId))
}

// A server row whose create this device sent and whose local row was deleted before the answer:
// it is deleted there too instead of coming back. Returns whether it was one.
async function buryRemote(tx, entity, remote, buried) {
  if (!remote.clientId || !buried.has(remote.clientId)) return false
  buried.delete(remote.clientId)
  await tx.run('DELETE FROM sync_tombstones WHERE entity = ? AND localId = ?', [entity, remote.clientId])
  await queueIn(tx, entity, 'DELETE', remote.clientId, { backendId: remote.id })
  return true
}

// backendIds of rows deleted here whose DELETE waits in the queue: the pull must not bring them back
async function queuedDeletes(tx, entity) {
  const rows = await tx.query("SELECT payload FROM sync_queue WHERE entity = ? AND operation = 'DELETE'", [entity])
  const ids = new Set()
  for (const r of rows) {
    try {
      const backendId = JSON.parse(r.payload)?.backendId
      if (backendId) ids.add(String(backendId))
    } catch {}
  }
  return ids
}

// What the pull does with a local row the server also has:
//   'overwrite' — nothing changed here: take the server's copy
//   'link'      — a change made here has not reached the server (queued, a PATCH that failed, a
//                 create whose answer was lost and that was edited since): keep the local values,
//                 only record the backendId; the queue or the next push sends them
function pullAction(local, sameValues) {
  if (local.queued) return 'link'
  if (local.syncStatus === 'synced' || sameValues) return 'overwrite'
  return 'link'
}

function txDelta(tx) {
  const n = Number(tx.amount)
  return tx.type === 'i' ? n : -n
}

const round2 = n => Math.round(n * 100) / 100

// What to do after a failed request. A 401, a 402, a 429, an expired session or a 403 for an
// unverified email means every request will fail for now, so stop and try again on the
// next sync instead of marking rows as failed. Any other 403 ('Forbidden': the row
// belongs to someone else) is about that one row and must not hold up the rest.
function classify({ errorType, status, errorMessage, errorCode }) {
  if (errorType === null) return 'ok'
  if (errorType === ErrorType.NETWORK || errorType === ErrorType.SESSION_EXPIRED) return 'stop'
  if (errorType === ErrorType.SERVER) return 'later'
  if (status === 401 || status === 429) return 'stop'
  // No plan with sync (or the server is out of something for this account): nothing is wrong
  // with the row, so keep it for the next sync
  if (status === 402) return 'stop'
  if (status === 403 && errorMessage === 'Email not verified') return 'stop'
  // An invisible account (a purchase without an account) has no sync until it is saved
  if (status === 403 && errorCode === 'ACCOUNT_REQUIRED') return 'stop'
  return 'rejected'
}

// ─── Request bodies built from the local row ─────────────────────────────────
// Built when the request is sent, not when it was queued, so a transaction
// queued before its account reached the server still gets the account's backendId.
// Returns null while the account (or custom category) still waits to be uploaded.

async function transactionBody(localId, create = false) {
  return (await transactionPayload(localId, create))?.body ?? null
}

// The body and the localVersion it was built from (one read of the row). create: a POST (or the
// PATCH that replays one), which carries the row's plan if it has one (sendsPlan)
async function transactionPayload(localId, create = false) {
  const tx = await queryOneSQL('SELECT * FROM transactions WHERE id = ?', [localId])
  if (!tx) return null
  const acc = await queryOneSQL('SELECT backendId, cutoffDay FROM accounts WHERE id = ?', [tx.accountId])
  if (!acc?.backendId) return null

  let idCustomCategory = null
  if (tx.customCategoryId) {
    const cat = await queryOneSQL('SELECT backendId, syncStatus FROM custom_categories WHERE id = ?', [tx.customCategoryId])
    // Wait for a category that is still on its way; a rejected or missing one is dropped
    if (cat && !cat.backendId && cat.syncStatus !== 'failed') return null
    idCustomCategory = cat?.backendId ?? null
  }

  return {
    version: Number(tx.localVersion ?? 0),
    body: {
      type: tx.type,
      amount: Number(tx.amount),
      date: tx.date,
      description: tx.description ?? null,
      idAccount: acc.backendId,
      idCustomCategory,
      idGlobalCategory: tx.globalCategoryId ?? null,
      // A plan on a card without a cutoff day (a finished one whose day was taken off) is left
      // out: the server keeps the one it has, and would refuse it sent (cutoff_required)
      ...(!sendsPlan(tx, create) || (tx.installments != null && !acc.cutoffDay) ? {} : planBody(tx)),
      // Only a transfer's halves carry it; the server takes it on create and keeps it (see updatePayload)
      ...(tx.transferId ? { transferId: tx.transferId } : {}),
    },
  }
}

// A transaction's PATCH body: its create's, less transferId, which an update never changes
function withoutTransferId(body) {
  if (!body || !('transferId' in body)) return body
  const { transferId, ...rest } = body
  return rest
}

async function updateBody(entity, localId) {
  return (await updatePayload(entity, localId))?.body ?? null
}

// An account's or category's values for a PATCH, and the localVersion they were read at
async function updatePayload(entity, localId) {
  if (entity === 'transaction') {
    // Used to replay a create this device made (settleReplay): its plan goes with it
    const payload = await transactionPayload(localId, true)
    return payload && { ...payload, body: withoutTransferId(payload.body) }
  }
  const row = await queryOneSQL(`SELECT * FROM ${entityTable(entity)} WHERE id = ?`, [localId])
  if (!row) return null
  const version = Number(row.localVersion ?? 0)
  if (entity === 'account') return { version, body: accountBody(row) }
  return { version, body: { name: row.name, type: row.type, icon: row.icon, color: row.color ?? null } }
}

// ─── API endpoint per entity/operation ────────────────────────────────────────

function resolveEndpoint(entity, operation, payload, backendId) {
  const endpoints = {
    account: {
      CREATE: ['/api/accounts', 'POST'],
      UPDATE: [`/api/accounts/${backendId}`, 'PATCH'],
      DELETE: [`/api/accounts/${backendId}`, 'DELETE'],
    },
    transaction: {
      CREATE: ['/api/transactions', 'POST'],
      UPDATE: [`/api/transactions/${backendId}`, 'PATCH'],
      DELETE: [`/api/transactions/${backendId}`, 'DELETE'],
    },
    customCategory: {
      CREATE: ['/api/categories/custom', 'POST'],
      UPDATE: [`/api/categories/custom/${backendId}`, 'PATCH'],
      DELETE: [`/api/categories/custom/${backendId}`, 'DELETE'],
    },
  }
  return endpoints[entity]?.[operation]
}

// ─── One sync at a time ───────────────────────────────────────────────────────
// Foreground, reconnect, login and retry can all start a sync. Running them one
// after another keeps two runs from uploading the same rows at once.

let syncChain = Promise.resolve()

function exclusive(task) {
  const run = syncChain.then(() => task())
  syncChain = run.catch(() => {})
  return run
}

// A sync of thousands of rows takes a while. Logging out (or another account signing in)
// must not wait for all of it: cancelSync makes the running one stop at its next request,
// between rows or pages, never halfway through writing one. Each run checks `cancelled()`.
let generation = 0

export function cancelSync() {
  generation++
  resyncs = 0
  resyncPlanned = false
}

function guarded(task) {
  return exclusive(() => {
    const started = generation
    return task(() => started !== generation)
  })
}

// Whether a full sync is running, for the "Syncing…" indicator. Not while sync is paused for the
// plan: such a run only finds out it can't sync, nothing is syncing.
let running = false
let syncing = false
const syncingListeners = new Set()

export const isSyncing = () => syncing

export function onSyncingChange(listener) {
  syncingListeners.add(listener)
  return () => syncingListeners.delete(listener)
}

function showSyncing() {
  const value = running && !paused
  if (syncing === value) return
  syncing = value
  syncingListeners.forEach(listener => listener(value))
}

function setSyncing(value) {
  running = value
  showSyncing()
}

// ─── Paused: the plan doesn't include sync ────────────────────────────────────
// Once the server enforces plans, an account without Expensia Pro gets 402 SUBSCRIPTION_REQUIRED
// on the data routes. That is no failure of the rows: the run stops (classify) and everything
// stays on the device, marked as waiting, until a sync goes through again (a subscription,
// a restore). The UI shows a discreet notice meanwhile (useSyncPaused).
let paused = false
const pausedListeners = new Set()

export const isSyncPaused = () => paused

export function onSyncPausedChange(listener) {
  pausedListeners.add(listener)
  return () => pausedListeners.delete(listener)
}

function setPaused(value) {
  if (paused === value) return
  paused = value
  pausedListeners.forEach(listener => listener(value))
  showSyncing()
}

// The account's plan (/me) says there is no sync before any request does. A request that goes
// through again (a sync after a purchase) ends the pause.
export function pauseSync() {
  setPaused(true)
}

// pushChanges' answer while sync is paused: saved on this device, and nothing went wrong
export const SYNC_PAUSED = 'SYNC_PAUSED'

// Every request of this file goes through here, so any of them can tell that sync is paused
async function callAPI(endpoint, options) {
  const res = await requestAPI(endpoint, options)
  if (res.status === 402 && res.errorCode === 'SUBSCRIPTION_REQUIRED') setPaused(true)
  else if (!res.errorType) setPaused(false)
  return res
}

// ─── processQueue — uploads changes made with a session ───────────────────────

// Sends one queued request. Returns what happened to it:
//   'done'     — the server has it (or has nothing left to change); the item is gone
//   'wait'     — it can't go yet (its create, or its account, is not on the server)
//   'later'    — a 5xx: it stays for the next sync
//   'stop'     — no network, expired session, 401/429, unverified email: every request would fail
//   'rejected' — the server refused it: the row is 'failed' and the item is gone
async function sendItem(item) {
  const payload = JSON.parse(item.payload)
  const table = entityTable(item.entity)
  const row = await queryOneSQL(`SELECT * FROM ${table} WHERE id = ?`, [item.localId])
  // A queued DELETE keeps the backendId in its payload: the local row is already gone
  const backendId = row?.backendId ?? payload.backendId ?? null

  if (item.operation === 'CREATE') {
    // Deleted before it was uploaded
    if (!row) {
      await dequeue(item.id)
      return { outcome: 'done' }
    }
    // Already on the server (a retry, pushLocalOnly or the pull linked it by clientId)
    if (row.backendId) {
      await settleItem(item, row.backendId)
      return { outcome: 'done' }
    }
  } else if (!backendId) {
    // Never reached the server and is gone now: nothing to tell it
    if (!row) {
      await dequeue(item.id)
      return { outcome: 'done' }
    }
    return { outcome: 'wait' } // waits for its CREATE
  }

  // The server deletes an account's transactions with it. One queued before it to move out of the
  // account (an UPDATE of a row the server has) must land first, or the server deletes it too.
  if (item.entity === 'account' && item.operation === 'DELETE') {
    const earlier = await queryOneSQL(
      `SELECT 1 AS n FROM sync_queue q JOIN transactions t ON t.id = q.localId
       WHERE q.entity = 'transaction' AND q.operation = 'UPDATE' AND q.id < ? AND t.backendId IS NOT NULL LIMIT 1`,
      [item.id]
    )
    if (earlier) return { outcome: 'wait' }
  }

  // A purchase a meses goes after the change to its card queued before it: the server needs the
  // card's cutoff day first, or refuses the row (cutoff_required). That change may have to wait
  // (its create, a 5xx); the ones behind it still go, but not this one.
  if (item.entity === 'transaction' && item.operation !== 'DELETE' && row?.installments != null) {
    const cardFirst = await queryOneSQL(
      `SELECT 1 AS n FROM sync_queue WHERE entity = 'account' AND localId = ? AND operation IN ('CREATE', 'UPDATE')
       AND id < ? LIMIT 1`,
      [row.accountId, item.id]
    )
    if (cardFirst) return { outcome: 'wait' }
  }

  let body
  if (item.operation === 'DELETE') {
    body = undefined
  } else if (item.entity === 'transaction') {
    body = await transactionBody(item.localId, item.operation === 'CREATE')
    if (!body) return { outcome: 'wait' } // its account is not on the server yet
    if (item.operation !== 'CREATE') body = withoutTransferId(body)
  } else {
    body = { ...payload }
    delete body.backendId
  }
  if (item.operation === 'CREATE') {
    if ((await markCreateSent(item.entity, [item.localId])).length === 0) {
      await dequeue(item.id) // deleted meanwhile
      return { outcome: 'done' }
    }
    body = { ...body, clientId: item.localId }
  }

  const [endpoint, method] = resolveEndpoint(item.entity, item.operation, payload, backendId)
  const res = await callAPI(endpoint, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  // Deleting something the server no longer has is done
  if (item.operation === 'DELETE' && res.status === 404) {
    await dequeue(item.id)
    return { outcome: 'done', res }
  }

  const outcome = classify(res)
  if (outcome === 'stop' || outcome === 'later') return { outcome, res }
  // Refused for its plan alone: sent again without it (at most twice, see dropRefusedPlan)
  if (outcome === 'rejected' && row && item.entity === 'transaction' && isPlanRefusal(res) &&
      (await dropRefusedPlan(item.localId, body, item.operation === 'UPDATE', res.errorCode))) {
    return sendItem(item)
  }
  if (outcome === 'rejected') {
    if (row) await markFailed(item.entity, item.localId, item.operation, res)
    await dequeue(item.id)
    return { outcome, res }
  }
  await settleItem(item, responseId(res.data) ?? backendId)
  return { outcome: 'done', res }
}

// Sends the queue in the order it was staged (FIFO), including what is queued while it runs (an
// answer can queue an UPDATE or a DELETE: settleCreated, linkCreated). An item that has to wait
// stays, and the ones behind it still go, except an account's DELETE (see sendItem). Returns the
// last result per row ("entity:localId") and the one that stopped the run, if any. `afterId`:
// only what was queued after that item.
async function processQueueNow(cancelled = () => false, afterId = 0) {
  const results = new Map()
  let lastId = afterId
  while (!cancelled()) {
    const item = await queryOneSQL('SELECT * FROM sync_queue WHERE id > ? ORDER BY id ASC LIMIT 1', [lastId])
    if (!item) break
    lastId = item.id
    const result = await sendItem(item)
    results.set(`${item.entity}:${item.localId}`, result)
    if (result.outcome === 'stop') return { results, stopped: result }
  }
  return { results, stopped: null }
}

export function processQueue() {
  return guarded(processQueueNow)
}

// ─── pullFromBackend — upserts backend data into SQLite ───────────────────────
// Called on login and whenever the app comes back to the foreground (AppState active).

// IMPORTANT: abort on ANY error (network, 5xx, 4xx, expired session) before touching
// SQLite. A failed response must never be read as "the server has no data": the
// cleanup steps below would delete every synced account and every transaction in it
// (including ones not yet uploaded).
//
// Each batch of writes (accounts and categories, each page of transactions, then the cleanup and
// the balances) is one exclusive SQLite transaction: thousands of rows land in seconds instead of
// minutes, a run stopped between pages never leaves a page half written, and every decision
// inside one reads the rows as they are at that moment, not a copy taken before the request.
//
// The user keeps using the app meanwhile. Saves made during a full sync stay on the device
// until it ends (pushChange), so the server doesn't change under the pull because of this device.
// A change is staged in the same SQLite transaction as the change itself (stageChange), so a
// page written right after it always finds it queued.
// What the pull still has to respect, page by page:
//   - a row with a change of its own waiting to go up (pullAction): its values stay;
//   - a row deleted here whose DELETE waits in the queue: it does not come back;
//   - an account deleted here meanwhile: its pages are skipped (this connection has no foreign
//     keys, so nothing else would stop rows pointing to it).

// Rows per page. Servers from before 2026-12 cap a page at 100 rows whatever is asked,
// so a page of exactly 100 may not be the last one.
const TX_PAGE = 500
const OLD_TX_PAGE = 100
const isFullPage = list => list.length === TX_PAGE || list.length === OLD_TX_PAGE

// Each account's rows are read by cursor: `after=` for the first page, then the last id
// received, in id order. A row deleted on another device meanwhile can't shift the rest, so a
// complete read lists every row the server had for the whole of it. Set when the server turns
// out to ignore `after` (an API from before 2026-12-21): pages by offset from then on.
let cursorUnsupported = false

// Lowercase hex sorts like Postgres sorts UUIDs
const idKey = id => String(id).toLowerCase()

// Whether a page is what the cursor asks for: ids rising, all past `after`. An API without the
// cursor answers with its first page by date every time, which fails this on the second page.
function inCursorOrder(list, after) {
  let last = idKey(after)
  for (const t of list) {
    const key = idKey(t.id)
    if (key <= last) return false
    last = key
  }
  return true
}

// Reads one account's rows into `state`, a page per SQLite transaction. Returns false when the
// run must stop (a request failed: nothing below may read that as "the server has no rows").
async function readAccountRows(acc, state, cancelled) {
  const writePage = list => inTransaction(tx => writeTransactionPage(tx, acc, list, state.seen, state))

  if (!cursorUnsupported) {
    let after = ''
    while (true) {
      if (cancelled()) return false
      const { data, errorType } = await callAPI(
        `/api/transactions?accountId=${acc.id}&after=${after}&limit=${TX_PAGE}`,
        { method: 'GET' }
      )
      if (errorType || !Array.isArray(data?.transactions)) return false
      const list = data.transactions
      if (!inCursorOrder(list, after)) {
        // Not a cursor answer: read this account again by offset, and the rest too
        cursorUnsupported = true
        state.seen.clear()
        state.moved = false
        break
      }
      if (!(await writePage(list))) return true // deleted here meanwhile (or a DELETE waits for it)
      if (!isFullPage(list)) {
        state.complete = true
        state.byCursor = true
        return true
      }
      after = list[list.length - 1].id
    }
  }

  for (let page = 0; ; page++) {
    if (cancelled()) return false
    const { data, errorType } = await callAPI(
      `/api/transactions?accountId=${acc.id}&page=${page}&limit=${TX_PAGE}`,
      { method: 'GET' }
    )
    if (errorType || !Array.isArray(data?.transactions)) return false
    const list = data.transactions
    if (!(await writePage(list))) return true
    if (!isFullPage(list)) {
      state.complete = true
      return true
    }
  }
}

const TX_COLUMNS = `t.id, t.backendId, t.syncStatus, t.type, t.amount, t.date, t.description,
  t.accountId, t.globalCategoryId, t.customCategoryId, t.transferId,
  t.installments, t.installmentAmount, t.installmentsSettledAt,
  EXISTS (SELECT 1 FROM sync_queue q WHERE q.entity = 'transaction' AND q.localId = t.id) AS queued`

const placeholders = list => list.map(() => '?').join(', ')

// Deletes the given local ids and anything queued for them, a chunk at a time (SQLite limits
// the parameters of one statement)
async function deleteIds(tx, entity, ids) {
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    await tx.run(`DELETE FROM ${entityTable(entity)} WHERE id IN (${placeholders(chunk)})`, chunk)
    await tx.run(`DELETE FROM sync_queue WHERE entity = ? AND localId IN (${placeholders(chunk)})`, [entity, ...chunk])
  }
}

// Deletes transactions the server no longer has (or holds once), taking what each one added to
// its account's balance with it: the balance stays right even if the run stops before
// writeBalances, or writeBalances leaves it as it is.
async function dropRows(tx, rows) {
  if (rows.length === 0) return
  for (const r of rows) {
    await tx.run('UPDATE accounts SET amount = ROUND(amount - ?, 2) WHERE id = ?', [txDelta(r), r.accountId])
  }
  await deleteIds(tx, 'transaction', rows.map(r => r.id))
}

// Returns the local ids of the accounts it added: their balance is the server's until the rows
// are down (writeBalances), so the pages don't add to it.
async function upsertAccounts(tx, accounts) {
  const deleted = await queuedDeletes(tx, 'account')
  const buried = await tombstones(tx, 'account')
  const fresh = new Set()
  const remoteIds = []
  for (const acc of accounts) {
    remoteIds.push(String(acc.id))
    if (deleted.has(String(acc.id))) continue
    const local = await findLocalRow(tx, 'account', acc)
    if (!local) {
      if (await buryRemote(tx, 'account', acc, buried)) continue
      const id = generateId()
      const days = remoteDays(acc)
      await tx.run(
        'INSERT INTO accounts (id, backendId, name, icon, isCC, amount, color, cutoffDay, dueDay, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, acc.amount, remoteColor(acc, null), days?.cutoffDay ?? null, days?.dueDay ?? null, 'synced']
      )
      fresh.add(id)
      continue
    }
    const color = remoteColor(acc, local.color)
    // From an API without them, the days stay as they are here
    const days = remoteDays(acc) ?? { cutoffDay: local.cutoffDay ?? null, dueDay: local.dueDay ?? null }
    const same = local.name === acc.name && local.icon === acc.icon && !!local.isCC === !!acc.isCC && (local.color ?? null) === color
      && (local.cutoffDay ?? null) === days.cutoffDay && (local.dueDay ?? null) === days.dueDay
    if (pullAction(local, same) === 'overwrite') {
      await tx.run(
        `UPDATE accounts SET backendId = ?, name = ?, icon = ?, isCC = ?, color = ?, cutoffDay = ?, dueDay = ?, syncStatus = 'synced' WHERE id = ?`,
        [acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, color, days.cutoffDay, days.dueDay, local.id]
      )
    } else if (!local.backendId) {
      await tx.run('UPDATE accounts SET backendId = ? WHERE id = ?', [acc.id, local.id])
    }
  }
  // Remove accounts deleted on another device, with their transactions (this connection
  // has no foreign keys, so ON DELETE CASCADE does not do it here). One with a change of its
  // own waiting stays: its request will tell.
  const gone = `SELECT id FROM accounts WHERE syncStatus = 'synced'
    AND id NOT IN (SELECT localId FROM sync_queue WHERE entity = 'account')
    ${remoteIds.length > 0 ? `AND backendId NOT IN (${placeholders(remoteIds)})` : ''}`
  await tx.run(`DELETE FROM sync_queue WHERE entity = 'transaction' AND localId IN (SELECT id FROM transactions WHERE accountId IN (${gone}))`, remoteIds)
  await tx.run(`DELETE FROM transactions WHERE accountId IN (${gone})`, remoteIds)
  await tx.run(`DELETE FROM accounts WHERE id IN (${gone})`, remoteIds)
  return fresh
}

// A row's color as the server sent it: an API from before colors sends no `color` field, and then
// the device keeps its own (the colors picked here stay until an API that stores them is out).
function remoteColor(remote, localColor) {
  if (!Object.prototype.hasOwnProperty.call(remote, 'color')) return localColor ?? null
  return typeof remote.color === 'string' && remote.color ? remote.color : null
}

async function upsertCategories(tx, categories) {
  const deleted = await queuedDeletes(tx, 'customCategory')
  const buried = await tombstones(tx, 'customCategory')
  const remoteIds = []
  for (const cat of categories) {
    remoteIds.push(String(cat.id))
    if (deleted.has(String(cat.id))) continue
    const local = await findLocalRow(tx, 'customCategory', cat)
    if (!local) {
      if (await buryRemote(tx, 'customCategory', cat, buried)) continue
      await tx.run(
        'INSERT INTO custom_categories (id, backendId, name, type, icon, color, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [generateId(), cat.id, cat.name, cat.type, cat.icon, remoteColor(cat, null), 'synced']
      )
      continue
    }
    const color = remoteColor(cat, local.color)
    const same = local.name === cat.name && local.type === cat.type && local.icon === cat.icon && (local.color ?? null) === color
    if (pullAction(local, same) === 'overwrite') {
      await tx.run(
        `UPDATE custom_categories SET backendId = ?, name = ?, type = ?, icon = ?, color = ?, syncStatus = 'synced' WHERE id = ?`,
        [cat.id, cat.name, cat.type, cat.icon, color, local.id]
      )
    } else if (!local.backendId) {
      await tx.run('UPDATE custom_categories SET backendId = ? WHERE id = ?', [cat.id, local.id])
    }
  }
  // Remove categories deleted on another device
  await tx.run(
    `DELETE FROM custom_categories WHERE syncStatus = 'synced'
     AND id NOT IN (SELECT localId FROM sync_queue WHERE entity = 'customCategory')
     ${remoteIds.length > 0 ? `AND backendId NOT IN (${placeholders(remoteIds)})` : ''}`,
    remoteIds
  )
}

// Moves an account's balance with a row the pull writes, so it stays right if writeBalances can't
// work it out (the lists moved while they were read). Not for accounts this pull added: theirs
// is still the server's, which counts the rows already.
async function shiftBalance(tx, accountId, delta, fresh) {
  if (delta === 0 || fresh.has(accountId)) return
  await tx.run('UPDATE accounts SET amount = ROUND(amount + ?, 2) WHERE id = ?', [delta, accountId])
}

// Writes one page of an account's transactions. `seen` collects, per backendId, what each
// server row adds to the balance; `state.moved` notes that the list moved while it was being
// read (a row came twice). Returns false when the account is gone from the device.
async function writeTransactionPage(tx, acc, txList, seen, state) {
  const accRow = await tx.queryOne('SELECT id FROM accounts WHERE backendId = ?', [acc.id])
  if (!accRow) return false
  const buried = await tombstones(tx, 'transaction')

  const categoryByBackendId = new Map(
    (await tx.query('SELECT id, backendId FROM custom_categories WHERE backendId IS NOT NULL'))
      .map(r => [String(r.backendId), r.id])
  )
  const deleted = await queuedDeletes(tx, 'transaction')

  // The local rows of this page, read now (not before the request): by backendId, then by
  // clientId for creates whose answer never came back
  const backendIds = txList.map(t => String(t.id))
  const byBackendId = new Map()
  if (backendIds.length > 0) {
    const rows = await tx.query(
      `SELECT ${TX_COLUMNS} FROM transactions t WHERE t.backendId IN (${placeholders(backendIds)}) ORDER BY t.id`,
      backendIds
    )
    for (const r of rows) {
      const key = String(r.backendId)
      byBackendId.set(key, [...(byBackendId.get(key) ?? []), r])
    }
  }
  const clientIds = txList.map(t => t.clientId).filter(Boolean)
  const byClientId = new Map()
  if (clientIds.length > 0) {
    const rows = await tx.query(
      `SELECT ${TX_COLUMNS} FROM transactions t WHERE t.backendId IS NULL AND t.id IN (${placeholders(clientIds)})`,
      clientIds
    )
    for (const r of rows) byClientId.set(r.id, r)
  }

  for (const remote of txList) {
    const key = String(remote.id)
    if (seen.has(key)) state.moved = true
    seen.set(key, txDelta(remote))
    if (deleted.has(key)) continue

    // Use relation objects as fallback since the deployed backend may strip the ids
    const backendCatId = remote.idCustomCategory ?? remote.customCategory?.id
    const values = {
      type: remote.type,
      amount: Number(remote.amount),
      // Backend returns ISO datetime ("2025-01-15T00:00:00.000Z") → "YYYY-MM-DD"
      date: typeof remote.date === 'string' ? remote.date.slice(0, 10) : remote.date,
      description: remote.description ?? null,
      accountId: accRow.id,
      globalCategoryId: remote.idGlobalCategory ?? remote.globalCategory?.id ?? null,
      customCategoryId: backendCatId ? categoryByBackendId.get(String(backendCatId)) ?? null : null,
      // Compared and written only when the API sends the plan (remotePlan)
      ...remotePlan(remote),
    }
    // Set on create and never changed, so it is not one of the values compared below: an API from
    // before transferId sends none, and must not take it off the rows that have one.
    const transferId = remote.transferId ?? null

    // Two local rows for one server row (from before this check existed): keep the one with a
    // change of its own, drop the rest with their share of the balance.
    const matches = byBackendId.get(key) ?? []
    let local = matches.find(r => r.queued || r.syncStatus !== 'synced') ?? matches[0] ?? null
    if (matches.length > 1) await dropRows(tx, matches.filter(r => r !== local))
    if (!local && remote.clientId) local = byClientId.get(remote.clientId) ?? null

    if (!local) {
      if (await buryRemote(tx, 'transaction', remote, buried)) {
        deleted.add(key)
        continue
      }
      await tx.run(
        `INSERT INTO transactions
           (id, backendId, type, amount, date, description, accountId, globalCategoryId, customCategoryId, transferId,
            installments, installmentAmount, installmentsSettledAt, syncStatus)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
        [generateId(), remote.id, values.type, values.amount, values.date, values.description,
         values.accountId, values.globalCategoryId, values.customCategoryId, transferId,
         values.installments ?? null, values.installmentAmount ?? null, values.installmentsSettledAt ?? null]
      )
      await shiftBalance(tx, accRow.id, txDelta(values), state.fresh)
      continue
    }
    const same = Object.entries(values).every(([k, v]) =>
      k === 'amount' || k === 'installmentAmount' || k === 'installments'
        ? (local[k] == null ? null : Number(local[k])) === v
        : (local[k] ?? null) === v)
    if (pullAction(local, same) === 'overwrite') {
      const plan = 'installments' in values
        ? [values.installments, values.installmentAmount, values.installmentsSettledAt]
        : [local.installments ?? null, local.installmentAmount ?? null, local.installmentsSettledAt ?? null]
      await tx.run(
        `UPDATE transactions
         SET backendId = ?, type = ?, amount = ?, date = ?, description = ?,
             accountId = ?, globalCategoryId = ?, customCategoryId = ?,
             installments = ?, installmentAmount = ?, installmentsSettledAt = ?, planChanged = 0, syncStatus = 'synced'
         WHERE id = ?`,
        [remote.id, values.type, values.amount, values.date, values.description,
         values.accountId, values.globalCategoryId, values.customCategoryId, ...plan, local.id]
      )
      // Its old share leaves the account it was in, its new one goes to this one
      await shiftBalance(tx, local.accountId, -txDelta(local), state.fresh)
      await shiftBalance(tx, accRow.id, txDelta(values), state.fresh)
    } else if (!local.backendId) {
      await tx.run('UPDATE transactions SET backendId = ? WHERE id = ?', [remote.id, local.id])
    }
    if (transferId && local.transferId !== transferId) {
      await tx.run('UPDATE transactions SET transferId = ? WHERE id = ?', [transferId, local.id])
    }
  }
  return true
}

// Only for accounts read by offset (an API without the cursor). Rows here that no page listed:
// deleted on another device, or skipped because the list moved under the offset pages (a row
// deleted or moved on the server shifts the rest by one). Each is asked for by id, at most
// MAX_CHECKS a sync: a 404 means it is gone. Accounts with an unseen row the server still has,
// or that were not checked to the end, are `unsure`. Returns null when the run must stop.
const MAX_CHECKS = 100

async function checkUnseen(paged, cancelled) {
  const gone = new Set()
  const unsure = new Set()
  let checks = 0
  for (const [remoteAccId, state] of paged) {
    if (!state.complete || state.byCursor) continue
    const rows = await querySQL(
      `SELECT t.backendId FROM transactions t JOIN accounts a ON a.id = t.accountId
       WHERE a.backendId = ? AND t.syncStatus = 'synced' AND t.backendId IS NOT NULL
         AND t.id NOT IN (SELECT localId FROM sync_queue WHERE entity = 'transaction')`,
      [remoteAccId]
    )
    for (const { backendId } of rows) {
      if (state.seen.has(String(backendId))) continue
      if (checks >= MAX_CHECKS) {
        unsure.add(remoteAccId)
        break
      }
      if (cancelled()) return null
      checks++
      const res = await callAPI(`/api/transactions/${backendId}`, { method: 'GET' })
      if (res.errorType === ErrorType.CLIENT && res.status === 404) gone.add(String(backendId))
      else if (classify(res) === 'stop') return null
      else unsure.add(remoteAccId) // still on the server (a page skipped it), or no clear answer
    }
  }
  return { gone, unsure }
}

// After the pages: drop the rows that are gone from the server, and set each balance that can be
// worked out. Returns how many accounts' balances could not be. Where it can't, the balance stays
// as the pages left it: they moved it with each row they wrote (shiftBalance).
//
// The balance is worked out from the rows, never added to what is there, so it can't count a
// row twice whenever the user saves: the server's balance, minus what the server's rows add,
// plus what the device's rows add. Rows the server doesn't have yet, local edits and deletes
// waiting in the queue all count as they are on the device.
//
// That only holds when `seen` is every row the server's balance counts: the balance didn't
// change while the rows were read (a row created elsewhere meanwhile can be missed even by
// cursor, but it moves the balance), no row came twice, and, read by offset, no unseen row is
// still on the server. Otherwise the balance stays as the device's own writes left it, and the
// sync runs again soon (settleResync).
async function writeBalances(tx, before, after, paged, checked, startedAt) {
  let unsettled = 0
  for (const acc of after) {
    const key = String(acc.id)
    const state = paged.get(key)
    if (!state?.complete) continue
    const accRow = await tx.queryOne('SELECT id FROM accounts WHERE backendId = ?', [acc.id])
    if (!accRow) continue

    // Still synced and untouched here: a change made meanwhile keeps its row
    const synced = await tx.query(
      `SELECT id, backendId, type, amount, accountId FROM transactions
       WHERE accountId = ? AND syncStatus = 'synced' AND backendId IS NOT NULL
         AND id NOT IN (SELECT localId FROM sync_queue WHERE entity = 'transaction')`,
      [accRow.id]
    )
    // Read by offset: the rows the server confirmed gone (checkUnseen)
    if (!state.byCursor) await dropRows(tx, synced.filter(r => checked.gone.has(String(r.backendId))))

    const stable = !state.moved && before.get(key) === Number(acc.amount) && !checked.unsure.has(key)
    if (!stable) {
      unsettled++
      continue
    }
    // Read by cursor while nothing moved, a row the server has was listed: one that wasn't is
    // gone. Not when something moved: a row moved to an account read earlier is in no list.
    if (state.byCursor) await dropRows(tx, synced.filter(r => !state.seen.has(String(r.backendId))))

    let serverRows = 0
    for (const delta of state.seen.values()) serverRows += delta
    const { local } = await tx.queryOne(
      `SELECT COALESCE(SUM(CASE WHEN type = 'i' THEN amount ELSE -amount END), 0) AS local
       FROM transactions WHERE accountId = ?`,
      [accRow.id]
    )
    await tx.run('UPDATE accounts SET amount = ? WHERE id = ?',
      [round2(Number(acc.amount) - serverRows + Number(local)), accRow.id])
  }
  // Every account read to the end: a tombstone this pull didn't meet is for a create that never
  // reached the server, as long as it is older than the pull (every request this device sent
  // before it had ended). A margin covers one the server was still working on after the device
  // gave up on it.
  if ([...paged.values()].every(state => state.complete)) {
    await tx.run('DELETE FROM sync_tombstones WHERE createdAt < ?', [new Date(startedAt - TOMBSTONE_MARGIN_MS).toISOString()])
  }
  return unsettled
}

const TOMBSTONE_MARGIN_MS = 2 * 60 * 1000

async function pullFromBackend(cancelled = () => false) {
  const startedAt = Date.now()
  // Try the cursor again each time: a server updated since the last sync pages by it
  cursorUnsupported = false

  // 1. Pull accounts
  const { data: accData, errorType: accErr } = await callAPI('/api/accounts', { method: 'GET' })
  if (accErr || !Array.isArray(accData?.accounts)) return false

  // 2. Fetch custom categories before writing anything, so a failure here
  //    also leaves local data untouched
  const { data: catData, errorType: catErr } = await callAPI('/api/categories/custom', { method: 'GET' })
  if (catErr || !Array.isArray(catData?.categories)) return false
  if (cancelled()) return false

  const fresh = await inTransaction(async (tx) => {
    const added = await upsertAccounts(tx, accData.accounts)
    await upsertCategories(tx, catData.categories)
    return added
  })

  // 3. Pull transactions per account — avoids depending on idAccount in the response
  //    (deployed backend strips idAccount via formatter; ?accountId filter works in all versions)
  const paged = new Map()
  for (const acc of accData.accounts) {
    const state = { seen: new Map(), moved: false, complete: false, byCursor: false, fresh }
    paged.set(String(acc.id), state)
    // Abort before the cleanup below if any page fails
    if (!(await readAccountRows(acc, state, cancelled))) return false
  }

  // 4. Ask about the rows no page listed, then read the balances as they are now, to tell
  //    whether the lists held still while being read
  if (cancelled()) return false
  const checked = await checkUnseen(paged, cancelled)
  if (!checked || cancelled()) return false
  const { data: accAfter, errorType: afterErr } = await callAPI('/api/accounts', { method: 'GET' })
  if (afterErr || !Array.isArray(accAfter?.accounts)) return false
  if (cancelled()) return false
  const before = new Map(accData.accounts.map(a => [String(a.id), Number(a.amount)]))
  const unsettled = await inTransaction(tx => writeBalances(tx, before, accAfter.accounts, paged, checked, startedAt))

  return { unsettled }
}

// ─── pushLocalOnly — uploads rows created without a session ──────────────────
// Runs on every full sync, not only at login, so rows that could not go up
// (no network, server error, email not verified yet) are tried again.
// Returns false when it had to stop early.

// A create the server already had (an earlier request landed but its response was lost)
// comes back with the values of that first request. Send the row as it is now, or the
// pull that follows would put the old values back. Returns false when the run must stop.
async function settleReplay(entity, localId, backendId) {
  const current = await updatePayload(entity, localId)
  if (!current) {
    // Deleted here meanwhile, or a transaction whose category is still on its way: no PATCH now.
    // One that is still here sends its values from the queue.
    await inTransaction(async (tx) => {
      if (!(await linkCreated(tx, entity, localId, backendId))) return
      if (!(await hasQueued(tx, entity, localId))) await queueIn(tx, entity, 'UPDATE', localId, await updatePayloadIn(tx, entity, localId))
      await tx.run(`UPDATE ${entityTable(entity)} SET syncStatus = 'pending' WHERE id = ?`, [localId])
    })
    return true
  }
  const [patchEndpoint, method] = resolveEndpoint(entity, 'UPDATE', {}, backendId)
  const patched = await callAPI(patchEndpoint, { method, body: JSON.stringify(current.body) })
  const patchOutcome = classify(patched)
  await inTransaction(async (tx) => {
    if (patchOutcome === 'ok') return settleCreated(tx, entity, localId, backendId, current.version)
    const row = await linkCreated(tx, entity, localId, backendId)
    if (!row) return
    if (patchOutcome === 'rejected') {
      await tx.run(`UPDATE ${entityTable(entity)} SET syncStatus = 'failed' WHERE id = ?`, [localId])
      reportFailed(entity, 'UPDATE', patched)
      return
    }
    if (!(await hasQueued(tx, entity, localId))) await queueIn(tx, entity, 'UPDATE', localId, await updatePayloadIn(tx, entity, localId))
    await tx.run(`UPDATE ${entityTable(entity)} SET syncStatus = 'pending' WHERE id = ?`, [localId])
  })
  return patchOutcome === 'ok' || patchOutcome === 'rejected' || patchOutcome === 'later'
}

// `version`: the row's localVersion when `body` was read from it
async function pushRow(entity, localId, endpoint, body, version) {
  if ((await markCreateSent(entity, [localId])).length === 0) return true // deleted meanwhile
  const res = await callAPI(endpoint, {
    method: 'POST',
    body: JSON.stringify({ ...body, clientId: localId }),
  })
  const outcome = classify(res)
  if (outcome === 'ok') {
    const backendId = responseId(res.data)
    if (!backendId) return true
    // A 200 is a replay (a 201 is a new row)
    if (res.status === 200) return settleReplay(entity, localId, backendId)
    await inTransaction(tx => settleCreated(tx, entity, localId, backendId, version))
    return true
  }
  // Refused for its plan alone: sent again without it
  if (outcome === 'rejected' && entity === 'transaction' && isPlanRefusal(res) &&
      (await dropRefusedPlan(localId, body, false, res.errorCode))) {
    const again = await transactionPayload(localId, true)
    return again ? pushRow(entity, localId, endpoint, again.body, again.version) : true
  }
  if (outcome === 'rejected') {
    await markFailed(entity, localId, 'CREATE', res)
    return true
  }
  // 'later' (5xx) moves on to the next row; 'stop' ends this run
  return outcome === 'later'
}

// ─── Transactions go up in batches ────────────────────────────────────────────
// POST /api/transactions/batch takes up to 200 rows and answers each one: created,
// existing (that clientId was already on the server: nothing changes, so a batch can be
// sent again safely) or rejected. One request per 200 rows instead of one per row.

const BATCH_SIZE = 200
// Set when the server has no batch route (404, an API from before it): one POST per row
let batchUnsupported = false

// Whether the server's copy of a transaction matches what the device would send
function sameTransaction(remote, body) {
  return (
    remote.type === body.type &&
    Number(remote.amount) === Number(body.amount) &&
    String(remote.date).slice(0, 10) === body.date &&
    (remote.description ?? null) === (body.description ?? null) &&
    (remote.idAccount ?? null) === body.idAccount &&
    (remote.idCustomCategory ?? remote.customCategory?.id ?? null) === (body.idCustomCategory ?? null) &&
    (remote.idGlobalCategory ?? remote.globalCategory?.id ?? null) === (body.idGlobalCategory ?? null) &&
    samePlan(remote, body)
  )
}

// The plan as sent and as stored, when both carry it (an older API sends none; a body without one
// leaves the server's as it is)
function samePlan(remote, body) {
  if (!('installments' in body)) return true
  const there = remotePlan(remote)
  if (!there) return true
  return (there.installments ?? null) === (body.installments ?? null) &&
    (there.installmentAmount ?? null) === (body.installmentAmount ?? null) &&
    (there.installmentsSettledAt ?? null) === (body.installmentsSettledAt ?? null)
}

// One by one, as before the batch route existed. Returns false when the run must stop.
async function pushTransactionsOneByOne(rows) {
  for (const { id, body, version } of rows) {
    const ok = await pushRow('transaction', id, '/api/transactions', body, version)
    if (!ok) return false
  }
  return true
}

// Returns false when the run must stop (no network, 5xx, session or email problem):
// whatever did not get an answer stays 'local' for the next sync.
async function pushBatch(batch, rejectedCodes) {
  const kept = new Set(await markCreateSent('transaction', batch.map(r => r.id)))
  const rows = batch.filter(r => kept.has(r.id)) // deleted meanwhile: not sent
  if (rows.length === 0) return true
  const res = await callAPI('/api/transactions/batch', {
    method: 'POST',
    body: JSON.stringify({ transactions: rows.map(({ id, body }) => ({ ...body, clientId: id })) }),
  })
  if (res.errorType === ErrorType.CLIENT && res.status === 404) {
    batchUnsupported = true
    return pushTransactionsOneByOne(rows)
  }
  const outcome = classify(res)
  if (outcome === 'stop' || outcome === 'later') return false
  if (outcome === 'rejected' || !Array.isArray(res.data?.results)) {
    // The batch as a whole was refused (too large, malformed): send its rows one by one
    return pushTransactionsOneByOne(rows)
  }

  const byId = new Map(rows.map(row => [row.id, row]))
  const replays = []
  const planRefused = []
  await inTransaction(async (tx) => {
    for (const [i, result] of res.data.results.entries()) {
      // Results come in the order sent; clientId is null only for an invalid one
      const row = byId.get(result.clientId) ?? rows[i]
      if (!row) continue
      if (result.status === 'rejected' && PLAN_CODES.has(result.code) && row.body.installments != null) {
        // Refused for its plan alone: sent again on its own, without it (below)
        planRefused.push({ row, code: result.code })
      } else if (result.status === 'rejected') {
        await tx.run("UPDATE transactions SET syncStatus = 'failed' WHERE id = ?", [row.id])
        rejectedCodes.push(result.code ?? null)
      } else if (result.transaction?.id) {
        if (result.status === 'existing' && !sameTransaction(result.transaction, row.body)) {
          replays.push({ row, backendId: result.transaction.id })
        } else {
          // Edited or deleted here while the batch was on its way: settleCreated sends that too
          await settleCreated(tx, 'transaction', row.id, result.transaction.id, row.version)
        }
      }
    }
  })
  for (const { row, backendId } of replays) {
    if (!(await settleReplay('transaction', row.id, backendId))) return false
  }
  for (const { row, code } of planRefused) {
    if (!(await dropRefusedPlan(row.id, row.body, false, code))) continue
    const again = await transactionPayload(row.id, true)
    if (again && !(await pushRow('transaction', row.id, '/api/transactions', again.body, again.version))) return false
  }
  return true
}

async function pushLocalTransactions(cancelled) {
  const localTransactions = await querySQL(
    "SELECT id FROM transactions WHERE syncStatus = 'local' ORDER BY date ASC, id ASC"
  )
  // The codes of the rows the batch route refused in this run: one report for all of them
  const rejectedCodes = []
  let rows = []
  const flush = async () => {
    const batch = rows
    rows = []
    if (batch.length === 0) return true
    return batchUnsupported ? pushTransactionsOneByOne(batch) : pushBatch(batch, rejectedCodes)
  }
  try {
    for (const tx of localTransactions) {
      const payload = await transactionPayload(tx.id, true)
      if (!payload) continue // its account is not on the server yet
      rows.push({ id: tx.id, body: payload.body, version: payload.version })
      if (rows.length === BATCH_SIZE) {
        if (cancelled() || !(await flush())) return false
      }
    }
    if (cancelled()) return false
    return await flush()
  } finally {
    reportBatchRejected(rejectedCodes)
  }
}

// One event for every row the batch route refused in a sync: how many, and the codes among them
// (the most frequent one groups the issue)
export function reportBatchRejected(codes) {
  if (codes.length === 0) return
  const counts = new Map()
  for (const code of codes) counts.set(code ?? 'none', (counts.get(code ?? 'none') ?? 0) + 1)
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
  reportSyncFailed({
    entity: 'transaction',
    operation: 'CREATE',
    errorType: 'BATCH_REJECTED',
    code: sorted[0][0],
    rows: codes.length,
    codes: sorted.map(([code]) => code).join(','),
  })
}

// Accounts and categories are few: one request each
async function pushLocalOnly(cancelled = () => false) {
  const localAccounts = await querySQL("SELECT * FROM accounts WHERE syncStatus = 'local'")
  for (const acc of localAccounts) {
    if (cancelled()) return false
    // The local balance already includes this account's transactions, and the server adds
    // each one again as it is uploaded. Send the balance from before them.
    const txs = await querySQL('SELECT type, amount FROM transactions WHERE accountId = ?', [acc.id])
    const opening = round2(Number(acc.amount) - txs.reduce((sum, tx) => sum + txDelta(tx), 0))
    const ok = await pushRow('account', acc.id, '/api/accounts', {
      ...accountBody(acc), amount: opening,
    }, Number(acc.localVersion ?? 0))
    if (!ok) return false
  }

  const localCategories = await querySQL("SELECT * FROM custom_categories WHERE syncStatus = 'local'")
  for (const cat of localCategories) {
    if (cancelled()) return false
    const ok = await pushRow('customCategory', cat.id, '/api/categories/custom', {
      name: cat.name, type: cat.type, icon: cat.icon, color: cat.color ?? null,
    }, Number(cat.localVersion ?? 0))
    if (!ok) return false
  }

  return pushLocalTransactions(cancelled)
}

// ─── syncAll — the full sync ──────────────────────────────────────────────────
// Uploads first (queued changes, then rows created without a session) and pulls
// last, so the balances that come down already include what just went up.
// Calls made while one is running share it.

let fullSyncInFlight = null

export function syncAll() {
  if (!fullSyncInFlight) {
    fullSyncInFlight = guarded(async (cancelled) => {
      setSyncing(true)
      try {
        const queued = await processQueueNow(cancelled)
        const mark = (await queryOneSQL('SELECT MAX(id) AS id FROM sync_queue'))?.id ?? 0
        const pushed = await pushLocalOnly(cancelled)
        // What was queued while the rows went up: an edit or a delete made while one was on its
        // way (settleCreated, linkCreated), or a save. Not what already failed in this run.
        if (pushed && !queued.stopped) await processQueueNow(cancelled, mark)
        if (cancelled()) return false
        const pulled = await pullFromBackend(cancelled)
        if (pulled) settleResync(pulled.unsettled)
        return pushed && !!pulled && !cancelled()
      } finally {
        setSyncing(false)
      }
    }).finally(() => {
      fullSyncInFlight = null
    })
  }
  return fullSyncInFlight
}

// A pull that could not work out a balance (the server changed while it was read) runs again
// soon, a few times in a row at most; the next one usually finds the lists still. Logging out
// or another account signing in (cancelSync) drops what is planned.
const RESYNC_DELAYS_MS = [3000, 15000, 60000]
let resyncs = 0
let resyncPlanned = false
let resyncTimer = (fn, ms) => setTimeout(fn, ms)

// Tests replace the timer to run the planned sync when they choose
export function setResyncTimer(timer) {
  resyncTimer = timer
}

function settleResync(unsettled) {
  if (unsettled === 0) {
    resyncs = 0
    return
  }
  if (resyncPlanned || resyncs >= RESYNC_DELAYS_MS.length) return
  resyncPlanned = true
  const started = generation
  resyncTimer(() => {
    resyncPlanned = false
    if (started === generation) void syncAll().catch(() => {})
  }, RESYNC_DELAYS_MS[resyncs++])
}

// Runs on login: uploads what was created without a session, then pulls the account.
export const initialSync = syncAll

// ─── Retry ────────────────────────────────────────────────────────────────────
// Sends one row again: a rejected create goes back to 'local' so pushLocalOnly
// uploads it; a rejected change to an uploaded row is queued again with its
// current values. Then runs a full sync.

async function resetFailed(entity, localId) {
  const row = await queryOneSQL(`SELECT backendId, syncStatus FROM ${entityTable(entity)} WHERE id = ?`, [localId])
  if (row?.syncStatus !== 'failed') return
  await runSQL('DELETE FROM sync_queue WHERE entity = ? AND localId = ?', [entity, localId])
  if (row.backendId) {
    await enqueue(entity, 'UPDATE', localId, await updateBody(entity, localId))
    await setStatus(entity, localId, 'pending')
  } else {
    await setStatus(entity, localId, 'local')
  }
}

export async function retryItem(entity, localId) {
  const table = entityTable(entity)
  const row = await queryOneSQL(`SELECT * FROM ${table} WHERE id = ?`, [localId])
  if (!row) return false

  // A transaction cannot go up before its account, and only the transaction screen has a
  // Retry button, so retrying a transaction also retries an account or custom category
  // the server rejected.
  if (entity === 'transaction') {
    await resetFailed('account', row.accountId)
    if (row.customCategoryId) await resetFailed('customCategory', row.customCategoryId)
  }
  await resetFailed(entity, localId)

  const ok = await syncAll()
  const after = await queryOneSQL(`SELECT syncStatus FROM ${table} WHERE id = ?`, [localId])
  return ok && after?.syncStatus === 'synced'
}

// ─── Before logging out ───────────────────────────────────────────────────────

// How many records have a change the server does not have yet: rows not synced, plus synced
// Whether this device has rows that reached the cloud once (they have a backendId): the account's
// backup has data even if the plan never had Pro (accounts from before plans were charged).
export async function hasCloudCopies() {
  const row = await queryOneSQL(
    `SELECT EXISTS(SELECT 1 FROM accounts WHERE backendId IS NOT NULL)
         OR EXISTS(SELECT 1 FROM transactions WHERE backendId IS NOT NULL)
         OR EXISTS(SELECT 1 FROM custom_categories WHERE backendId IS NOT NULL) AS found`
  )
  return !!row?.found
}

// (or deleted) rows with something queued, plus rows deleted before their create was answered
// (a tombstone: the server may still have them). A record counts once, however many of its
// changes wait: a pending row with a queued edit is one change for the user, not two.
export async function countUnsynced() {
  const row = await queryOneSQL(
    `SELECT
       (SELECT COUNT(*) FROM transactions WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM accounts WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM custom_categories WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM (SELECT DISTINCT entity, localId FROM sync_queue) q
        WHERE NOT EXISTS (SELECT 1 FROM transactions t WHERE q.entity = 'transaction' AND t.id = q.localId AND t.syncStatus != 'synced')
          AND NOT EXISTS (SELECT 1 FROM accounts a WHERE q.entity = 'account' AND a.id = q.localId AND a.syncStatus != 'synced')
          AND NOT EXISTS (SELECT 1 FROM custom_categories c WHERE q.entity = 'customCategory' AND c.id = q.localId AND c.syncStatus != 'synced')
       ) +
       (SELECT COUNT(*) FROM sync_tombstones b
        WHERE NOT EXISTS (SELECT 1 FROM sync_queue q WHERE q.entity = b.entity AND q.localId = b.localId)
       ) AS n`
  )
  return row?.n ?? 0
}

// Logging out: the data lives in the cloud, so the device keeps none of it.
// A sync still running stops first (at its next request), so no upload or page is cut in half.
export async function wipeLocalData() {
  cancelSync()
  setPaused(false)
  await exclusive(async () => {
    await runSQL('DELETE FROM sync_queue')
    await runSQL('DELETE FROM sync_tombstones')
    await runSQL('DELETE FROM transactions')
    await runSQL('DELETE FROM custom_categories')
    await runSQL('DELETE FROM accounts')
    await runSQL('DELETE FROM pending_payments')
  })
  // Apple Pay payments not yet imported, and the account names the Shortcuts action matches with
  clearCapture()
}

// ─── Another account signs in on this device ─────────────────────────────────
// What it finds of the previous account is in two kinds. Rows that reached the cloud (they have a
// backendId) are still there under that account: they leave the device. Rows that never went up
// (no backendId: made without a session, saved without Pro, rejected, or offline) exist nowhere
// else, so they are never deleted without asking (authContext.startSession asks).

// What never went up, by kind. Transactions are what the prompt names; accounts and categories
// only when there is no transaction.
export async function countNeverUploaded() {
  const row = await queryOneSQL(
    `SELECT
       (SELECT COUNT(*) FROM transactions WHERE backendId IS NULL) AS transactions,
       (SELECT COUNT(*) FROM accounts WHERE backendId IS NULL) AS accounts,
       (SELECT COUNT(*) FROM custom_categories WHERE backendId IS NULL) AS categories`
  )
  return { transactions: row?.transactions ?? 0, accounts: row?.accounts ?? 0, categories: row?.categories ?? 0 }
}

// Turns what never went up into rows made without a session, which pushLocalOnly uploads to the
// account signing in, with what they need to go up whole: their account and custom category, and
// the other half of a transfer, even when those reached the previous account's cloud (they go up
// as copies; the balance stays as the user saw it). A row the server may already know by its id
// (it had a backendId, or its create went out with no answer) gets a new one: the server keeps
// each clientId once, for whichever account sent it first.
async function keepNeverUploaded(tx) {
  // The other half of a transfer goes with its half. A copy is marked createSent = 1: the server
  // knows its id, so it gets a new one below.
  await tx.run(
    `UPDATE transactions SET backendId = NULL, createSent = 1
     WHERE backendId IS NOT NULL AND transferId IN
       (SELECT transferId FROM transactions WHERE backendId IS NULL AND transferId IS NOT NULL)`
  )
  await tx.run(
    `UPDATE accounts SET backendId = NULL, createSent = 1
     WHERE backendId IS NOT NULL AND id IN (SELECT accountId FROM transactions WHERE backendId IS NULL)`
  )
  await tx.run(
    `UPDATE custom_categories SET backendId = NULL, createSent = 1
     WHERE backendId IS NOT NULL AND id IN
       (SELECT customCategoryId FROM transactions WHERE backendId IS NULL AND customCategoryId IS NOT NULL)`
  )
  // From here on every row to keep has no backendId. Those the server may know by id get a new one.
  for (const { id } of await tx.query('SELECT id FROM accounts WHERE backendId IS NULL AND createSent = 1')) {
    const fresh = generateId()
    await tx.run('UPDATE accounts SET id = ? WHERE id = ?', [fresh, id])
    await tx.run('UPDATE transactions SET accountId = ? WHERE accountId = ?', [fresh, id])
  }
  for (const { id } of await tx.query('SELECT id FROM custom_categories WHERE backendId IS NULL AND createSent = 1')) {
    const fresh = generateId()
    await tx.run('UPDATE custom_categories SET id = ? WHERE id = ?', [fresh, id])
    await tx.run('UPDATE transactions SET customCategoryId = ? WHERE customCategoryId = ?', [fresh, id])
  }
  for (const { id } of await tx.query('SELECT id FROM transactions WHERE backendId IS NULL AND createSent = 1')) {
    await tx.run('UPDATE transactions SET id = ? WHERE id = ?', [generateId(), id])
  }
  for (const table of ['accounts', 'transactions', 'custom_categories']) {
    await tx.run(`UPDATE ${table} SET syncStatus = 'local', createSent = 0 WHERE backendId IS NULL`)
  }
}

// Clears the previous account's data for the one signing in. `neverUploaded`: 'keep' moves what
// never went up to the new account (keepNeverUploaded); 'discard' deletes it too, only once the
// user chose that. What reached the cloud always goes.
export async function dropOtherAccountData(neverUploaded = 'keep') {
  cancelSync()
  await exclusive(() => inTransaction(async (tx) => {
    if (neverUploaded === 'keep') await keepNeverUploaded(tx)
    const gone = neverUploaded === 'keep' ? 'WHERE backendId IS NOT NULL' : ''
    await tx.run('DELETE FROM sync_queue')
    await tx.run('DELETE FROM sync_tombstones')
    await tx.run(`DELETE FROM transactions ${gone}`)
    await tx.run(`DELETE FROM accounts ${gone}`)
    await tx.run(`DELETE FROM custom_categories ${gone}`)
    await tx.run('UPDATE transactions SET customCategoryId = NULL WHERE customCategoryId NOT IN (SELECT id FROM custom_categories)')
  }))
}

// What signing in does with the previous account's data. `ask(counts)` is called only when
// something never went up, and answers 'keep', 'discard', or null to stay out. Returns false when
// the user chose to stay out: then nothing on the device changed.
export async function switchAccountData(ask) {
  // Unreadable (it never is in practice): keep it, which loses nothing
  const counts = await countNeverUploaded().catch(() => null)
  const found = !!counts && counts.transactions + counts.accounts + counts.categories > 0
  const choice = found ? await ask(counts) : 'keep'
  if (choice !== 'keep' && choice !== 'discard') return false
  await dropOtherAccountData(choice)
  return true
}

// ─── Sending changes right away (after each save) ─────────────────────────────
// The change is already staged (stageChange). This sends the queue in order up to and past it, so
// nothing goes ahead of what was staged before it (an account's DELETE after a move out of it).
// It runs in the sync chain, so it never overlaps a pull: an upload still on its way while the
// pull reads the balances would make them disagree with the rows it saw. The app doesn't wait
// for it: a save ends when it is in SQLite. Returns the error to show for these rows, or null.

const ERROR_RANK = [ErrorType.NETWORK, ErrorType.CLIENT, ErrorType.SESSION_EXPIRED]
const worse = (a, b) => (ERROR_RANK.indexOf(b) > ERROR_RANK.indexOf(a) ? b : a)

export async function pushChanges(entity, localIds, isOnline) {
  if (localIds.length === 0) return null
  const queuedFor = ids => querySQL(
    `SELECT DISTINCT localId FROM sync_queue WHERE entity = ? AND localId IN (${placeholders(ids)})`,
    [entity, ...ids]
  )
  if ((await queuedFor(localIds)).length === 0) {
    // Nothing to send now: a row made without a session (or rejected) goes up with the next sync
    const local = await queryOneSQL(
      `SELECT 1 AS n FROM ${entityTable(entity)} WHERE syncStatus = 'local' AND id IN (${placeholders(localIds)}) LIMIT 1`,
      localIds
    )
    // While paused nothing reaches the cloud, whatever the change was (a delete of a row that
    // never went up leaves nothing queued): never "synced"
    if (paused) return SYNC_PAUSED
    return local ? ErrorType.NETWORK : null
  }
  // Without a plan the server would refuse it: it waits on the device, as the rest does
  if (paused) return SYNC_PAUSED
  if (!isOnline) return ErrorType.NETWORK

  // A full sync is running or about to: the change goes up right after it, so the server doesn't
  // change while the pull reads it in several requests. It is saved, so the screen says so.
  if (fullSyncInFlight) {
    void processQueue().catch(() => {})
    return null
  }

  return guarded(async (cancelled) => {
    const { results, stopped } = await processQueueNow(cancelled)
    const left = new Set((await queuedFor(localIds)).map(r => r.localId))
    let error = null
    for (const id of localIds) {
      const result = results.get(`${entity}:${id}`)
      if (result?.outcome === 'rejected') error = worse(error, ErrorType.CLIENT)
      if (!left.has(id)) continue
      // Still queued: no network, a 5xx, waiting for its create or account, or the run stopped
      const expired = (result ?? stopped)?.res?.errorType === ErrorType.SESSION_EXPIRED
      error = worse(error, expired ? ErrorType.SESSION_EXPIRED : ErrorType.NETWORK)
    }
    // Refused for the plan on the way (a 402 just paused sync): saved here, nothing to report
    return paused && error === ErrorType.NETWORK ? SYNC_PAUSED : error
  })
}

export function pushChange(entity, localId, isOnline) {
  return pushChanges(entity, [localId], isOnline)
}
