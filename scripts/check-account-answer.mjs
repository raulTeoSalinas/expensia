#!/usr/bin/env node
// Checks utils/accountAnswer.js: which typed answers to the chat's "which account is this from?"
// count as picking an account, and which are something else. The accounts are made up.
// Run: npm run check:account-answer
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const { accountFromAnswer } = await import(pathToFileURL(path.join(root, 'utils/accountAnswer.js')).href)

const choices = [
  { accountId: 'a1', name: 'BBVA Nómina' },
  { accountId: 'a2', name: 'Nu' },
  { accountId: 'a3', name: 'Amex Platinum' },
  { accountId: 'a4', name: 'Efectivo' },
]
const twoNu = [
  { accountId: 'b1', name: 'Nu Débito' },
  { accountId: 'b2', name: 'Nu Crédito' },
  { accountId: 'b3', name: 'Santander' },
]

let failures = 0
const cases = [
  // [text, choices, expected accountId or null, why]
  ['Nu', choices, 'a2', 'the name alone'],
  ['nu', choices, 'a2', 'any case'],
  ['Es de Nu', choices, 'a2', 'with filler words'],
  ['es de bbva', choices, 'a1', 'part of a longer name'],
  ['BBVA Nomina', choices, 'a1', 'without the accent'],
  ['la de BBVA nómina.', choices, 'a1', 'with punctuation'],
  ['Amex', choices, 'a3', 'first word of the name'],
  ['efectivo', choices, 'a4', 'one word'],
  ["It's from Amex", choices, 'a3', 'English filler'],
  ['¿Cuánto debo en Nu?', choices, null, 'a question that mentions an account'],
  ['¿Cuánto gasté este mes?', choices, null, 'something else'],
  ['Registra esto', choices, null, 'an instruction'],
  ['es de', choices, null, 'only filler'],
  ['', choices, null, 'empty'],
  ['Banorte', choices, null, 'an account not offered'],
  ['Nu', twoNu, null, 'a name that fits two accounts'],
  ['Nu Crédito', twoNu, 'b2', 'the full name of one of them'],
  ['la de crédito', twoNu, 'b2', 'the word that tells them apart'],
  ['Nu', [], null, 'no accounts offered'],
]
for (const [text, list, expected, why] of cases) {
  const got = accountFromAnswer(text, list)?.accountId ?? null
  if (got !== expected) {
    failures++
    console.log(`  FAIL ${JSON.stringify(text)} (${why}): got ${got}, expected ${expected}`)
  }
}
console.log(failures ? `\n${failures} of ${cases.length} failed` : `All ${cases.length} cases pass`)
process.exit(failures ? 1 : 0)
