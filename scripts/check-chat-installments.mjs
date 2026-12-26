#!/usr/bin/env node
// Checks compras a meses in the chat's drafts (utils/chatPlan.js, contract: contrato-chat-msi.md):
// what the card shows, the plan Confirmar saves, when it asks for the cutoff day first, and how a
// row's plan compares with a draft's. The drafts are made up and follow the contract's shape.
// Run: npm run check:chat-installments
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
// utils/chatPlan.js as it is, its import of ./installments pointed at the file
const dir = mkdtempSync(path.join(tmpdir(), 'expensia-chat-plan-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const file = path.join(dir, 'chatPlan.mjs')
writeFileSync(file, readFileSync(path.join(root, 'utils/chatPlan.js'), 'utf8')
  .replace("from './installments'", `from '${pathToFileURL(path.join(root, 'utils/installments.js')).href}'`))
const { draftPlan, editsPlan, needsCutoffDay, planFieldsOf, planToSave, samePlanField } = await import(pathToFileURL(file).href)

let failures = 0
let cases = 0
const eq = (actual, expected, message) => {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) {
    failures++
    console.log(`    FAIL ${message}: got ${a}, expected ${e}`)
  }
}
function scenario(name, fn) {
  cases++
  console.log(`  ${name}`)
  try {
    fn()
  } catch (e) {
    failures++
    console.log(`    FAIL threw: ${e.stack ?? e}`)
  }
}

// A made-up purchase on a made-up card
const tx = (extra = {}) => ({ type: 'e', amount: 12000, accountId: 'card-1', date: '2027-01-10', description: 'Pantalla', globalCategoryId: 'shopping', customCategoryId: null, ...extra })
const create = (extra) => ({ id: 'draft-1', kind: 'create', transaction: tx(extra) })
const edit = (changes, before = {}, after = {}) => ({ id: 'draft-2', kind: 'edit', transactionId: 'row-1', changes, before: tx(before), transaction: tx(after) })

scenario('the card: MSI, with interest, and none', () => {
  eq(draftPlan(tx({ installments: 12, installmentAmount: null })), { months: 12, monthly: 1000, withInterest: false, extra: 0 }, '12 MSI: price ÷ 12')
  eq(draftPlan(tx({ installments: 12, installmentAmount: 1150 })), { months: 12, monthly: 1150, withInterest: true, extra: 1800 }, '12 meses at 1,150: 1,800 more')
  eq(draftPlan(tx({ installments: 12, installmentAmount: 1000 })), { months: 12, monthly: 1000, withInterest: false, extra: 0 }, 'a monthly payment that is the base: MSI')
  eq(draftPlan(tx({ amount: 1000, installments: 3, installmentAmount: null })).monthly, 333.33, 'cents cut as the form does')
  eq(draftPlan(tx({ installments: null })), null, 'installments null: a regular expense')
  eq(draftPlan(tx()), null, 'an old draft without the fields: no plan')
  eq(draftPlan(tx({ installments: 1 })), null, 'fewer than 2 months: no plan')
  eq(draftPlan(tx({ installments: 49 })), null, 'more than 48: no plan')
})

scenario('the plan Confirmar saves for a new purchase', () => {
  eq(planToSave(create({ installments: 12, installmentAmount: null })), { installments: 12, installmentAmount: null }, 'MSI')
  eq(planToSave(create({ installments: 12, installmentAmount: 1150 })), { installments: 12, installmentAmount: 1150 }, 'with interest')
  eq(planToSave(create({ installments: 12, installmentAmount: 1000 })), { installments: 12, installmentAmount: null }, 'the base as the monthly payment is stored as MSI')
  eq(planToSave(create({ installments: null })), null, 'none')
  eq(planToSave(create()), null, 'an old draft: none')
})

scenario('the plan Confirmar saves for an edit', () => {
  eq(planToSave(edit({ installments: 12 }, { installments: null }, { installments: 12, installmentAmount: null })), { installments: 12, installmentAmount: null }, 'sets 12 MSI')
  eq(planToSave(edit({ installments: 6 }, { installments: 12 }, { installments: 6, installmentAmount: null })), { installments: 6, installmentAmount: null }, 'changes the months')
  eq(planToSave(edit({ installmentAmount: 1150 }, { installments: 12 }, { installments: 12, installmentAmount: 1150 })), { installments: 12, installmentAmount: 1150 }, 'changes only the monthly payment')
  eq(planToSave(edit({ installments: null }, { installments: 12 }, { installments: null, installmentAmount: null })), null, 'takes the plan off')
  eq(planToSave(edit({ description: 'Pantalla sala' }, { installments: 12 }, { installments: 12 })), undefined, 'leaves it alone: kept as it is')
  eq(editsPlan({ description: 'x' }), false, 'a note change does not touch the plan')
  eq(editsPlan({ installments: null }), true, 'taking it off touches it')
})

scenario('the cutoff day comes first only when the phone lacks it', () => {
  const plan = { installments: 12, installmentAmount: null }
  eq(needsCutoffDay(plan, { isCC: 1, cutoffDay: null }), true, 'a card without a cutoff day')
  eq(needsCutoffDay(plan, { isCC: 1, cutoffDay: 15 }), false, 'a card with one (even if the draft said needsCutoff)')
  eq(needsCutoffDay(null, { isCC: 1, cutoffDay: null }), false, 'no plan: never')
  eq(needsCutoffDay(undefined, { isCC: 1, cutoffDay: null }), false, 'an edit that keeps the plan: never')
  eq(needsCutoffDay(plan, { isCC: 0, cutoffDay: null }), false, 'not a card: the save drops the plan, no sheet')
})

scenario('a row\'s plan against a draft\'s', () => {
  eq(planFieldsOf({ amount: 12000, installments: 12, installmentAmount: null }), { installments: 12, installmentAmount: null }, 'MSI row')
  eq(planFieldsOf({ amount: 12000, installments: 12, installmentAmount: 1150 }), { installments: 12, installmentAmount: 1150 }, 'with interest')
  eq(planFieldsOf({ amount: 12000, installments: null, installmentAmount: null }), { installments: null, installmentAmount: null }, 'none')
  eq(planFieldsOf({ amount: 12000 }), { installments: null, installmentAmount: null }, 'an old draft: none')
  eq(samePlanField('installmentAmount', 1150, 1150.004), true, 'to the cent')
  eq(samePlanField('installmentAmount', null, 1150), false, 'MSI against interest')
  eq(samePlanField('installments', 12, null), false, 'a plan against none')
  eq(samePlanField('installments', undefined, null), true, 'missing is none')
})

console.log(failures ? `\n${failures} failed in ${cases} cases` : `\nAll ${cases} cases pass`)
process.exit(failures ? 1 : 0)
