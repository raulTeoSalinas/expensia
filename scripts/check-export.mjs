#!/usr/bin/env node
// Checks Ajustes > Exportar datos (services/exportData.js and services/exportFiles.js) on the
// app's own schema with node:sqlite (scripts/sync/db.mjs): the periods, which rows go in, how
// transfers, card payments and adjustments are typed and kept out of the totals, each account's
// balance at the period's end, and the CSV, the Excel workbook and the PDF report's HTML.
// Run: npm run check:export
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const url = (p) => pathToFileURL(p).href
const shim = url(path.join(root, 'scripts/sync/db.mjs'))
const fflate = url(path.join(root, 'node_modules/fflate/esm/index.mjs'))

// The two services as they are, with their imports pointed at copies Node can load
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-export-src-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const copy = (from, to, swaps = []) => {
  let src = readFileSync(path.join(root, from), 'utf8')
  for (const [a, b] of swaps) {
    if (!src.includes(a)) throw new Error(`${from}: no ${a}`)
    src = src.replace(a, b)
  }
  const file = path.join(dir, to)
  writeFileSync(file, src)
  return url(file)
}
const category = copy('utils/category.js', 'category.mjs')
const commas = copy('utils/formatNumberWithCommas.js', 'commas.mjs')
const dataUrl = copy('services/exportData.js', 'exportData.mjs', [
  ["from './db'", `from '${shim}'`],
  ["from '../utils/category'", `from '${category}'`],
])
const filesUrl = copy('services/exportFiles.js', 'exportFiles.mjs', [
  ["from 'fflate'", `from '${fflate}'`],
  ["from '../utils/formatNumberWithCommas'", `from '${commas}'`],
  ["from './exportData'", `from '${dataUrl}'`],
])
const X = await import(dataUrl)
const F = await import(filesUrl)
const { unzipSync, strFromU8 } = await import(fflate)
const { resetDB, runSQL } = await import(shim)
const { es, en } = await import(copy('utils/languages.js', 'languages.mjs'))

let failures = 0
let cases = 0
const ok = (cond, message) => {
  if (!cond) {
    failures++
    console.log(`    FAIL ${message}`)
  }
}
const eq = (a, b, message) => ok(JSON.stringify(a) === JSON.stringify(b), `${message}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`)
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

// ─── Rows as the app leaves them ──────────────────────────────────────────────
let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
async function account(name, amount, isCC = 0) {
  const row = id()
  await runSQL('INSERT INTO accounts (id, name, icon, isCC, amount) VALUES (?, ?, ?, ?, ?)', [row, name, 'bank', isCC, amount])
  return row
}
async function tx(accountId, type, amount, date, { description = null, cat = null, custom = null, transferId = null } = {}) {
  const row = id()
  await runSQL('INSERT INTO transactions (id, type, amount, date, description, accountId, globalCategoryId, customCategoryId, transferId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    row, type, amount, date, description, accountId, cat, custom, transferId,
  ])
  return row
}

// A December with every kind of row, a row in November and one in January
async function seed() {
  const bank = await account('Banco', 10000)
  const card = await account('Tarjeta Oro', -2500, 1)
  const cash = await account('Efectivo', 500)
  const custom = id()
  await runSQL('INSERT INTO custom_categories (id, name, type, icon) VALUES (?, ?, ?, ?)', [custom, 'Café de especialidad', 'e', 'coffee'])
  await tx(bank, 'e', 99.9, '2026-11-30', { description: 'Noviembre', cat: 'food' })
  await tx(bank, 'i', 18500, '2026-12-01', { description: 'Nómina', cat: 'salary' })
  await tx(card, 'e', 1284.5, '2026-12-05', { description: 'Súper, "grande"', cat: 'groceries' })
  await tx(cash, 'e', 85, '2026-12-06T13:20:00', { description: '=SUM(A1:A9)', custom })
  await tx(bank, 'e', 650, '2026-12-10', { description: 'Gasolina & más <b>', cat: 'transport' })
  const pay = 'pay-1'
  await tx(bank, 'e', 2000, '2026-12-15', { description: 'Pago tarjeta', cat: 'transfer_out', transferId: pay })
  await tx(card, 'i', 2000, '2026-12-15', { description: 'Pago tarjeta', cat: 'transfer_in', transferId: pay })
  const move = 'move-1'
  await tx(bank, 'e', 300, '2026-12-20', { cat: 'transfer_out', transferId: move })
  await tx(cash, 'i', 300, '2026-12-20', { cat: 'transfer_in', transferId: move })
  await tx(cash, 'e', 40, '2026-12-31', { cat: 'adjustment_out' })
  await tx(bank, 'e', 120, '2027-01-02', { description: 'Enero', cat: 'food' })
  return { bank, card, cash }
}

