#!/usr/bin/env node
// Checks the installment plan math (utils/installments.js) on the contract's 8 cases, the same
// ones the API's src/lib/installments.ts runs. Today is 2026-12-25 unless a case says otherwise;
// cutoff day 15, due day 5.
// Run: npm run check:installments
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const {
  baseInstallment, cardInstallments, dueDateAfter, firstStatement, hasPendingPayments, isValidInstallmentAmount,
  importedPlan, latestStatement, planSummary, samePlanTerms, showsCardInstallments, statementDate, statementDays,
} = await import(pathToFileURL(path.join(root, 'utils/installments.js')).href)

let failures = 0
let cases = 0
const eq = (actual, expected, message) => {
  if (actual !== expected) {
    failures++
    console.log(`    FAIL ${message}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`)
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

const TODAY = '2026-12-25'
const CUTOFF = 15
const DUE = 5
const plan = (date, amount, installments, extra = {}) => ({
  date, amount, installments, installmentAmount: null, installmentsSettledAt: null, ...extra,
})

scenario('1. Bought the day before the cutoff, 12 MSI', () => {
  const tx = plan('2026-10-14', 12000, 12)
  const s = planSummary(tx, CUTOFF, TODAY)
  eq(s.first, '2026-10-15', 'first statement')
  eq(s.paid, 3, 'paid')
  eq(s.remaining, 9000, 'remaining')
  eq(s.last, '2027-09-15', 'last statement')
  eq(s.monthly, 1000, 'monthly')
  eq(s.withInterest, false, 'no interest')
  const card = cardInstallments([tx], CUTOFF, DUE, TODAY)
  eq(card.statement, '2026-12-15', 'S')
  eq(card.due, 1000, 'due on S')
  eq(card.dueDate, '2027-01-05', 'due date')
})

scenario('2. Bought on the cutoff day: it goes on that statement', () => {
  eq(firstStatement('2026-10-15', CUTOFF), '2026-10-15', 'first statement')
})

scenario('3. Bought the day after the cutoff', () => {
  const s = planSummary(plan('2026-10-16', 12000, 12), CUTOFF, TODAY)
  eq(s.first, '2026-11-15', 'first statement')
  eq(s.paid, 2, 'paid')
  eq(s.remaining, 10000, 'remaining')
})

scenario('4. Cutoff 31 in February, then March', () => {
  eq(firstStatement('2027-02-10', 31), '2027-02-28', 'first statement')
  eq(statementDate('2027-02-10', 31, 2), '2027-03-31', 'second statement')
})

scenario('5. 1000 in 3: the last payment takes the cent', () => {
  const tx = plan('2026-10-14', 1000, 3)
  eq(baseInstallment(1000, 3), 333.33, 'base')
  const s = planSummary(tx, CUTOFF, TODAY)
  eq(s.amounts[2], 333.34, 'last payment')
  eq(s.paid, 3, 'paid')
  eq(s.remaining, 0, 'remaining')
  const earlier = planSummary(tx, CUTOFF, '2026-11-20')
  eq(earlier.paid, 2, 'paid on 2026-11-20')
  eq(earlier.remaining, 333.34, 'remaining on 2026-11-20')
})

scenario('6. With interest: 1150 a month', () => {
  const s = planSummary(plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }), CUTOFF, TODAY)
  eq(s.total, 13800, 'total')
  eq(s.interest, 1800, 'interest')
  eq(s.withInterest, true, 'with interest')
  eq(s.paid, 3, 'paid')
  eq(s.remaining, 10350, 'remaining')
})

scenario('7. Like 1, settled on 2026-12-20', () => {
  const tx = plan('2026-10-14', 12000, 12, { installmentsSettledAt: '2026-12-20' })
  const s = planSummary(tx, CUTOFF, TODAY)
  eq(s.paid, 12, 'paid')
  eq(s.remaining, 0, 'remaining')
  eq(s.next, null, 'no next payment')
  const card = cardInstallments([tx], CUTOFF, DUE, TODAY)
  eq(card.due, 0, 'not in what is due')
  eq(card.remaining, 0, 'nothing left on the card')
})

scenario('8. Bought after S: nothing due yet', () => {
  const tx = plan('2026-12-20', 12000, 12)
  const s = planSummary(tx, CUTOFF, TODAY)
  eq(s.first, '2027-01-15', 'first statement')
  eq(s.paid, 0, 'paid')
  eq(s.remaining, 12000, 'remaining')
  const card = cardInstallments([tx], CUTOFF, DUE, TODAY)
  eq(card.statement, '2026-12-15', 'S')
  eq(card.due, 0, 'not in what is due')
})

