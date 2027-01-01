import { queryOneSQL, querySQL } from './db'
import { matchesId } from './aiContext'
import Category from '@utils/category'
import { PLAN_FIELDS, planFieldsOf, samePlanField } from '@utils/chatPlan'

// The chat's drafts (contract: side-session notes, contrato-chat-borradores.md). The server only
// proposes a transaction; the app shows it, the user confirms, and the app saves it its usual way.
// Every id in a draft is the server's: an account's or custom category's backendId, a
// transaction's backendId. Global categories use the same id on both sides.

/**
 * What the request tells the server: this app shows drafts, transfers and card payments, and
 * balance adjustments (contrato-chat-transferencias-ajustes.md); it sends an image or a PDF, and
 * reviews several drafts at once (contrato-chat-imagenes-lotes-pdf.md); a purchase's draft may be
 * a meses (contrato-chat-msi.md, utils/chatPlan)
 */
// image_account: when an image's account isn't clear the chat asks with buttons (attachmentRequest),
// and the app sends the same image again with the account picked
export const CHAT_FEATURES = ['drafts', 'transfers', 'adjustments', 'images', 'batch', 'pdf', 'installments', 'image_account']

/** The kinds of draft this app can show; any other gets no card */
export const DRAFT_KINDS = ['create', 'edit', 'transfer', 'adjust']

/** The id of the newest message carrying a draft or a batch: only its card can still be answered */
export function latestDraftId(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].draft || messages[i].batch) return messages[i].id
  return null
}

/**
 * What the next request says about a draft. A newer draft replaced an older unanswered one,
 * which was never saved and can't be anymore: "cancelled".
 */
export function draftStatusOf(message, latestId) {
  if (message.draftStatus) return message.draftStatus
  return message.id === latestId ? 'pending' : 'cancelled'
}

/**
 * A message as the API takes it: a draft goes back as it came, with its status; a batch with its
 * status and the ids saved from it. An attachment goes only with the message it was sent in (see
 * the chat's send); in the history it is a short note, so it is never sent twice.
 */
export function toApiMessage(message, latestId) {
  if (message.role === 'user') {
    const note = message.attachment ? attachmentNote(message.attachment) : null
    return { role: 'user', content: note ? (message.content ? `${note} ${message.content}` : note) : message.content }
  }
  const base = { role: message.role, content: message.content }
  if (message.batch) {
    // Each draft cut to what the server reads; it saved one or more means confirmed, whatever the
    // card says (rows saved from the sheet's forms, then Cancelar)
    const savedIds = message.savedIds ?? []
    const drafts = message.batch.drafts.slice(0, 300).map((d) => ({
      id: d.id,
      kind: d.kind,
      transaction: { type: d.transaction?.type, amount: d.transaction?.amount, accountId: d.transaction?.accountId, date: d.transaction?.date },
    }))
    return { ...base, drafts, draftStatus: savedIds.length ? 'confirmed' : draftStatusOf(message, latestId), savedIds }
  }
  if (!message.draft) return base
  return { ...base, draft: message.draft, draftStatus: draftStatusOf(message, latestId) }
}

/** "[imagen]" / "[PDF]": what an attachment leaves in the history (never its name or contents) */
export const attachmentNote = (attachment) => (attachment?.type === 'pdf' ? '[PDF]' : '[imagen]')

/**
 * The local rows for a draft transaction's server ids. `complete` is false when its account or
 * category isn't on this phone (deleted, or the sync is behind): the form opens to pick it.
 */
export function localRefs(tx, accounts, customCats) {
  const account = accounts.find((a) => matchesId(a, tx.accountId)) ?? null
  const custom = tx.customCategoryId ? customCats.find((c) => matchesId(c, tx.customCategoryId)) ?? null : null
  const categoryOk = tx.customCategoryId ? !!custom : Category.some((c) => c.id === tx.globalCategoryId)
  return { account, custom, complete: !!account && categoryOk }
}

/** The values addTransaction / editTransaction take, with local ids (refs from localRefs) */
export function localValues(tx, refs) {
  return {
    type: tx.type,
    amount: String(tx.amount),
    accountId: refs.account.id,
    date: tx.date,
    globalCategoryId: tx.customCategoryId ? null : tx.globalCategoryId,
    customCategoryId: refs.custom?.id ?? null,
    description: tx.description ?? '',
  }
}

/** The accounts and custom categories as they are on this phone now, e.g. right after a sync */
export async function freshLists() {
  const [accounts, customCats] = await Promise.all([
    querySQL('SELECT * FROM accounts'),
    querySQL('SELECT * FROM custom_categories'),
  ])
  return { accounts, customCats }
}

