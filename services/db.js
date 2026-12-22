import * as SQLite from 'expo-sqlite'

let db = null

export async function initDB() {
  db = await SQLite.openDatabaseAsync('expensia.db')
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
      syncStatus TEXT DEFAULT 'local'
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
      FOREIGN KEY (accountId) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS custom_categories (
      id TEXT PRIMARY KEY,
      backendId TEXT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      icon TEXT NOT NULL,
      syncStatus TEXT DEFAULT 'local'
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      operation TEXT NOT NULL,
      localId TEXT NOT NULL,
      payload TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(accountId);
    CREATE INDEX IF NOT EXISTS idx_transactions_backend ON transactions(backendId);
  `)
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