// Beyond the contract's table: the card sums its plans, and a stored amount equal to the base
// is still MSI
scenario('Card with plans 1, 6, 7 and 8 together', () => {
  const plans = [
    plan('2026-10-14', 12000, 12),
    plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }),
    plan('2026-10-14', 12000, 12, { installmentsSettledAt: '2026-12-20' }),
    plan('2026-12-20', 12000, 12),
  ]
  const card = cardInstallments(plans, CUTOFF, null, TODAY)
  eq(card.due, 2150, 'due on S')
  eq(card.dueCount, 2, 'plans due on S')
  eq(card.remaining, 9000 + 10350 + 12000, 'remaining')
  eq(card.dueDate, null, 'no due date without dueDay')
  eq(card.plans.length, 3, 'active plans')
})

// The API's "around the edges" cases (test/installments.test.ts), the same here
scenario('A stored amount is every payment, and MSI within a cent of the base', () => {
  const s = planSummary(plan('2026-10-14', 1000, 3, { installmentAmount: 333.34 }), CUTOFF, TODAY)
  eq(s.withInterest, false, 'no interest at 333.34')
  eq(s.interest, 0, 'interest at 333.34')
  eq(s.amounts.join(), '333.34,333.34,333.34', 'payments at 333.34')
  eq(s.monthly, 333.34, 'monthly at 333.34')
  eq(planSummary(plan('2026-10-14', 1000, 3, { installmentAmount: 333.35 }), CUTOFF, TODAY).interest, 0.05, 'interest at 333.35')
})

scenario('Adds up every active plan due on the last statement', () => {
  const plans = [plan('2026-10-14', 12000, 12), plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }), plan('2026-12-01', 600, 3)]
  const card = cardInstallments(plans, CUTOFF, null, TODAY)
  eq(card.statement, '2026-12-15', 'S')
  eq(card.dueDate, null, 'no due date')
  eq(card.due, 1000 + 1150 + 200, 'due on S')
})

scenario('The last cutoff and the due date across months and years', () => {
  eq(latestStatement(15, '2026-12-15'), '2026-12-15', 'on the cutoff day')
  eq(latestStatement(15, '2026-12-14'), '2026-11-15', 'the day before')
  eq(latestStatement(31, '2027-03-01'), '2027-02-28', 'cutoff 31 after February')
  eq(latestStatement(20, '2027-01-05'), '2026-12-20', 'across the year')
  eq(dueDateAfter('2026-12-15', 5), '2027-01-05', 'due 5')
  eq(dueDateAfter('2026-12-05', 25), '2026-12-25', 'due later the same month')
  eq(dueDateAfter('2027-01-15', 31), '2027-01-31', 'due 31')
  eq(dueDateAfter('2027-01-31', 30), '2027-02-28', 'due 30 in February')
})

scenario('Crosses a year and a leap February', () => {
  eq(firstStatement('2027-12-20', 15), '2028-01-15', 'next year')
  eq([1, 2, 3].map((k) => statementDate('2028-01-31', 30, k)).join(), '2028-02-29,2028-03-30,2028-04-30', 'leap February')
})

scenario('The next statement while the plan runs, none once it ends', () => {
  eq(planSummary(plan('2026-10-14', 12000, 12), CUTOFF, TODAY).next, '2027-01-15', 'next')
  const done = planSummary(plan('2025-01-10', 1200, 3), CUTOFF, TODAY)
  eq(done.paid, 3, 'finished: paid')
  eq(done.remaining, 0, 'finished: remaining')
  eq(done.next, null, 'finished: no next')
})

scenario('A monthly amount from the base up to the price', () => {
  eq(isValidInstallmentAmount(1000, 3, 333.33), true, '333.33')
  eq(isValidInstallmentAmount(1000, 3, 333.32), false, '333.32')
  eq(isValidInstallmentAmount(1000, 3, 1000), true, '1000')
  eq(isValidInstallmentAmount(1000, 3, 1000.01), false, '1000.01')
})