/** The local transaction the server calls `backendId`, or null when it isn't on this phone */
export function findByBackendId(backendId) {
  return queryOneSQL('SELECT * FROM transactions WHERE backendId = ?', [backendId])
}

const cents = (n) => Math.round(Number(n) * 100)
const serverId = (row) => row?.backendId ?? (row ? String(row.id) : null)

// A local row in the draft's terms: server ids for its account and custom category
function asServer(row, accounts, customCats) {
  const account = accounts.find((a) => String(a.id) === String(row.accountId))
  const custom = row.customCategoryId ? customCats.find((c) => String(c.id) === String(row.customCategoryId)) : null
  return {
    type: row.type,
    amount: row.amount,
    date: row.date,
    description: row.description ?? '',
    accountId: serverId(account),
    globalCategoryId: row.globalCategoryId ?? null,
    customCategoryId: row.customCategoryId ? serverId(custom) : null,
    ...planFieldsOf(row),
  }
}

const FIELDS = ['type', 'amount', 'date', 'description', 'accountId', 'globalCategoryId', 'customCategoryId']
const same = (key, a, b) =>
  PLAN_FIELDS.includes(key)
    ? samePlanField(key, a, b)
    : key === 'amount' ? cents(a) === cents(b) : key === 'description' ? (a ?? '').trim() === (b ?? '').trim() : (a ?? null) === (b ?? null)
// The plan's fields count only where the draft has them: drafts from before compras a meses don't
const withPlan = (expected) => [...FIELDS, ...PLAN_FIELDS.filter((key) => key in (expected ?? {}))]

/**
 * Whether a local row has `expected`'s values (a draft's `before`, or its `changes`), in server
 * ids. `only` limits the check to some fields.
 */
export function rowMatches(row, expected, accounts, customCats, only = withPlan(expected)) {
  if (!row || !expected) return false
  const mine = asServer(row, accounts, customCats)
  return only.every((key) => same(key, mine[key], expected[key]))
}

/** Whether an edit draft's changes are in the row now (saved from its card or from the form) */
export function changesApplied(row, changes, accounts, customCats) {
  const keys = Object.keys(changes ?? {}).filter((k) => FIELDS.includes(k) || PLAN_FIELDS.includes(k))
  return keys.length > 0 && rowMatches(row, changes, accounts, customCats, keys)
}

/** Whether a local row now differs from an earlier read of it (both in local ids) */
export function rowChanged(before, now) {
  if (!before || !now) return false
  const [was, is] = [planFieldsOf(before), planFieldsOf(now)]
  return FIELDS.some((key) => !same(key, now[key], before[key])) || PLAN_FIELDS.some((key) => !same(key, is[key], was[key]))
}

/** The local row a draft for a new transaction was saved as (its id is the draft's), or null */
export function createdRow(draftId) {
  return queryOneSQL('SELECT * FROM transactions WHERE id = ?', [draftId])
}

/**
 * A draft as it was saved from the form (Editar, or a row to check), where the user may have
 * changed anything. Its transaction is the saved row in server ids, an edit's changes are what now
 * differs from `before`, and the labels name the saved account and category. The card shows it and
 * the next request echoes it (same id, same kind), so the model's note says what was saved.
 */
export function savedDraft(draft, row, accounts, customCats, lang) {
  const mine = asServer(row, accounts, customCats)
  const transaction = {
    ...mine,
    amount: Number(mine.amount),
    date: String(mine.date ?? '').slice(0, 10),
    accountId: mine.accountId ?? draft.transaction?.accountId ?? null,
  }
  const account = accounts.find((a) => String(a.id) === String(row.accountId))
  const custom = row.customCategoryId ? customCats.find((c) => String(c.id) === String(row.customCategoryId)) : null
  const global = Category.find((c) => c.id === row.globalCategoryId)
  const category = custom?.name ?? (global ? (lang === 'en' ? global.nameEN : global.nameES) : draft.labels?.category)
  const next = { ...draft, transaction, labels: { ...draft.labels, account: account?.name ?? draft.labels?.account, category } }
  if (draft.kind !== 'edit' || !draft.before) return next

  // An edit's changes, from what was saved: the category's two keys go together, and so do the plan's
  const changed = withPlan(draft.before).filter((key) => !same(key, transaction[key], draft.before[key]))
  if (changed.includes('globalCategoryId') || changed.includes('customCategoryId')) {
    changed.push('globalCategoryId', 'customCategoryId')
  }
  if (changed.some((key) => PLAN_FIELDS.includes(key))) changed.push(...PLAN_FIELDS)
  next.changes = Object.fromEntries([...new Set(changed)].map((key) => [key, transaction[key]]))
  return next
}