const december = () => X.periodRange('thisMonth', new Date(2026, 11, 24))

await scenario('periods: days covered and file names', async () => {
  const dec = new Date(2026, 11, 24)
  eq(X.periodRange('thisMonth', dec), { kind: 'thisMonth', start: '2026-12-01', end: '2026-12-31', slug: '2026-12' }, 'this month')
  eq(X.periodRange('lastMonth', new Date(2027, 0, 5)), { kind: 'lastMonth', start: '2026-12-01', end: '2026-12-31', slug: '2026-12' }, 'last month across the year')
  eq(X.periodRange('lastMonth', new Date(2026, 2, 10)).end, '2026-02-28', 'February ends on the 28th in 2026')
  eq(X.periodRange('thisYear', dec), { kind: 'thisYear', start: '2026-01-01', end: '2026-12-31', slug: '2026' }, 'this year')
  eq(X.periodRange('custom', dec, { start: '2026-12-20', end: '2026-12-03' }), { kind: 'custom', start: '2026-12-03', end: '2026-12-20', slug: '2026-12-03_2026-12-20' }, 'custom range given backwards')
  eq(X.periodRange('all', dec, null, 'es').slug, 'todo', 'all, Spanish')
  eq(X.periodRange('all', dec, null, 'en').slug, 'all', 'all, English')
  eq(F.fileName(X.periodRange('thisMonth', dec), 'xlsx'), 'expensia-2026-12.xlsx', 'file name')
})

await scenario('rows: the period only, oldest first, typed', async () => {
  await seed()
  const rows = await X.loadExportRows(december())
  eq(rows.length, 9, 'December rows (a date with a time included)')
  eq(rows[0].description, 'Nómina', 'oldest first')
  eq(rows.map((r) => X.rowKind(r)), ['income', 'expense', 'expense', 'expense', 'cardPayment', 'cardPayment', 'transfer', 'transfer', 'adjustment'], 'kinds')
  eq(rows.map((r) => X.signedAmount(r)), [18500, -1284.5, -85, -650, -2000, 2000, -300, 300, -40], 'signed amounts')
  eq(X.categoryName(rows[2], 'es'), 'Café de especialidad', 'custom category name')
  eq(X.categoryName(rows[1], 'en'), 'Groceries', 'category in English')
  eq(await X.countExport(december()), 9, 'count matches')
  eq((await X.loadExportRows({ start: null, end: null })).length, 11, 'all: every row')
})

await scenario('totals leave transfers, card payments and adjustments out', async () => {
  await seed()
  const rows = await X.loadExportRows(december())
  const s = X.summarize(rows, 'es', 'Sin categoría')
  eq([s.income, s.expenses, s.net], [18500, 2019.5, 16480.5], 'income, expenses, net')
  eq(s.expenseCategories.map((c) => [c.name, c.total]), [['Supermercado', 1284.5], ['Transporte', 650], ['Café de especialidad', 85]], 'spending by category, largest first')
  ok(Math.abs(s.expenseCategories.reduce((a, c) => a + c.share, 0) - 1) < 1e-9, 'shares add up to 100%')
  eq(s.incomeCategories.map((c) => c.total), [18500], 'income by category')
  eq(s.months, [{ month: '2026-12', income: 18500, expenses: 2019.5, net: 16480.5 }], 'by month')
})

