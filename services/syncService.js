import { runSQL, querySQL, queryOneSQL, inTransaction } from './db'
import { callAPI, ErrorType } from './apiService'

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

async function setStatus(entity, localId, status) {
  await runSQL(`UPDATE ${entityTable(entity)} SET syncStatus = ? WHERE id = ?`, [status, localId])
}

async function markFailed(entity, localId) {
  await setStatus(entity, localId, 'failed')
}

async function markSynced(entity, localId, backendId) {
  const table = entityTable(entity)
  await runSQL(
    `UPDATE ${table} SET syncStatus = 'synced', backendId = ? WHERE id = ?`,
    [backendId, localId]
  )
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

// What to do after a failed request. A 401, a 429, an expired session or a 403 for an
// unverified email means every request will fail for now, so stop and try again on the
// next sync instead of marking rows as failed. Any other 403 ('Forbidden': the row
// belongs to someone else) is about that one row and must not hold up the rest.
function classify({ errorType, status, errorMessage }) {
  if (errorType === null) return 'ok'
  if (errorType === ErrorType.NETWORK || errorType === ErrorType.SESSION_EXPIRED) return 'stop'
  if (errorType === ErrorType.SERVER) return 'later'
  if (status === 401 || status === 429) return 'stop'
  if (status === 403 && errorMessage === 'Email not verified') return 'stop'
  return 'rejected'
}

// ─── Request bodies built from the local row ─────────────────────────────────
// Built when the request is sent, not when it was queued, so a transaction
// queued before its account reached the server still gets the account's backendId.
// Returns null while the account (or custom category) still waits to be uploaded.

async function transactionBody(localId) {
  const tx = await queryOneSQL('SELECT * FROM transactions WHERE id = ?', [localId])
  if (!tx) return null
  const acc = await queryOneSQL('SELECT backendId FROM accounts WHERE id = ?', [tx.accountId])
  if (!acc?.backendId) return null

  let idCustomCategory = null
  if (tx.customCategoryId) {
    const cat = await queryOneSQL('SELECT backendId, syncStatus FROM custom_categories WHERE id = ?', [tx.customCategoryId])
    // Wait for a category that is still on its way; a rejected or missing one is dropped
    if (cat && !cat.backendId && cat.syncStatus !== 'failed') return null
    idCustomCategory = cat?.backendId ?? null
  }

  return {
    type: tx.type,
    amount: Number(tx.amount),
    date: tx.date,
    description: tx.description ?? null,
    idAccount: acc.backendId,
    idCustomCategory,
    idGlobalCategory: tx.globalCategoryId ?? null,
  }
}

async function updateBody(entity, localId) {
  if (entity === 'transaction') return {}
  const row = await queryOneSQL(`SELECT * FROM ${entityTable(entity)} WHERE id = ?`, [localId])
  if (!row) return null
  if (entity === 'account') return { name: row.name, icon: row.icon, isCC: !!row.isCC }
  return { name: row.name, type: row.type, icon: row.icon }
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
}

function guarded(task) {
  return exclusive(() => {
    const started = generation
    return task(() => started !== generation)
  })
}

// Whether a full sync is running, for the "Syncing…" indicator
let syncing = false
const syncingListeners = new Set()

export const isSyncing = () => syncing

export function onSyncingChange(listener) {
  syncingListeners.add(listener)
  return () => syncingListeners.delete(listener)
}

function setSyncing(value) {
  if (syncing === value) return
  syncing = value
  syncingListeners.forEach(listener => listener(value))
}

// ─── processQueue — uploads changes made with a session ───────────────────────

async function processQueueNow(cancelled = () => false) {
  const items = await querySQL(
    'SELECT * FROM sync_queue ORDER BY createdAt ASC, id ASC'
  )

  for (const item of items) {
    if (cancelled()) return
    const payload = JSON.parse(item.payload)
    const table = entityTable(item.entity)
    const row = await queryOneSQL(`SELECT * FROM ${table} WHERE id = ?`, [item.localId])
    // A queued DELETE keeps the backendId in its payload: the local row is already gone
    const backendId = row?.backendId ?? payload.backendId ?? null

    if (item.operation === 'CREATE') {
      // Deleted before it was uploaded, or already uploaded (a retry or pushLocalOnly got there first)
      if (!row || row.backendId) {
        await dequeue(item.id)
        continue
      }
    } else if (!backendId) {
      // Never reached the server and is gone now: nothing to tell it
      if (!row) {
        await dequeue(item.id)
        continue
      }
      // Waits for its CREATE
      continue
    }

    let body
    if (item.operation === 'DELETE') {
      body = undefined
    } else if (item.entity === 'transaction') {
      body = await transactionBody(item.localId)
      if (!body) continue // its account is not on the server yet
    } else {
      body = { ...payload }
      delete body.backendId
    }
    if (item.operation === 'CREATE') body = { ...body, clientId: item.localId }

    const [endpoint, method] = resolveEndpoint(item.entity, item.operation, payload, backendId)
    const res = await callAPI(endpoint, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    // Deleting something the server no longer has is done
    if (item.operation === 'DELETE' && res.status === 404) {
      await dequeue(item.id)
      continue
    }

    const outcome = classify(res)
    if (outcome === 'stop') break
    if (outcome === 'later') continue
    if (outcome === 'rejected') {
      if (row) await markFailed(item.entity, item.localId)
      await dequeue(item.id)
      continue
    }

    if (row) await markSynced(item.entity, item.localId, responseId(res.data) ?? backendId)
    await dequeue(item.id)
  }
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
// until it ends (syncOne), so the server doesn't change under the pull because of this device.
// What the pull still has to respect, page by page:
//   - a row with a change of its own waiting to go up (pullAction): its values stay;
//   - a row deleted here whose DELETE waits in the queue: it does not come back;
//   - an account deleted here meanwhile: its pages are skipped (this connection has no foreign
//     keys, so nothing else would stop rows pointing to it).

// Rows per page. Servers from before 2026-12 cap a page at 100 rows whatever is asked,
// so a page of exactly 100 may not be the last one.
const TX_PAGE = 500
const OLD_TX_PAGE = 100

const TX_COLUMNS = `t.id, t.backendId, t.syncStatus, t.type, t.amount, t.date, t.description,
  t.accountId, t.globalCategoryId, t.customCategoryId,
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

async function upsertAccounts(tx, accounts) {
  const deleted = await queuedDeletes(tx, 'account')
  const remoteIds = []
  for (const acc of accounts) {
    remoteIds.push(String(acc.id))
    if (deleted.has(String(acc.id))) continue
    const local = await findLocalRow(tx, 'account', acc)
    if (!local) {
      // The balance is set again once its transactions are down (writeBalances)
      await tx.run(
        'INSERT INTO accounts (id, backendId, name, icon, isCC, amount, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [generateId(), acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, acc.amount, 'synced']
      )
      continue
    }
    const same = local.name === acc.name && local.icon === acc.icon && !!local.isCC === !!acc.isCC
    if (pullAction(local, same) === 'overwrite') {
      await tx.run(
        `UPDATE accounts SET backendId = ?, name = ?, icon = ?, isCC = ?, syncStatus = 'synced' WHERE id = ?`,
        [acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, local.id]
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
}

async function upsertCategories(tx, categories) {
  const deleted = await queuedDeletes(tx, 'customCategory')
  const remoteIds = []
  for (const cat of categories) {
    remoteIds.push(String(cat.id))
    if (deleted.has(String(cat.id))) continue
    const local = await findLocalRow(tx, 'customCategory', cat)
    if (!local) {
      await tx.run(
        'INSERT INTO custom_categories (id, backendId, name, type, icon, syncStatus) VALUES (?, ?, ?, ?, ?, ?)',
        [generateId(), cat.id, cat.name, cat.type, cat.icon, 'synced']
      )
      continue
    }
    const same = local.name === cat.name && local.type === cat.type && local.icon === cat.icon
    if (pullAction(local, same) === 'overwrite') {
      await tx.run(
        `UPDATE custom_categories SET backendId = ?, name = ?, type = ?, icon = ?, syncStatus = 'synced' WHERE id = ?`,
        [cat.id, cat.name, cat.type, cat.icon, local.id]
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

// Writes one page of an account's transactions. `seen` collects, per backendId, what each
// server row adds to the balance; `state.moved` notes that the list moved while it was being
// read (a row came twice). Returns false when the account is gone from the device.
async function writeTransactionPage(tx, acc, txList, seen, state) {
  const accRow = await tx.queryOne('SELECT id FROM accounts WHERE backendId = ?', [acc.id])
  if (!accRow) return false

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
    }

    // Two local rows for one server row (from before this check existed): keep the one with a
    // change of its own, drop the rest. The balances are worked out again at the end.
    const matches = byBackendId.get(key) ?? []
    let local = matches.find(r => r.queued || r.syncStatus !== 'synced') ?? matches[0] ?? null
    if (matches.length > 1) await deleteIds(tx, 'transaction', matches.filter(r => r !== local).map(r => r.id))
    if (!local && remote.clientId) local = byClientId.get(remote.clientId) ?? null

    if (!local) {
      await tx.run(
        `INSERT INTO transactions
           (id, backendId, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
        [generateId(), remote.id, values.type, values.amount, values.date, values.description,
         values.accountId, values.globalCategoryId, values.customCategoryId]
      )
      continue
    }
    const same = Object.entries(values).every(([k, v]) =>
      k === 'amount' ? Number(local.amount) === v : (local[k] ?? null) === v)
    if (pullAction(local, same) === 'overwrite') {
      await tx.run(
        `UPDATE transactions
         SET backendId = ?, type = ?, amount = ?, date = ?, description = ?,
             accountId = ?, globalCategoryId = ?, customCategoryId = ?, syncStatus = 'synced'
         WHERE id = ?`,
        [remote.id, values.type, values.amount, values.date, values.description,
         values.accountId, values.globalCategoryId, values.customCategoryId, local.id]
      )
    } else if (!local.backendId) {
      await tx.run('UPDATE transactions SET backendId = ? WHERE id = ?', [remote.id, local.id])
    }
  }
  return true
}