scenario('Only a plan with payments to go keeps the cutoff day', () => {
  eq(hasPendingPayments(plan('2026-10-14', 12000, 12), CUTOFF, TODAY), true, 'running')
  eq(hasPendingPayments(plan('2025-01-10', 1200, 3), CUTOFF, TODAY), false, 'finished')
  eq(hasPendingPayments(plan('2026-10-14', 12000, 12, { installmentsSettledAt: '2026-12-20' }), CUTOFF, TODAY), false, 'settled')
  eq(hasPendingPayments(plan('2026-10-14', 12000, 12), null, TODAY), false, 'no cutoff day')
})

scenario("A statement's dates as its card's days (/bank-parse)", () => {
  const both = statementDays({ cutoffDate: '2026-11-15', dueDate: '2026-12-05' })
  eq(both?.cutoffDay, 15, 'cutoff 15')
  eq(both?.dueDay, 5, 'due 5')
  eq(statementDays({ cutoffDate: '2026-11-30', dueDate: null })?.dueDay, null, 'no due date')
  eq(statementDays({ cutoffDate: null, dueDate: '2026-12-05' }), null, 'no cutoff date: nothing')
  eq(statementDays(null), null, 'no statement')
  eq(statementDays({ cutoffDate: '2026-11-15T00:00:00Z' }), null, 'not YYYY-MM-DD')
})

scenario("A statement row's plan", () => {
  eq(importedPlan({ installments: 12 }, 12000)?.installments, 12, '12 MSI')
  eq(importedPlan({ installments: 12 }, 12000)?.installmentAmount, null, 'no interest: automatic')
  eq(importedPlan({ installments: 12, installmentAmount: 1150 }, 12000)?.installmentAmount, 1150, 'with interest keeps it')
  eq(importedPlan({ installments: 3, installmentAmount: 333.34 }, 1000)?.installmentAmount, null, 'within a cent: automatic')
  eq(importedPlan({ installments: 12, installmentAmount: 13000 }, 12000)?.installmentAmount, null, 'over the price: automatic')
  eq(importedPlan({ installments: 1 }, 500), null, '1 month: none')
  eq(importedPlan({}, 500), null, 'no plan')
})

scenario('The same plan whatever its stored amount says (a note edit keeps Liquidar)', () => {
  const stored = plan('2026-10-14', 12000, 12, { installmentAmount: 1000, installmentsSettledAt: '2026-12-20' })
  // The form loads a base amount as an empty field and saves it as null: still the same plan
  eq(samePlanTerms(stored, { amount: 12000, installments: 12, installmentAmount: null }), true, '1000 stored = automatic')
  eq(samePlanTerms(plan('2026-10-14', 1000, 3, { installmentAmount: 333.34 }), { amount: 1000, installments: 3, installmentAmount: null }), true, 'within a cent = automatic')
  eq(samePlanTerms(stored, { amount: 12000, installments: 12, installmentAmount: 1150 }), false, 'with interest now: changed')
  eq(samePlanTerms(plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }), { amount: 12000, installments: 12, installmentAmount: 1150 }), true, 'same interest')
  eq(samePlanTerms(plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }), { amount: 12000, installments: 12, installmentAmount: null }), false, 'interest taken off: changed')
  eq(samePlanTerms(stored, { amount: 12000, installments: 6, installmentAmount: null }), false, 'other months')
  eq(samePlanTerms(stored, null), false, 'plan taken off')
  eq(samePlanTerms(plan('2026-10-14', 12000, 12, { installmentAmount: 1150 }), { amount: 12500, installments: 12, installmentAmount: 1150 }), true, 'new price, same monthly with interest')
})

scenario("The month of a plan's last payment still shows what's due", () => {
  // 3000 over 3, bought the day before the cutoff: statements 2026-10-15, 11-15, 12-15
  const card = cardInstallments([plan('2026-10-14', 3000, 3)], CUTOFF, DUE, TODAY)
  eq(card.due, 1000, 'due on S: the last payment')
  eq(card.plans.length, 0, 'no plan left to list')
  eq(card.remaining, 0, 'nothing left')
  eq(showsCardInstallments(card), true, 'the box shows')
  eq(showsCardInstallments(cardInstallments([plan('2026-09-14', 3000, 3)], CUTOFF, DUE, TODAY)), false, 'a month later: gone')
  eq(showsCardInstallments(cardInstallments([plan('2026-10-14', 12000, 12)], CUTOFF, DUE, TODAY)), true, 'running plan')
  eq(showsCardInstallments(null), false, 'no cutoff day')
})

console.log(failures ? `\n${failures} failure(s) in ${cases} cases` : `\nAll ${cases} cases pass`)
process.exit(failures ? 1 : 0)
