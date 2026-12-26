import { baseInstallment, hasPlan, interestOf, isValidInstallments, storedInstallmentAmount } from './installments'

// Compras a meses in the chat's drafts (contract: side-session notes, contrato-chat-msi.md). A
// draft transaction may carry installments (2..48, null = a regular expense) and installmentAmount
// (the bank's monthly payment, only with interest; null for MSI). The app saves the plan the way
// the form a meses does (addTransaction / editTransaction's `plan`).

const cents = (n) => Math.round(Number(n) * 100)

/**
 * A draft transaction's plan as its card shows it: { months, monthly, withInterest, extra } (extra:
 * what it costs over the price), or null without one (and for drafts from before the feature).
 */
export function draftPlan(tx) {
  const months = tx?.installments != null ? Number(tx.installments) : 0
  const price = Math.abs(Number(tx?.amount))
  if (!isValidInstallments(months) || !(price > 0)) return null
  const typed = tx.installmentAmount != null ? Number(tx.installmentAmount) : null
  const extra = interestOf(price, months, typed)
  return { months, monthly: extra > 0 ? typed : baseInstallment(price, months), withInterest: extra > 0, extra }
}

/** Whether an edit draft touches the plan (sets, changes or takes it off) */
export const editsPlan = (changes) => !!changes && ('installments' in changes || 'installmentAmount' in changes)

/**
 * The `plan` to save a draft with. create: { installments, installmentAmount } or null. edit: that
 * when its changes set or change the plan, null when they take it off, and undefined when they
 * leave it alone (the row keeps it as it is: a Liquidar isn't undone by changing the note).
 */
export function planToSave(draft) {
  const tx = draft?.transaction ?? {}
  // The monthly payment kept only with interest, as the form stores it (MSI: null)
  const asPlan = () => (hasPlan(tx) ? planFieldsOf(tx) : null)
  if (draft?.kind !== 'edit') return asPlan()
  if (!editsPlan(draft.changes)) return undefined
  if ('installments' in draft.changes && draft.changes.installments == null) return null
  return asPlan()
}

/**
 * Whether Confirmar asks for the card's cutoff day first: the draft sets a plan on a credit card
 * that has no cutoff day on this phone. The phone decides, whatever the draft's needsCutoff says.
 */
export const needsCutoffDay = (plan, account) => !!plan && !!account?.isCC && !account.cutoffDay

// ─── The plan's two fields in the drafts' row checks (services/chatDrafts) ───

export const PLAN_FIELDS = ['installments', 'installmentAmount']

/**
 * A row's or a draft's plan fields as they are stored: numbers or null, the monthly payment only
 * with interest (a "monthly payment" that is the automatic one is MSI: null)
 */
export function planFieldsOf(row) {
  const months = row?.installments != null ? Number(row.installments) : null
  if (months == null || months < 2) return { installments: null, installmentAmount: null }
  const typed = row.installmentAmount != null ? Number(row.installmentAmount) : null
  return { installments: months, installmentAmount: storedInstallmentAmount(Math.abs(Number(row.amount)), months, typed) }
}

/** Whether two values of a plan field are the same (to the cent for the monthly payment) */
export const samePlanField = (key, a, b) =>
  key === 'installmentAmount' ? (a == null ? null : cents(a)) === (b == null ? null : cents(b)) : (a ?? null) === (b ?? null)
