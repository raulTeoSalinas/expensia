import { strToU8, zipSync } from 'fflate'
import formatNumberWithCommas from '../utils/formatNumberWithCommas'
import { categoryName, counts, rowKind, signedAmount } from './exportData'

// The files Ajustes > Exportar datos makes from loadExport's data: a CSV (free), an Excel
// workbook and the HTML of a PDF report (Pro). Pure functions, so scripts/check-export.mjs runs
// them under Node; services/exportShare.js writes and shares them.
//
// The Excel file is written here as Office Open XML and zipped with fflate (pure JS, ~8 KB of
// it used, no native code): SheetJS weighs ~400 KB and ExcelJS needs Node's streams and Buffer.

const locale = (lang) => (lang === 'en' ? 'en-US' : 'es-MX')

/** The app's money format: "$1,234.50", "-$86.00" */
export const money = (n) => `${n < 0 ? '-' : ''}$${formatNumberWithCommas(Math.abs(Number(n) || 0))}`

const dateOf = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}
/** "24 dic 2026" / "Dec 24, 2026" */
export const longDay = (iso, lang) => dateOf(iso).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '')
/** "dic 2026" / "Dec 2026" for YYYY-MM */
export const monthLabel = (ym, lang) => dateOf(`${ym}-01`).toLocaleDateString(locale(lang), { month: 'short', year: 'numeric' }).replace('.', '')
const fullMonth = (ym, lang) => {
  // "diciembre de 2026" → "Diciembre 2026"
  const s = dateOf(`${ym}-01`).toLocaleDateString(locale(lang), { month: 'long', year: 'numeric' }).replace(' de ', ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** What a file calls its period: "Diciembre 2026", "2026", "1 dic 2026 – 24 dic 2026", "Todo tu historial" */
export function periodLabel(range, lang, t) {
  if (range.kind === 'thisMonth' || range.kind === 'lastMonth') return fullMonth(range.start.slice(0, 7), lang)
  if (range.kind === 'thisYear') return range.start.slice(0, 4)
  if (!range.start) return t.allTime
  return range.start === range.end ? longDay(range.start, lang) : `${longDay(range.start, lang)} – ${longDay(range.end, lang)}`
}

/** expensia-2026-12.csv */
export const fileName = (range, format) => `expensia-${range.slug}.${format}`

/** A row's columns as the CSV and the workbook have them */
function columns(row, t, lang) {
  return {
    date: String(row.date).slice(0, 10),
    description: row.description ?? '',
    amount: signedAmount(row),
    category: categoryName(row, lang),
    account: row.accountName ?? '',
    type: t.kinds[rowKind(row)],
    ...planColumns(row),
  }
}

// A purchase's plan (compras a meses): its months, the monthly payment (the one typed, else the
// automatic price ÷ months, cut to cents as utils/installments does) and the day it was settled.
// Empty for a row without a plan.
function planColumns(row) {
  const months = row.installments != null ? Number(row.installments) : null
  if (!months) return { months: null, monthly: null, settled: '' }
  const monthly = row.installmentAmount != null
    ? Number(row.installmentAmount)
    : Math.floor(Math.round(Math.abs(Number(row.amount)) * 100) / months) / 100
  return { months, monthly, settled: row.installmentsSettledAt ? String(row.installmentsSettledAt).slice(0, 10) : '' }
}

// ─── CSV ──────────────────────────────────────────────────────────────────────

// A text cell. One that starts like a formula (=, +, -, @) gets a ' in front, so a description
// from a bank or the chat can't run as one in Excel; quotes, commas and line breaks get quoted.
function csvText(value) {
  let s = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Every transaction of the period, oldest first: date (YYYY-MM-DD), description, signed amount
 * (plain number, a point for cents), category, account and type. UTF-8 with a BOM so Excel reads
 * the accents.
 */
export function toCSV(data, t, lang) {
  const c = t.columns
  const lines = [[c.date, c.description, c.amount, c.category, c.account, c.type, c.months, c.monthly, c.settled].map(csvText).join(',')]
  for (const row of data.rows) {
    const col = columns(row, t, lang)
    lines.push([
      csvText(col.date), csvText(col.description), col.amount.toFixed(2), csvText(col.category), csvText(col.account), csvText(col.type),
      col.months ?? '', col.monthly != null ? col.monthly.toFixed(2) : '', col.settled,
    ].join(','))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

// ─── Excel ────────────────────────────────────────────────────────────────────

// Characters XML 1.0 doesn't allow are dropped
const xml = (s) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// Cell styles, in styles.xml's cellXfs order
const S = { plain: 0, header: 1, money: 2, date: 3, moneyBold: 4, percent: 5, title: 6, bold: 7 }

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00;-&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCF98A"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

const colName = (i) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
// Days since 1899-12-30, as Excel counts dates
const serial = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000 + 25569
}

/** Sheet names: no []:*?/\, at most 31 characters, never blank, never twice (any case) */
function sheetNamer() {
  const used = new Set()
  return (name, fallback) => {
    const base = (String(name ?? '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').replace(/^'+|'+$/g, '').trim() || fallback).slice(0, 31)
    let out = base
    for (let n = 2; used.has(out.toLowerCase()); n++) out = `${base.slice(0, 31 - ` (${n})`.length)} (${n})`
    used.add(out.toLowerCase())
    return out
  }
}

// Cells: a string, a number, or { v, s } with a style; { d: 'YYYY-MM-DD' } for a date; null for none
function sheetXML(rows, { widths = [], freeze = false, first = false }, strings) {
  const indexOf = (s) => {
    if (!strings.map.has(s)) {
      strings.map.set(s, strings.list.length)
      strings.list.push(s)
    }
    return strings.map.get(s)
  }
  const body = rows
    .map((cells, r) => {
      const xmlCells = (cells ?? [])
        .map((cell, c) => {
          if (cell == null || cell === '') return ''
          const ref = `${colName(c)}${r + 1}`
          const obj = typeof cell === 'object' ? cell : { v: cell }
          if (obj.d) return `<c r="${ref}" s="${obj.s ?? S.date}"><v>${serial(obj.d)}</v></c>`
          const style = obj.s ?? S.plain
          if (typeof obj.v === 'number') return `<c r="${ref}" s="${style}"><v>${Number.isFinite(obj.v) ? obj.v : 0}</v></c>`
          return `<c r="${ref}" t="s" s="${style}"><v>${indexOf(String(obj.v))}</v></c>`
        })
        .join('')
      return `<row r="${r + 1}">${xmlCells}</row>`
    })
    .join('')
  const pane = freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : ''
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData></worksheet>`
}

function transactionSheet(rows, t, lang, withAccount) {
  const c = t.columns
  const header = [c.date, c.description, c.amount, c.category, ...(withAccount ? [c.account] : []), c.type, c.months, c.monthly, c.settled]
    .map((v) => ({ v, s: S.header }))
  const out = [header]
  for (const row of rows) {
    const col = columns(row, t, lang)
    out.push([
      { d: col.date }, col.description, { v: col.amount, s: S.money }, col.category, ...(withAccount ? [col.account] : []), col.type,
      col.months ?? '', col.monthly != null ? { v: col.monthly, s: S.money } : '', col.settled ? { d: col.settled } : '',
    ])
  }
  return { rows: out, widths: [12, 38, 14, 20, ...(withAccount ? [20] : []), 18, 8, 14, 12], freeze: true }
}

function summarySheet(data, t, lang) {
  const { summary, balances } = data
  const f = t.file
  const out = [[{ v: `Expensia · ${periodLabel(data.range, lang, f)}`, s: S.title }], [data.accountsLabel ?? ''], []]
  out.push([{ v: f.income, s: S.bold }, { v: summary.income, s: S.moneyBold }])
  out.push([{ v: f.expenses, s: S.bold }, { v: summary.expenses, s: S.moneyBold }])
  out.push([{ v: f.net, s: S.bold }, { v: summary.net, s: S.moneyBold }])
  const categoryTable = (title, list) => {
    out.push([])
    out.push([title, f.total, f.share, f.count].map((v) => ({ v, s: S.header })))
    for (const cat of list) out.push([cat.name, { v: cat.total, s: S.money }, { v: cat.share, s: S.percent }, cat.count])
    if (!list.length) out.push([f.none])
  }
  categoryTable(f.expensesByCategory, summary.expenseCategories)
  categoryTable(f.incomeByCategory, summary.incomeCategories)
  out.push([])
  out.push([f.month, f.income, f.expenses, f.net].map((v) => ({ v, s: S.header })))
  for (const mo of summary.months) out.push([monthLabel(mo.month, lang), { v: mo.income, s: S.money }, { v: mo.expenses, s: S.money }, { v: mo.net, s: S.money }])
  if (!summary.months.length) out.push([f.none])
  out.push([])
  out.push([f.balances, data.range.end ? f.balanceAtEnd : f.balanceNow].map((v) => ({ v, s: S.header })))
  for (const b of balances) out.push([b.name, { v: b.balance, s: S.money }])
  out.push([])
  out.push([f.uncountedNote])
  return { rows: out, widths: [30, 16, 14, 14] }
}

/**
 * The workbook: "Movimientos" (every transaction), "Resumen" (totals by category, by month and
 * the balances), then one sheet per account that has transactions in the period.
 */
export function toXLSX(data, t, lang) {
  const name = sheetNamer()
  const sheets = []
  sheets.push({ name: name(t.file.sheetTransactions, 'Sheet'), ...transactionSheet(data.rows, t, lang, true) })
  sheets.push({ name: name(t.file.sheetSummary, 'Summary'), ...summarySheet(data, t, lang) })
  const byAccount = new Map()
  for (const row of data.rows) {
    if (!byAccount.has(row.accountId)) byAccount.set(row.accountId, [])
    byAccount.get(row.accountId).push(row)
  }
  const order = data.balances.map((b) => b.id).filter((id) => byAccount.has(id))
  for (const id of byAccount.keys()) if (!order.includes(id)) order.push(id)
  for (const id of order) {
    const rows = byAccount.get(id)
    sheets.push({ name: name(rows[0].accountName, 'Cuenta'), ...transactionSheet(rows, t, lang, false) })
  }

  const strings = { map: new Map(), list: [] }
  const files = {}
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXML(sheet.rows, { widths: sheet.widths, freeze: sheet.freeze, first: i === 0 }, strings))
  })
  const n = sheets.length
  files['xl/sharedStrings.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.list.length}" uniqueCount="${strings.list.length}">${strings.list
      .map((s) => `<si><t xml:space="preserve">${xml(s)}</t></si>`)
      .join('')}</sst>`
  )
  files['xl/styles.xml'] = strToU8(STYLES)
  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets
      .map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('')}</sheets></workbook>`
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`
  )
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  )
  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`
  )
  // [Content_Types].xml first, as Office writes it
  const ordered = { '[Content_Types].xml': files['[Content_Types].xml'] }
  for (const [k, v] of Object.entries(files)) if (k !== '[Content_Types].xml') ordered[k] = v
  return zipSync(ordered, { level: 6 })
}

/** Bytes as base64, to write them with expo-file-system */
export function toBase64(bytes) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + abc[(n >> 6) & 63] + abc[n & 63]
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8)
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + (i + 1 < bytes.length ? abc[(n >> 6) & 63] : '=') + '='
  }
  return out
}

// ─── PDF report ───────────────────────────────────────────────────────────────

const INK = '#061b20'
const MUTED = 'rgba(6, 27, 32, 0.6)'
const LINE = 'rgba(6, 27, 32, 0.1)'
const INCOME = '#4d7a00'
const EXPENSE = '#d6402c'
const LIME = '#c6f432'

const amountColor = (row) => (!counts(row) ? INK : row.type === 'i' ? INCOME : EXPENSE)

/**
 * The PDF report as HTML for expo-print: the period, income, spending and net, spending by
 * category as bars, each account's balance and the list of transactions. `fonts`: optional
 * base64 Poppins faces ({ regular, semibold }); without them the system font.
 */
export function reportHTML(data, t, lang, { generatedOn, fonts = null } = {}) {
  const f = t.file
  const { summary } = data
  const face = (name, weight, b64) => (b64 ? `@font-face { font-family: 'Poppins'; font-weight: ${weight}; src: url(data:font/ttf;base64,${b64}) format('truetype'); }` : '')
  const top = summary.expenseCategories.slice(0, 10)
  const rest = summary.expenseCategories.slice(10)
  const bars = rest.length ? [...top, { name: f.otherCategories(rest.length), total: rest.reduce((s, c) => s + c.total, 0), share: rest.reduce((s, c) => s + c.share, 0) }] : top
  const max = Math.max(...bars.map((c) => c.total), 0)
  const pct = (share) => `${Math.round(share * 100)}%`

  const kpi = (label, value, color) => `<div class="kpi"><div class="kpi-label">${xml(label)}</div><div class="kpi-value" style="color:${color}">${xml(money(value))}</div></div>`
  const barRows = bars
    .map(
      (c) => `<div class="bar-row"><div class="bar-name">${xml(c.name)}</div><div class="bar-track"><div class="bar-fill" style="width:${max > 0 ? Math.max(2, (c.total / max) * 100) : 0}%"></div></div><div class="bar-amount">${xml(money(c.total))}</div><div class="bar-pct">${pct(c.share)}</div></div>`
    )
    .join('')
  const balanceRows = data.balances
    .map((b) => `<tr><td>${xml(b.name)}${b.isCC ? ` <span class="tag">${xml(f.card)}</span>` : ''}</td><td class="num" style="color:${b.balance < 0 ? EXPENSE : INK}">${xml(money(b.balance))}</td></tr>`)
    .join('')
  const txRows = data.rows
    .map((row) => {
      const kind = rowKind(row)
      const label = kind === 'expense' || kind === 'income' ? categoryName(row, lang) || f.noCategory : t.kinds[kind]
      const amount = signedAmount(row)
      return `<tr><td class="date">${xml(longDay(row.date, lang))}</td><td>${xml(row.description || label)}</td><td class="muted">${xml(label)}</td><td class="muted">${xml(row.accountName ?? '')}</td><td class="num" style="color:${amountColor(row)}">${xml(amount > 0 && counts(row) ? `+${money(amount)}` : money(amount))}</td></tr>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="${lang === 'en' ? 'en' : 'es'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${fonts ? face('Poppins', 400, fonts.regular) + face('Poppins', 600, fonts.semibold) : ''}
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: ${fonts ? "'Poppins', " : ''}-apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif; color: ${INK}; font-size: 11px; line-height: 1.45; }
.head { background: ${INK}; color: #fff; border-radius: 18px; padding: 22px 24px; display: flex; justify-content: space-between; align-items: flex-end; }
.brand { font-weight: 600; font-size: 20px; letter-spacing: -0.4px; }
.brand span { color: ${LIME}; }
.title { font-size: 12px; opacity: 0.7; margin-top: 2px; }
.period { font-weight: 600; font-size: 22px; letter-spacing: -0.5px; margin-top: 10px; }
.meta { text-align: right; font-size: 10px; opacity: 0.7; }
.pill { display: inline-block; background: ${LIME}; color: ${INK}; border-radius: 999px; padding: 3px 10px; font-weight: 600; font-size: 10px; opacity: 1; margin-bottom: 6px; }
.kpis { display: flex; gap: 10px; margin: 16px 0 6px; }
.kpi { flex: 1; border: 1px solid ${LINE}; border-radius: 14px; padding: 12px 14px; }
.kpi-label { font-size: 9px; letter-spacing: 1.2px; text-transform: uppercase; color: ${MUTED}; }
.kpi-value { font-weight: 600; font-size: 18px; letter-spacing: -0.3px; margin-top: 2px; }
h2 { font-size: 9px; letter-spacing: 1.4px; text-transform: uppercase; color: ${MUTED}; font-weight: 600; margin: 22px 0 8px; }
.bar-row { display: flex; align-items: center; gap: 10px; padding: 4px 0; }
.bar-name { width: 130px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-track { flex: 1; height: 10px; background: rgba(6, 27, 32, 0.06); border-radius: 999px; overflow: hidden; }
.bar-fill { height: 100%; background: ${LIME}; border-radius: 999px; }
.bar-amount { width: 90px; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
.bar-pct { width: 36px; text-align: right; color: ${MUTED}; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 9px; letter-spacing: 1px; text-transform: uppercase; color: ${MUTED}; font-weight: 600; padding: 6px 6px; border-bottom: 1px solid ${LINE}; }
td { padding: 6px 6px; border-bottom: 1px solid ${LINE}; vertical-align: top; }
tr { page-break-inside: avoid; }
thead { display: table-header-group; }
.num { text-align: right; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
.date { white-space: nowrap; color: ${MUTED}; }
.muted { color: ${MUTED}; }
.tag { font-size: 8px; border: 1px solid ${LINE}; border-radius: 999px; padding: 1px 6px; color: ${MUTED}; }
.empty { color: ${MUTED}; padding: 8px 0; }
.note { font-size: 9px; color: ${MUTED}; }
</style></head><body>
<div class="head">
  <div><div class="brand">Expens<span>ia</span></div><div class="title">${xml(f.reportTitle)}</div><div class="period">${xml(periodLabel(data.range, lang, f))}</div></div>
  <div class="meta"><div class="pill">${xml(f.count)}: ${data.rows.length}</div><div>${xml(data.accountsLabel ?? '')}</div><div>${xml(f.generated(generatedOn ?? ''))}</div></div>
</div>
<div class="kpis">${kpi(f.income, summary.income, INCOME)}${kpi(f.expenses, summary.expenses, EXPENSE)}${kpi(f.net, summary.net, summary.net < 0 ? EXPENSE : INK)}</div>
<div class="note">${xml(f.uncountedNote)}</div>
<h2>${xml(f.expensesByCategory)}</h2>
${barRows || `<div class="empty">${xml(f.none)}</div>`}
<h2>${xml(f.balances)} · ${xml(data.range.end ? f.balanceAtEnd : f.balanceNow)}</h2>
<table><tbody>${balanceRows}</tbody></table>
<h2>${xml(f.transactions)}</h2>
${
  txRows
    ? `<table><thead><tr><th>${xml(t.columns.date)}</th><th>${xml(t.columns.description)}</th><th>${xml(t.columns.category)}</th><th>${xml(t.columns.account)}</th><th style="text-align:right">${xml(t.columns.amount)}</th></tr></thead><tbody>${txRows}</tbody></table>`
    : `<div class="empty">${xml(f.none)}</div>`
}
</body></html>`
}
