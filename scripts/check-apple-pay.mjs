#!/usr/bin/env node
// Checks that the two halves of the Apple Pay capture still agree. Run: npm run check:apple-pay
//
// 1. The App Group: PaymentStore.group (targets/payment-activity/_shared/PaymentShared.swift, the
//    one place the app, the widget and modules/expensia-capture take it from) must be the group in
//    app.json's entitlement, and no other source file may spell it.
// 2. Matching a Wallet card to an account: utils/cardMatch.js (the app's import) and
//    PaymentStore.matchAccount (the Shortcuts action, for the activity) must both give every
//    answer in scripts/apple-pay/card-match-cases.json. The Swift side is compiled with swiftc
//    (Xcode's command line tools); without it that half is skipped with a warning.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const SHARED = path.join(root, 'targets/payment-activity/_shared/PaymentShared.swift')
const CASES = path.join(root, 'scripts/apple-pay/card-match-cases.json')
let failures = 0
const fail = (message) => {
  failures++
  console.log(`  FAIL ${message}`)
}

// ─── 1. App Group ───────────────────────────────────────────────────────────
console.log('App Group')
const shared = readFileSync(SHARED, 'utf8')
const group = shared.match(/static let group = "([^"]+)"/)?.[1]
const entitled = JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')).expo?.ios?.entitlements?.['com.apple.security.application-groups'] ?? []
if (!group) fail('PaymentStore.group not found in PaymentShared.swift')
else if (!entitled.includes(group)) fail(`PaymentStore.group "${group}" is not in app.json's entitlement (${entitled.join(', ') || 'none'})`)
else console.log(`  ok   ${group}`)

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name)
    if (['node_modules', 'ios', 'android', '.git', '.expo', 'scripts'].includes(name)) return []
    return statSync(file).isDirectory() ? walk(file) : /\.(js|jsx|ts|tsx|swift|m|mm)$/.test(name) ? [file] : []
  })
const spelled = group ? walk(root).filter((f) => f !== SHARED && readFileSync(f, 'utf8').includes(group)) : []
if (spelled.length) for (const f of spelled) fail(`${path.relative(root, f)} spells the group: take it from PaymentStore`)
else console.log('  ok   no other source file spells it')

// ─── 2. Card → account ──────────────────────────────────────────────────────
const { accounts: sets, cases } = JSON.parse(readFileSync(CASES, 'utf8'))
register(pathToFileURL(path.join(root, 'scripts/apple-pay/alias-hooks.mjs')))
const { accountKeys, matchAccount } = await import(pathToFileURL(path.join(root, 'utils/cardMatch.js')).href)

// What the app writes to the App Group for the action: id, name and the bank's words
const options = Object.fromEntries(
  Object.entries(sets).map(([key, list]) => [key, list.map((a) => ({ id: String(a.id), name: a.name, keys: accountKeys(a) }))])
)
const show = (c) => `[${c.accounts}] ${JSON.stringify(c.card)} → ${JSON.stringify(c.expect)}`

console.log(`Card matching, JS (utils/cardMatch.js), ${cases.length} cases`)
let jsFailures = 0
for (const c of cases) {
  const got = matchAccount(c.card, sets[c.accounts])?.id ?? null
  if (got !== c.expect) {
    jsFailures++
    fail(`${show(c)}, got ${JSON.stringify(got)} (${c.why})`)
  }
}
if (!jsFailures) console.log('  ok   all')

console.log(`Card matching, Swift (PaymentStore.matchAccount), ${cases.length} cases`)
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-applepay-'))
try {
  const input = path.join(dir, 'input.json')
  writeFileSync(input, JSON.stringify({ sets: options, cards: cases.map((c) => ({ accounts: c.accounts, card: c.card })) }))
  writeFileSync(
    path.join(dir, 'main.swift'),
    `import Foundation
struct Input: Decodable {
  struct Card: Decodable { var accounts: String; var card: String? }
  var sets: [String: [PaymentStore.AccountOption]]
  var cards: [Card]
}
let input = try! JSONDecoder().decode(Input.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let ids: [String?] = input.cards.map { PaymentStore.matchAccount(card: $0.card, accounts: input.sets[$0.accounts] ?? [])?.id }
print(String(data: try! JSONSerialization.data(withJSONObject: ids.map { $0 as Any? ?? NSNull() }), encoding: .utf8)!)
`
  )
  let binary = null
  try {
    binary = path.join(dir, 'match')
    execFileSync('xcrun', ['swiftc', '-O', '-o', binary, SHARED, path.join(dir, 'main.swift')], { stdio: ['ignore', 'ignore', 'pipe'] })
  } catch (e) {
    const message = e.stderr?.toString() ?? e.message
    if (/unable to find utility|not found|ENOENT/.test(message)) {
      console.log('  SKIP swiftc not available (install Xcode command line tools)')
      binary = null
    } else {
      fail(`PaymentShared.swift doesn't compile:\n${message}`)
      binary = null
    }
  }
  if (binary) {
    const got = JSON.parse(execFileSync(binary, [input]).toString())
    let swiftFailures = 0
    cases.forEach((c, i) => {
      if (got[i] !== c.expect) {
        swiftFailures++
        fail(`${show(c)}, got ${JSON.stringify(got[i])} (${c.why})`)
      }
    })
    if (!swiftFailures) console.log('  ok   all')
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