await scenario('some accounts only, and balances at the period end', async () => {
  const { bank, card } = await seed()
  const rows = await X.loadExportRows(december(), [card])
  eq(rows.map((r) => r.accountName), ['Tarjeta Oro', 'Tarjeta Oro'], 'only the card')
  eq(rows.map((r) => X.rowKind(r)), ['expense', 'cardPayment'], 'the payment half on the card is still a card payment')
  eq(await X.loadExportRows(december(), []), [], 'no accounts, no rows')
  const balances = await X.loadBalances(december(), [bank, card])
  eq(balances.map((b) => [b.name, b.balance]), [['Banco', 10120], ['Tarjeta Oro', -2500]], 'the bank without January’s 120; the card as is')
  eq((await X.loadBalances({ start: null, end: null }, [bank]))[0].balance, 10000, 'all: the balance now')
})

await scenario('CSV: BOM, signed amounts, quoting and no formulas', async () => {
  await seed()
  const data = await X.loadExport(december(), null, 'es', 'Sin categoría')
  const csv = F.toCSV(data, es.exportScreen, 'es')
  ok(csv.startsWith('\uFEFFFecha,Descripción,Monto,Categoría,Cuenta,Tipo,Meses,Mensualidad,Liquidada\r\n'), 'BOM and Spanish header')
  const lines = csv.slice(1).trim().split('\r\n')
  eq(lines.length, 10, 'header and nine rows')
  eq(lines[1], '2026-12-01,Nómina,18500.00,Salario,Banco,Ingreso,,,', 'an income row')
  eq(lines[2], '2026-12-05,"Súper, ""grande""",-1284.50,Supermercado,Tarjeta Oro,Gasto,,,', 'quotes and commas')
  eq(lines[3], "2026-12-06,'=SUM(A1:A9),-85.00,Café de especialidad,Efectivo,Gasto,,,", 'a formula-looking description is defused, the date keeps its day')
  ok(lines[5].endsWith('Pago de tarjeta,,,') && lines[7].endsWith('Transferencia,,,') && lines[9].endsWith('Ajuste de saldo,,,'), 'types')
  ok(F.toCSV(data, en.exportScreen, 'en').startsWith('\uFEFFDate,Description,Amount,Category,Account,Type,Months,Monthly payment,Paid off\r\n'), 'English header')
})

await scenario('CSV and Excel: a purchase a meses has its months, monthly payment and settled day', async () => {
  const card = await account('Tarjeta Oro', 0, 1)
  const msi = await tx(card, 'e', 1000, '2026-12-03', { description: 'Audífonos', cat: 'shopping' })
  await runSQL('UPDATE transactions SET installments = 3 WHERE id = ?', [msi])
  const interest = await tx(card, 'e', 12000, '2026-12-04', { description: 'Pantalla', cat: 'shopping' })
  await runSQL('UPDATE transactions SET installments = 12, installmentAmount = 1150, installmentsSettledAt = ? WHERE id = ?', ['2026-12-20', interest])
  const data = await X.loadExport(december(), null, 'es', 'Sin categoría')
  const lines = F.toCSV(data, es.exportScreen, 'es').slice(1).trim().split('\r\n')
  ok(lines[1].endsWith(',Gasto,3,333.33,'), `automatic monthly payment, cut to cents: ${lines[1]}`)
  ok(lines[2].endsWith(',Gasto,12,1150.00,2026-12-20'), `typed monthly payment and settled day: ${lines[2]}`)
  const files = unzipSync(F.toXLSX(data, es.exportScreen, 'es'))
  const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml'])
  ok(sheet1.includes('<c r="H2" s="2"><v>333.33</v></c>'), 'the monthly payment is money')
  ok(/<c r="I3" s="3"><v>\d+<\/v><\/c>/.test(sheet1), 'the settled day is a date')
})

