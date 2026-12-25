// Stand-in for services/db.js under Node: the app's own schema (read from services/db.js), with
// node:sqlite in place of expo-sqlite. A file database, so inTransaction can open a second
// connection for each transaction as withExclusiveTransactionAsync does on the phone.
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const src = readFileSync(path.join(root, 'services/db.js'), 'utf8')
const start = src.indexOf('`', src.indexOf('execAsync(')) + 1
const DDL = src.slice(start, src.indexOf('`)', start))

const dir = mkdtempSync(path.join(tmpdir(), 'expensia-sync-check-'))
const file = path.join(dir, 'expensia.db')
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
let db = null

// services/db.js's INSTALLMENT_COLUMNS, read from its source (it imports expo-sqlite)
const INSTALLMENT_COLUMNS = Function(`return ${src.slice(src.indexOf('{', src.indexOf('INSTALLMENT_COLUMNS =')), src.indexOf('\n}\n', src.indexOf('INSTALLMENT_COLUMNS =')) + 2)}`)()

// A fresh, empty database for each case
export function resetDB() {
  db?.close()
  for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true })
  db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(DDL)
  // The columns initDB adds to tables made before them
  for (const table of ['accounts', 'transactions', 'custom_categories']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
    for (const column of ['localVersion', 'createSent']) {
      if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`)
    }
    if (table !== 'transactions' && !columns.includes('color')) db.exec(`ALTER TABLE ${table} ADD COLUMN color TEXT`)
    if (table === 'transactions' && !columns.includes('transferId')) db.exec('ALTER TABLE transactions ADD COLUMN transferId TEXT')
    for (const [column, type] of INSTALLMENT_COLUMNS[table] ?? []) {
      if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    }
  }
}

const clean = (params) => params.map((p) => (p === undefined ? null : p))
export async function runSQL(sql, params = []) { return db.prepare(sql).run(...clean(params)) }
export async function querySQL(sql, params = []) { return db.prepare(sql).all(...clean(params)) }
export async function queryOneSQL(sql, params = []) { return db.prepare(sql).get(...clean(params)) ?? null }

export async function inTransaction(fn) {
  // As on the phone: a new connection, and foreign_keys can't be on inside its transaction
  const txn = new DatabaseSync(file, { enableForeignKeyConstraints: false })
  txn.exec('PRAGMA busy_timeout = 5000')
  txn.exec('BEGIN IMMEDIATE')
  try {
    const result = await fn({
      run: async (sql, params = []) => txn.prepare(sql).run(...clean(params)),
      query: async (sql, params = []) => txn.prepare(sql).all(...clean(params)),
      queryOne: async (sql, params = []) => txn.prepare(sql).get(...clean(params)) ?? null,
    })
    txn.exec('COMMIT')
    return result
  } catch (e) {
    txn.exec('ROLLBACK')
    throw e
  } finally {
    txn.close()
  }
}