// After every page: drop the rows deleted on another device, and set each balance.
//
// The balance is worked out from the rows, never added to what is there, so it can't count a
// row twice whenever the user saves: the server's balance, minus what the server's rows add,
// plus what the device's rows add. Rows the server doesn't have yet, local edits and deletes
// waiting in the queue all count as they are on the device.
//
// Pages are read by offset, so a row deleted or moved on the server while they were being read
// shifts the rest and one row is never seen. Deleting what was not seen is only safe when the
// list held still: the balance didn't change and no row came twice. Otherwise the cleanup
// waits for the next sync (no request gives a count or a stable cursor).
async function writeBalances(tx, before, after, paged) {
  for (const acc of after) {
    const state = paged.get(String(acc.id))
    if (!state?.complete) continue
    const accRow = await tx.queryOne('SELECT id FROM accounts WHERE backendId = ?', [acc.id])
    if (!accRow) continue

    const stable = !state.moved && before.get(String(acc.id)) === Number(acc.amount)
    if (stable) {
      const synced = await tx.query(
        `SELECT id, backendId FROM transactions
         WHERE accountId = ? AND syncStatus = 'synced' AND backendId IS NOT NULL
           AND id NOT IN (SELECT localId FROM sync_queue WHERE entity = 'transaction')`,
        [accRow.id]
      )
      const gone = synced.filter(r => !state.seen.has(String(r.backendId))).map(r => r.id)
      if (gone.length > 0) await deleteIds(tx, 'transaction', gone)
    }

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
}

async function pullFromBackend(cancelled = () => false) {

  // 1. Pull accounts
  const { data: accData, errorType: accErr } = await callAPI('/api/accounts', { method: 'GET' })
  if (accErr || !Array.isArray(accData?.accounts)) return false

  // 2. Fetch custom categories before writing anything, so a failure here
  //    also leaves local data untouched
  const { data: catData, errorType: catErr } = await callAPI('/api/categories/custom', { method: 'GET' })
  if (catErr || !Array.isArray(catData?.categories)) return false
  if (cancelled()) return false

  await inTransaction(async (tx) => {
    await upsertAccounts(tx, accData.accounts)
    await upsertCategories(tx, catData.categories)
  })

  // 3. Pull transactions per account — avoids depending on idAccount in the response
  //    (deployed backend strips idAccount via formatter; ?accountId filter works in all versions)
  const paged = new Map()
  for (const acc of accData.accounts) {
    const state = { seen: new Map(), moved: false, complete: false }
    paged.set(String(acc.id), state)
    let page = 0
    while (true) {
      if (cancelled()) return false
      const { data: txData, errorType: txErr } = await callAPI(
        `/api/transactions?accountId=${acc.id}&page=${page}&limit=${TX_PAGE}`,
        { method: 'GET' }
      )
      // Abort before the cleanup below if any page fails
      if (txErr || !Array.isArray(txData?.transactions)) return false
      const txList = txData.transactions

      const kept = await inTransaction(tx => writeTransactionPage(tx, acc, txList, state.seen, state))
      if (!kept) break // deleted here meanwhile (or a DELETE waits for it)

      const full = txList.length === TX_PAGE || txList.length === OLD_TX_PAGE
      if (!full) {
        state.complete = true
        break
      }
      page++
    }
  }

  // 4. The balances as they are now, to tell whether the lists held still while being read
  if (cancelled()) return false
  const { data: accAfter, errorType: afterErr } = await callAPI('/api/accounts', { method: 'GET' })
  if (afterErr || !Array.isArray(accAfter?.accounts)) return false
  if (cancelled()) return false
  const before = new Map(accData.accounts.map(a => [String(a.id), Number(a.amount)]))
  await inTransaction(tx => writeBalances(tx, before, accAfter.accounts, paged))

  return true
}

// ─── pushLocalOnly — uploads rows created without a session ──────────────────
// Runs on every full sync, not only at login, so rows that could not go up
// (no network, server error, email not verified yet) are tried again.
// Returns false when it had to stop early.

// A create the server already had (an earlier request landed but its response was lost)
// comes back with the values of that first request. Send the row as it is now, or the
// pull that follows would put the old values back. Returns false when the run must stop.
async function settleReplay(entity, localId, backendId, body) {
  const patch = entity === 'transaction' ? body : await updateBody(entity, localId)
  const [patchEndpoint, method] = resolveEndpoint(entity, 'UPDATE', {}, backendId)
  const patched = await callAPI(patchEndpoint, { method, body: JSON.stringify(patch) })
  const patchOutcome = classify(patched)
  if (patchOutcome === 'ok') {
    await markSynced(entity, localId, backendId)
    return true
  }
  await runSQL('UPDATE ' + entityTable(entity) + ' SET backendId = ? WHERE id = ?', [backendId, localId])
  if (patchOutcome === 'rejected') {
    await markFailed(entity, localId)
    return true
  }
  await enqueue(entity, 'UPDATE', localId, patch)
  await setStatus(entity, localId, 'pending')
  return patchOutcome === 'later'
}

async function pushRow(entity, localId, endpoint, body) {
  const res = await callAPI(endpoint, {
    method: 'POST',
    body: JSON.stringify({ ...body, clientId: localId }),
  })
  const outcome = classify(res)
  if (outcome === 'ok') {
    const backendId = responseId(res.data)
    if (!backendId) return true
    // A 200 is a replay (a 201 is a new row)
    if (res.status === 200) return settleReplay(entity, localId, backendId, body)
    await markSynced(entity, localId, backendId)
    return true
  }
  if (outcome === 'rejected') {
    await markFailed(entity, localId)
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
    (remote.idGlobalCategory ?? remote.globalCategory?.id ?? null) === (body.idGlobalCategory ?? null)
  )
}

// One by one, as before the batch route existed. Returns false when the run must stop.
async function pushTransactionsOneByOne(rows) {
  for (const { id, body } of rows) {
    const ok = await pushRow('transaction', id, '/api/transactions', body)
    if (!ok) return false
  }
  return true
}

// Returns false when the run must stop (no network, 5xx, session or email problem):
// whatever did not get an answer stays 'local' for the next sync.
async function pushBatch(rows) {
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
  await inTransaction(async (tx) => {
    for (const [i, result] of res.data.results.entries()) {
      // Results come in the order sent; clientId is null only for an invalid one
      const row = byId.get(result.clientId) ?? rows[i]
      if (!row) continue
      if (result.status === 'rejected') {
        await tx.run("UPDATE transactions SET syncStatus = 'failed' WHERE id = ?", [row.id])
      } else if (result.transaction?.id) {
        if (result.status === 'existing' && !sameTransaction(result.transaction, row.body)) {
          replays.push({ row, backendId: result.transaction.id })
        } else {
          await tx.run("UPDATE transactions SET syncStatus = 'synced', backendId = ? WHERE id = ?", [result.transaction.id, row.id])
        }
      }
    }
  })
  for (const { row, backendId } of replays) {
    if (!(await settleReplay('transaction', row.id, backendId, row.body))) return false
  }
  return true
}

async function pushLocalTransactions(cancelled) {
  const localTransactions = await querySQL(
    "SELECT id FROM transactions WHERE syncStatus = 'local' ORDER BY date ASC, id ASC"
  )
  let rows = []
  const flush = async () => {
    const batch = rows
    rows = []
    if (batch.length === 0) return true
    return batchUnsupported ? pushTransactionsOneByOne(batch) : pushBatch(batch)
  }
  for (const tx of localTransactions) {
    const body = await transactionBody(tx.id)
    if (!body) continue // its account is not on the server yet
    rows.push({ id: tx.id, body })
    if (rows.length === BATCH_SIZE) {
      if (cancelled() || !(await flush())) return false
    }
  }
  if (cancelled()) return false
  return flush()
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
      name: acc.name, icon: acc.icon, isCC: !!acc.isCC, amount: opening,
    })
    if (!ok) return false
  }

  const localCategories = await querySQL("SELECT * FROM custom_categories WHERE syncStatus = 'local'")
  for (const cat of localCategories) {
    if (cancelled()) return false
    const ok = await pushRow('customCategory', cat.id, '/api/categories/custom', {
      name: cat.name, type: cat.type, icon: cat.icon,
    })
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
        await processQueueNow(cancelled)
        const pushed = await pushLocalOnly(cancelled)
        if (cancelled()) return false
        const pulled = await pullFromBackend(cancelled)
        return pushed && pulled && !cancelled()
      } finally {
        setSyncing(false)
      }
    }).finally(() => {
      fullSyncInFlight = null
    })
  }
  return fullSyncInFlight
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
// (or deleted) rows with something queued. A record counts once, however many of its changes
// wait: a pending row with a queued edit is one change for the user, not two.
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
       ) AS n`
  )
  return row?.n ?? 0
}

// Logging out: the data lives in the cloud, so the device keeps none of it.
// A sync still running stops first (at its next request), so no upload or page is cut in half.
export async function wipeLocalData() {
  cancelSync()
  await exclusive(async () => {
    await runSQL('DELETE FROM sync_queue')
    await runSQL('DELETE FROM transactions')
    await runSQL('DELETE FROM custom_categories')
    await runSQL('DELETE FROM accounts')
  })
}

// Another account logs in on this device: drop what belongs to the previous one
// (everything that was synced or waiting to sync) and keep rows created without
// a session, which pushLocalOnly then uploads to the new account.
export async function dropOtherAccountData() {
  cancelSync()
  await exclusive(async () => {
    await runSQL('DELETE FROM sync_queue')
    await runSQL("DELETE FROM accounts WHERE syncStatus != 'local'")
    await runSQL("DELETE FROM transactions WHERE syncStatus != 'local'")
    await runSQL("DELETE FROM custom_categories WHERE syncStatus != 'local'")
    await runSQL('UPDATE transactions SET customCategoryId = NULL WHERE customCategoryId NOT IN (SELECT id FROM custom_categories)')
  })
}

// ─── Sync a single operation (called after each CRUD action) ──────────────────

export async function syncOne(entity, operation, localId, payload, isOnline) {
  const table = entityTable(entity)
  const row = await queryOneSQL(`SELECT backendId, syncStatus FROM ${table} WHERE id = ?`, [localId])
  const backendId = row?.backendId

  // A row that never reached the server can just be deleted locally;
  // drop its queued create and edits so they are never sent.
  if (operation === 'DELETE' && !backendId) {
    await runSQL('DELETE FROM sync_queue WHERE entity = ? AND localId = ?', [entity, localId])
    return null
  }

  // A queued DELETE remembers the backendId, since the local row is deleted right after
  const queued = operation === 'DELETE' ? { backendId } : payload
  const queue = async () => {
    await enqueue(entity, operation, localId, queued)
    if (operation !== 'DELETE') await setStatus(entity, localId, 'pending')
  }

  if (operation === 'UPDATE' && !backendId) {
    if (row?.syncStatus === 'local' || row?.syncStatus === 'failed') {
      // No create is queued for it: pushLocalOnly uploads it with these new values
      await setStatus(entity, localId, 'local')
    } else {
      // Its create is queued; the edit follows it
      await queue()
    }
    return ErrorType.NETWORK
  }

  if (!isOnline) {
    await queue()
    return ErrorType.NETWORK
  }

  // A full sync is running: the change waits on the device and goes up right after it, so the
  // server doesn't change while the pull reads it in several requests (see pullFromBackend).
  // It is saved, so the screen reports it as saved.
  if (syncing) {
    await queue()
    void processQueue().catch(() => {})
    return null
  }

  const resolved = resolveEndpoint(entity, operation, payload, backendId)
  if (!resolved) return ErrorType.CLIENT

  // Transactions are sent with the ids the account and category have right now
  let body
  if (operation === 'DELETE') {
    body = undefined
  } else if (entity === 'transaction') {
    body = await transactionBody(localId)
    if (!body) {
      // Its account is still waiting to be uploaded
      await queue()
      return ErrorType.NETWORK
    }
  } else {
    body = payload
  }
  if (operation === 'CREATE') body = { ...body, clientId: localId }

  const [endpoint, method] = resolved
  const res = await callAPI(endpoint, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  const outcome = classify(res)
  if (outcome === 'ok' || (operation === 'DELETE' && res.status === 404)) {
    if (operation !== 'DELETE') await markSynced(entity, localId, responseId(res.data) ?? backendId)
    return null
  }
  if (outcome === 'rejected') {
    if (operation !== 'DELETE') await markFailed(entity, localId)
    return ErrorType.CLIENT
  }
  // No network, 5xx, expired session, 401/403/429: keep it for the next sync
  await queue()
  return res.errorType === ErrorType.SESSION_EXPIRED ? ErrorType.SESSION_EXPIRED : ErrorType.NETWORK
}
