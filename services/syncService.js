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
// reached the server but its response never came back.
function findLocalRow(table, remote, queryOne = queryOneSQL) {
  return queryOne(
    `SELECT id FROM ${table} WHERE backendId = ? OR (backendId IS NULL AND id = ?)`,
    [remote.id, remote.clientId ?? null]
  )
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
// cleanup steps below would delete every synced account and, through
// ON DELETE CASCADE, every transaction in it (including ones not yet uploaded).
//
// Each batch of writes (accounts and categories, then every page of transactions) is one
// SQLite transaction: thousands of rows land in seconds instead of minutes, and a run
// stopped between pages (cancelSync, a failed page) never leaves a page half written.

// Rows per page. Servers from before 2026-12 cap a page at 100 rows whatever is asked,
// so a page of exactly 100 may not be the last one.
const TX_PAGE = 500
const OLD_TX_PAGE = 100

// Deletes the given local ids, a chunk at a time (SQLite limits the parameters of one statement)
async function deleteIds(tx, table, ids) {
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    await tx.run(`DELETE FROM ${table} WHERE id IN (${chunk.map(() => '?').join(', ')})`, chunk)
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
    const remoteAccountIds = []
    for (const acc of accData.accounts) {
      remoteAccountIds.push(String(acc.id))
      const existing = await findLocalRow('accounts', acc, tx.queryOne)
      if (existing) {
        await tx.run(
          `UPDATE accounts SET backendId = ?, name = ?, icon = ?, isCC = ?, amount = ?, syncStatus = 'synced' WHERE id = ?`,
          [acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, acc.amount, existing.id]
        )
      } else {
        await tx.run(
          'INSERT INTO accounts (id, backendId, name, icon, isCC, amount, syncStatus) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [generateId(), acc.id, acc.name, acc.icon, acc.isCC ? 1 : 0, acc.amount, 'synced']
        )
      }
    }
    // Remove accounts deleted on another device, with their transactions (this connection
    // has no foreign keys, so ON DELETE CASCADE does not do it here)
    const placeholders = remoteAccountIds.map(() => '?').join(', ')
    const goneAccounts = remoteAccountIds.length > 0
      ? `SELECT id FROM accounts WHERE syncStatus = 'synced' AND backendId NOT IN (${placeholders})`
      : `SELECT id FROM accounts WHERE syncStatus = 'synced'`
    await tx.run(`DELETE FROM transactions WHERE accountId IN (${goneAccounts})`, remoteAccountIds)
    await tx.run(`DELETE FROM accounts WHERE id IN (${goneAccounts})`, remoteAccountIds)

    // Upsert custom categories
    const remoteCategoryIds = []
    for (const cat of catData.categories) {
      remoteCategoryIds.push(String(cat.id))
      const existing = await findLocalRow('custom_categories', cat, tx.queryOne)
      if (existing) {
        await tx.run(
          `UPDATE custom_categories SET backendId = ?, name = ?, type = ?, icon = ?, syncStatus = 'synced' WHERE id = ?`,
          [cat.id, cat.name, cat.type, cat.icon, existing.id]
        )
      } else {
        await tx.run(
          'INSERT INTO custom_categories (id, backendId, name, type, icon, syncStatus) VALUES (?, ?, ?, ?, ?, ?)',
          [generateId(), cat.id, cat.name, cat.type, cat.icon, 'synced']
        )
      }
    }
    // Remove categories deleted on another device
    if (remoteCategoryIds.length > 0) {
      const placeholders = remoteCategoryIds.map(() => '?').join(', ')
      await tx.run(
        `DELETE FROM custom_categories WHERE syncStatus = 'synced' AND backendId NOT IN (${placeholders})`,
        remoteCategoryIds
      )
    } else {
      await tx.run(`DELETE FROM custom_categories WHERE syncStatus = 'synced'`)
    }
  })

  // Lookups for the transaction pages, read once instead of once per row
  const localCategoryByBackendId = new Map(
    (await querySQL('SELECT id, backendId FROM custom_categories WHERE backendId IS NOT NULL'))
      .map(r => [String(r.backendId), r.id])
  )
  const localTx = await querySQL('SELECT id, backendId FROM transactions')
  const localTxByBackendId = new Map()
  const unsentTxIds = new Set()
  for (const r of localTx) {
    if (r.backendId) localTxByBackendId.set(String(r.backendId), r.id)
    else unsentTxIds.add(r.id)
  }

  // 3. Pull transactions per account — avoids depending on idAccount in the response
  //    (deployed backend strips idAccount via formatter; ?accountId filter works in all versions)
  for (const acc of accData.accounts) {
    const accRow = await queryOneSQL('SELECT id FROM accounts WHERE backendId = ?', [acc.id])
    if (!accRow) continue

    const remoteTxIds = new Set()
    let page = 0
    while (true) {
      if (cancelled()) return false
      const { data: txData, errorType: txErr } = await callAPI(
        `/api/transactions?accountId=${acc.id}&page=${page}&limit=${TX_PAGE}`,
        { method: 'GET' }
      )
      // Abort before the per-account cleanup below if any page fails
      if (txErr || !Array.isArray(txData?.transactions)) return false
      const txList = txData.transactions

      await inTransaction(async (db) => {
        for (const tx of txList) {
          remoteTxIds.add(String(tx.id))

          // Resolve local custom category id
          // Use relation object as fallback since deployed backend may strip idCustomCategory
          const backendCatId = tx.idCustomCategory ?? tx.customCategory?.id
          const localCatId = backendCatId ? localCategoryByBackendId.get(String(backendCatId)) ?? null : null

          // Same fallback for globalCategoryId
          const globalCatId = tx.idGlobalCategory ?? tx.globalCategory?.id ?? null

          // Backend returns ISO datetime ("2025-01-15T00:00:00.000Z") → slice to "YYYY-MM-DD"
          const dateStr = typeof tx.date === 'string' ? tx.date.slice(0, 10) : tx.date

          // The local row: by backendId, or by clientId when a create reached the server
          // but its response never came back
          let existingId = localTxByBackendId.get(String(tx.id)) ?? null
          if (!existingId && tx.clientId && unsentTxIds.has(tx.clientId)) existingId = tx.clientId

          if (existingId) {
            await db.run(
              `UPDATE transactions
               SET backendId = ?, type = ?, amount = ?, date = ?, description = ?,
                   accountId = ?, globalCategoryId = ?, customCategoryId = ?, syncStatus = 'synced'
               WHERE id = ?`,
              [tx.id, tx.type, tx.amount, dateStr, tx.description ?? null,
               accRow.id, globalCatId, localCatId, existingId]
            )
            unsentTxIds.delete(existingId)
          } else {
            existingId = generateId()
            await db.run(
              `INSERT INTO transactions
                 (id, backendId, type, amount, date, description, accountId, globalCategoryId, customCategoryId, syncStatus)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [existingId, tx.id, tx.type, tx.amount, dateStr,
               tx.description ?? null, accRow.id,
               globalCatId, localCatId, 'synced']
            )
          }
          localTxByBackendId.set(String(tx.id), existingId)
        }
      })

      const full = txList.length === TX_PAGE || txList.length === OLD_TX_PAGE
      if (!full) break
      page++
    }

    // Remove transactions deleted on another device (only for this account)
    const synced = await querySQL(
      `SELECT id, backendId FROM transactions WHERE syncStatus = 'synced' AND accountId = ?`,
      [accRow.id]
    )
    const gone = synced.filter(r => !remoteTxIds.has(String(r.backendId))).map(r => r.id)
    if (gone.length > 0) await inTransaction((db) => deleteIds(db, 'transactions', gone))
  }

  // The server's balance does not include transactions it has not received yet
  // (created offline, or rejected), but the local balance must.
  await runSQL(
    `UPDATE accounts
     SET amount = amount + (
       SELECT COALESCE(SUM(CASE WHEN t.type = 'i' THEN t.amount ELSE -t.amount END), 0)
       FROM transactions t WHERE t.accountId = accounts.id AND t.backendId IS NULL
     )
     WHERE backendId IS NOT NULL`
  )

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

// How many local changes the server does not have yet: rows that never went up,
// plus queued edits and deletes of rows that did.
export async function countUnsynced() {
  const row = await queryOneSQL(
    `SELECT
       (SELECT COUNT(*) FROM transactions WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM accounts WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM custom_categories WHERE syncStatus != 'synced') +
       (SELECT COUNT(*) FROM sync_queue WHERE operation != 'CREATE') AS n`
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
