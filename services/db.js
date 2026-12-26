import * as SQLite from 'expo-sqlite'
import { reportMigrationFailed } from './monitoring'

let db = null

// Columns for compras a meses, added to tables made before them (scripts/sync/db.mjs adds them too)
export const INSTALLMENT_COLUMNS = {
  accounts: [['cutoffDay', 'INTEGER'], ['dueDay', 'INTEGER']],
  // planChanged: the plan was set, changed or taken off on this device and the server may not have
  // it yet. Only then does an upload carry the plan fields (services/syncService.js planFields), so
  // a plan set elsewhere (Claude, another phone) isn't erased by an edit made here before a pull.
  transactions: [['installments', 'INTEGER'], ['installmentAmount', 'REAL'], ['installmentsSettledAt', 'TEXT'],
    ['planChanged', 'INTEGER NOT NULL DEFAULT 0']],
}

// Opening or upgrading the database failing is reported (which step and table, and SQLite's error
// code: no rows, no values) and rethrown as before.
export async function initDB() {
  const step = { stage: 'open', table: undefined }
  try {
    return await openAndMigrate(step)
  } catch (error) {
    reportMigrationFailed({ ...step, error })
    throw error
  }
}

async function openAndMigrate(step) {
  db = await SQLite.openDatabaseAsync('expensia.db')
  step.stage = 'schema'
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      language TEXT DEFAULT 'en',
      isPrivacyEnabled INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      backendId TEXT,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      isCC INTEGER DEFAULT 0,
      amount REAL DEFAULT 0,
      color TEXT,
      syncStatus TEXT DEFAULT 'local',
      localVersion INTEGER NOT NULL DEFAULT 0,
      createSent INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      backendId TEXT,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      description TEXT,
      accountId TEXT NOT NULL,
      globalCategoryId TEXT,
      customCategoryId TEXT,
      syncStatus TEXT DEFAULT 'local',
      localVersion INTEGER NOT NULL DEFAULT 0,
      createSent INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (accountId) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS custom_categories (
      id TEXT PRIMARY KEY,
      backendId TEXT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      icon TEXT NOT NULL,
      color TEXT,
      syncStatus TEXT DEFAULT 'local',
      localVersion INTEGER NOT NULL DEFAULT 0,
      createSent INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      operation TEXT NOT NULL,
      localId TEXT NOT NULL,
      payload TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    -- Rows deleted here before their create was answered: the server may have them anyway
    CREATE TABLE IF NOT EXISTS sync_tombstones (
      entity TEXT NOT NULL,
      localId TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      PRIMARY KEY (entity, localId)
    );

    -- Apple Pay payments captured by the Shortcuts action that still need an account or a
    -- category ("por completar"). Local only: never synced; saving one makes a normal transaction.
    -- amount 0: Wallet's amount couldn't be read (the form asks for it).
    CREATE TABLE IF NOT EXISTS pending_payments (
      id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      currency TEXT,
      merchant TEXT,
      cardName TEXT,
      accountId TEXT,
      globalCategoryId TEXT,
      customCategoryId TEXT,
      date TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(accountId);
    CREATE INDEX IF NOT EXISTS idx_transactions_backend ON transactions(backendId);
  `)
  // Columns added after the tables were first created (CREATE TABLE IF NOT EXISTS leaves an
  // existing table as it is). localVersion goes up with each change staged for the server;
  // createSent is set once the row's create has gone out.
  // color is the name of a picked color (theme/colors itemColors, from the palette of its kind), null for the automatic one.
  step.stage = 'columns'
  for (const table of ['accounts', 'transactions', 'custom_categories']) {
    step.table = table
    const columns = (await db.getAllAsync(`PRAGMA table_info(${table})`)).map(c => c.name)
    for (const column of ['localVersion', 'createSent']) {
      if (!columns.includes(column)) {
        await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`)
      }
    }
    if (table !== 'transactions' && !columns.includes('color')) {
      await db.execAsync(`ALTER TABLE ${table} ADD COLUMN color TEXT`)
    }
    // The two halves of a transfer or card payment share a transferId (a UUID); null otherwise
    if (table === 'transactions' && !columns.includes('transferId')) {
      await db.execAsync('ALTER TABLE transactions ADD COLUMN transferId TEXT')
    }
    // Compras a meses (utils/installments.js): a card's cutoff and due days (1–31, null when
    // unknown), and a purchase's plan: its months (null: not a plan), the monthly payment the user
    // typed (null: automatic, price ÷ months) and the day it was paid off early (null: active)
    for (const [column, type] of INSTALLMENT_COLUMNS[table] ?? []) {
      if (!columns.includes(column)) await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    }
  }
  step.stage = 'transfer_index'
  step.table = 'transactions'
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_transactions_transfer ON transactions(transferId)')
  step.stage = 'columns'
  step.table = 'pending_payments'
  // An Apple Pay payment's currency when it wasn't pesos: its code ("USD"), or the sign Wallet wrote
  const pendingColumns = (await db.getAllAsync('PRAGMA table_info(pending_payments)')).map(c => c.name)
  if (!pendingColumns.includes('currency')) {
    await db.execAsync('ALTER TABLE pending_payments ADD COLUMN currency TEXT')
  }
  return db
}

export function getDB() {
  if (!db) throw new Error('DB not initialized. Call initDB() first.')
  return db
}

export async function runSQL(sql, params = []) {
  return getDB().runAsync(sql, params)
}

export async function querySQL(sql, params = []) {
  return getDB().getAllAsync(sql, params)
}

export async function queryOneSQL(sql, params = []) {
  return getDB().getFirstAsync(sql, params)
}

// How long a write waits for the sync to finish writing a page, instead of failing
// with "database is locked" (a page of 500 rows takes a fraction of a second)
const BUSY_TIMEOUT_MS = 5000

// Runs fn inside one exclusive SQLite transaction: its writes land together, or none do if it
// throws. It runs on a connection of its own (withExclusiveTransactionAsync), so a write the
// user makes meanwhile is never part of it: that write waits for the commit, and survives a
// rollback. fn gets that connection's helpers ({ run, query, queryOne }) and must use them,
// not runSQL & co. Returns what fn returns.
//
// The connection is new: no PRAGMA set in initDB applies to it. foreign_keys can't be turned
// on inside a transaction, so ON DELETE CASCADE does not run there: delete child rows yourself.
export async function inTransaction(fn) {
  let result
  await getDB().withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
    // BEGIN is deferred: take the write lock now, waiting for a user write in progress. Reading
    // first and writing later could fail outright if the user wrote in between.
    await txn.execAsync('DELETE FROM sync_queue WHERE 0')
    result = await fn({
      run: (sql, params = []) => txn.runAsync(sql, params),
      query: (sql, params = []) => txn.getAllAsync(sql, params),
      queryOne: (sql, params = []) => txn.getFirstAsync(sql, params),
    })
  })
  return result
}