/** The form's route params for a draft transaction: the ones the voice flow uses, in server ids */
export function formParams(tx) {
  const params = {
    typeTrans: tx.type,
    prefillAmount: String(tx.amount),
    prefillAccountId: tx.accountId ?? undefined,
    prefillGlobalCategoryId: tx.customCategoryId ? undefined : tx.globalCategoryId ?? undefined,
    prefillCustomCategoryId: tx.customCategoryId ?? undefined,
    prefillDate: tx.date ?? undefined,
    prefillDescription: tx.description ?? '',
    // A purchase a meses: the form opens with "A meses" on
    ...planParams(planFieldsOf(tx)),
  }
  Object.keys(params).forEach((k) => params[k] === undefined && delete params[k])
  return params
}

// The form's plan params: the months ('0' takes the plan off) and, with interest, the monthly payment
function planParams({ installments, installmentAmount }, off = false) {
  if (installments == null) return off ? { prefillInstallments: '0' } : {}
  return { prefillInstallments: String(installments), ...(installmentAmount != null ? { prefillInstallmentAmount: String(installmentAmount) } : {}) }
}

const CHANGE_PARAMS = {
  type: 'typeTrans',
  amount: 'prefillAmount',
  accountId: 'prefillAccountId',
  globalCategoryId: 'prefillGlobalCategoryId',
  customCategoryId: 'prefillCustomCategoryId',
  date: 'prefillDate',
  description: 'prefillDescription',
}

/**
 * The edit form's params for only what an edit draft changes. Its row changed since the draft, so
 * the form keeps the row as it is now and lays the proposed change on top, never older values.
 */
export function changeParams(changes = {}) {
  const params = {}
  for (const [key, param] of Object.entries(CHANGE_PARAMS)) {
    if (key in changes && changes[key] != null) params[param] = String(changes[key])
  }
  if ('description' in changes) params.prefillDescription = changes.description ?? ''
  if ('installments' in changes) {
    Object.assign(params, planParams({ installments: changes.installments ?? null, installmentAmount: changes.installmentAmount ?? null }, true))
  } else if (changes.installmentAmount != null) {
    params.prefillInstallmentAmount = String(changes.installmentAmount)
  }
  return params
}

// ─── Transfers and card payments ─────────────────────────────────────────────

/** A transfer draft's two accounts on this phone; `complete` when both are here and differ */
export function transferRefs(transfer, accounts) {
  const from = accounts.find((a) => matchesId(a, transfer?.fromAccountId)) ?? null
  const to = accounts.find((a) => matchesId(a, transfer?.toAccountId)) ?? null
  return { from, to, complete: !!from && !!to && String(from.id) !== String(to.id) }
}

/** The halves a transfer draft was saved as: their transferId is the draft's id */
export function transferRows(draftId) {
  return querySQL('SELECT * FROM transactions WHERE transferId = ?', [draftId])
}

/**
 * A transfer draft as it was saved (from its card, or from the transfer form, where the user may
 * have changed the accounts, the amount or the day): the card shows it and the next request echoes
 * it, so the model's note says what was saved. null until both halves are there.
 */
export function savedTransfer(draft, rows, accounts) {
  const out = rows.find((r) => r.globalCategoryId === 'transfer_out')
  const into = rows.find((r) => r.globalCategoryId === 'transfer_in')
  if (!out || !into) return null
  const from = accounts.find((a) => String(a.id) === String(out.accountId))
  const to = accounts.find((a) => String(a.id) === String(into.accountId))
  const transfer = {
    ...draft.transfer,
    fromAccountId: serverId(from) ?? draft.transfer?.fromAccountId ?? null,
    toAccountId: serverId(to) ?? draft.transfer?.toAccountId ?? null,
    amount: Number(out.amount),
    date: String(out.date ?? '').slice(0, 10),
  }
  const isCardPayment = from && to ? !!to.isCC && !from.isCC : !!draft.isCardPayment
  return { ...draft, transfer, isCardPayment, labels: { ...draft.labels, from: from?.name ?? draft.labels?.from, to: to?.name ?? draft.labels?.to } }
}

// ─── Balance adjustments ─────────────────────────────────────────────────────

/** What the user says the account really has: a card's real balance is minus its debt. null if unusable */
export function adjustTarget(adjust) {
  const target = adjust?.isCreditCard ? -Number(adjust?.realDebt) : Number(adjust?.realBalance)
  return Number.isFinite(target) && (adjust?.isCreditCard ? adjust?.realDebt != null : adjust?.realBalance != null) ? target : null
}

/**
 * The adjustment an adjust draft asks for against the balance on this phone, to the cent (as in
 * Editar cuenta): real balance − balance in Expensia. 0 when it already matches, null if unusable.
 */
export function adjustmentDelta(adjust, current) {
  const target = adjustTarget(adjust)
  if (target == null) return null
  return Math.round((target - (Number(current) || 0)) * 100) / 100
}