await scenario('Excel: sheets, dates, numbers and escaping', async () => {
  const { bank } = await seed()
  await runSQL("UPDATE accounts SET name = 'Ahorro: [viejo]/nuevo' WHERE id = ?", [bank])
  const data = await X.loadExport(december(), null, 'es', 'Sin categoría')
  data.accountsLabel = 'Todas las cuentas'
  const files = unzipSync(F.toXLSX(data, es.exportScreen, 'es'))
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']) ok(files[part], `has ${part}`)
  const workbook = strFromU8(files['xl/workbook.xml'])
  const names = [...workbook.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1])
  eq(names, ['Movimientos', 'Resumen', 'Ahorro viejo nuevo', 'Efectivo', 'Tarjeta Oro'], 'sheet names, cleaned, in the app’s account order (cards last)')
  const shared = strFromU8(files['xl/sharedStrings.xml'])
  ok(shared.includes('Gasolina &amp; más &lt;b&gt;'), 'text is escaped')
  const strings = [...shared.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((m) => m[1])
  const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml'])
  ok(sheet1.includes('<c r="A2" s="3"><v>46357</v></c>'), 'a date cell (2026-12-01 = 46357)')
  ok(sheet1.includes('<c r="C3" s="2"><v>-1284.5</v></c>'), 'an amount is a number')
  ok(sheet1.includes('state="frozen"'), 'the header row stays put')
  eq((sheet1.match(/<row /g) ?? []).length, 10, 'header and nine rows')
  const summary = strFromU8(files['xl/worksheets/sheet2.xml'])
  const cell = (ref) => summary.match(new RegExp(`<c r="${ref}"[^>]*><v>([^<]*)</v>`))?.[1]
  eq([strings[Number(cell('A4'))], cell('B4')], ['Ingresos', '18500'], 'income in the summary')
  eq([strings[Number(cell('A6'))], cell('B6')], ['Neto', '16480.5'], 'net in the summary')
  ok(strings.includes('Gastos por categoría') && strings.includes('Saldos por cuenta') && strings.includes('Diciembre 2026') === false, 'summary tables')
  ok(strings.some((s) => s.startsWith('Expensia · ')), 'summary title')
  const types = strFromU8(files['[Content_Types].xml'])
  eq((types.match(/worksheet\+xml/g) ?? []).length, 5, 'one content type per sheet')
})

await scenario('PDF report: period, totals, bars, balances and rows', async () => {
  await seed()
  const data = await X.loadExport(december(), null, 'es', 'Sin categoría')
  data.accountsLabel = 'Todas las cuentas'
  const html = F.reportHTML(data, es.exportScreen, 'es', { generatedOn: '24 dic 2026' })
  ok(html.includes('<div class="period">Diciembre 2026</div>'), 'the period in the header')
  ok(html.includes('$18,500.00') && html.includes('$2,019.50') && html.includes('$16,480.50'), 'income, expenses and net in the app’s money format')
  eq((html.match(/class="bar-row"/g) ?? []).length, 3, 'a bar per spending category')
  ok(html.includes('Gasolina &amp; más &lt;b&gt;') && !html.includes('<b>'), 'descriptions are escaped')
  eq((html.match(/<tr><td class="date">/g) ?? []).length, 9, 'every row listed')
  ok(html.includes('-$2,500.00'), 'the card’s debt')
  ok(html.includes('Generado el 24 dic 2026'), 'when it was made')
  ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), 'no emoji')
})

console.log(failures ? `\n${failures} failed of ${cases} cases` : `\n${cases} cases, all passed`)
process.exit(failures ? 1 : 0)
