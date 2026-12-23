import { callAPI, ErrorType } from './apiService'

// Expensia Pro: the plan that unlocks sync, the AI features and the MCP. The server decides
// who may use what (402 with one of the codes below); the app only shows the plan and sells it.

export const PRODUCTS = { monthly: 'expensia_pro_monthly', annual: 'expensia_pro_annual' }
export const PRODUCT_IDS = [PRODUCTS.monthly, PRODUCTS.annual]

// The API's codes (expensia-api, feat/subscriptions)
export const SUBSCRIPTION_REQUIRED = 'SUBSCRIPTION_REQUIRED'
export const CREDITS_EXHAUSTED = 'CREDITS_EXHAUSTED'
export const TRANSACTION_OTHER_ACCOUNT = 'TRANSACTION_OTHER_ACCOUNT'
// verify: the purchase carries another account's appAccountToken, or none (an offer code
// redeemed in the App Store). It may belong to an account that signs in later: kept unfinished.
export const APP_ACCOUNT_TOKEN_MISMATCH = 'APP_ACCOUNT_TOKEN_MISMATCH'
// Other verify codes: 400 INVALID_TRANSACTION and UNKNOWN_PRODUCT (not Apple's, or not ours:
// an error, left unfinished in case the server was wrong), 503 SUBSCRIPTIONS_NOT_CONFIGURED and
// VERIFICATION_UNAVAILABLE (try again later, see isTransientError).

// What each AI call costs, as the server charges it (expensia-api CREDIT_COSTS)
export const CREDIT_COSTS = { chat: 1, voice: 1, photo: 3, pdfPage: 3 }

// Where a paywall or a feature's sheet was opened from: its title, and the benefit it leads with
export const SOURCES = ['onboarding', 'voice', 'photo', 'pdf', 'chat', 'sync', 'settings']
/** The sources that have a sheet of their own before the paywall */
export const SHEET_SOURCES = ['voice', 'photo', 'pdf', 'chat', 'sync']

/**
 * A request the server refused for the plan: no subscription, or no credits left until
 * `resetsAt`. Thrown by the AI calls so their screens can open the paywall or say when the
 * credits come back (handlePlanError).
 */
export class PlanError extends Error {
  constructor(code, resetsAt = null) {
    super(code)
    this.code = code
    this.resetsAt = resetsAt
  }
}

/** The PlanError for a callAPI answer that is a 402 with a known code, else null */
export function planErrorOf(res) {
  if (res?.status !== 402) return null
  if (res.errorCode !== SUBSCRIPTION_REQUIRED && res.errorCode !== CREDITS_EXHAUSTED) return null
  const body = res.errorBody ?? {}
  return new PlanError(res.errorCode, body.resetsAt ?? body.credits?.resetsAt ?? null)
}

/** Throws the PlanError a refused AI call carries, if any (call before the screen's own checks) */
export function throwIfPlanError(res) {
  const error = planErrorOf(res)
  if (error) throw error
}

function requestError(res) {
  const error = new Error(res.errorMessage ?? res.errorType)
  error.errorType = res.errorType
  error.status = res.status ?? null
  error.code = res.errorCode ?? null
  return error
}

export const SUBSCRIPTION_CONFIG_KEY = ['subscriptionConfig']

// The AI credits a plan brings, until /config says otherwise: a month of Pro, and the whole trial.
// What an account has right now always comes from /me (credits.limit); these are for what the
// plan will bring (the paywall, and "then 300 a month" during the trial).
export const CREDIT_AMOUNTS = { pro: 300, trial: 100 }

const positiveInt = (value, fallback) => (Number.isInteger(value) && value > 0 ? value : fallback)

/**
 * Whether the server enforces plans, asked without an account (GET /api/subscriptions/config,
 * public): the onboarding offers Pro, and features ask for it before calling the server, only then.
 * Any failure, the route missing included, reads as not enforced: the app sells nothing by itself.
 * Also the credits each plan brings (`proCredits`, `trialCredits`), when the server sends them.
 */
export async function fetchSubscriptionConfig() {
  const res = await callAPI('/api/subscriptions/config')
  const data = res.errorType ? null : res.data
  return {
    enforced: data?.enforced === true,
    credits: { pro: positiveInt(data?.proCredits, CREDIT_AMOUNTS.pro), trial: positiveInt(data?.trialCredits, CREDIT_AMOUNTS.trial) },
  }
}

/**
 * The signed-in account's plan:
 * { plan: 'free'|'pro', status: 'none'|'trial'|'active'|'grace'|'billing_retry'|'expired'|'revoked',
 *   productId, expiresAt, willRenew, source, enforced, credits: { limit, used, remaining, resetsAt } }
 */
export async function fetchSubscription() {
  const res = await callAPI('/api/subscriptions/me', { method: 'GET' })
  if (res.errorType) throw requestError(res)
  return res.data
}

/**
 * Hands a StoreKit transaction (its JWS) to the server, which checks Apple's signature and ties
 * the subscription to this account. Resolves the plan as /me gives it. Throws an Error with the
 * server's `status` and `code` (see the codes above).
 */
export async function verifyAppleTransaction(signedTransaction, locale) {
  const res = await callAPI('/api/subscriptions/apple/verify', {
    method: 'POST',
    // `locale`: the language of the server's emails about the plan (the reminder before a charge)
    body: JSON.stringify({ signedTransaction, ...(locale ? { locale } : {}) }),
  })
  if (res.errorType) throw requestError(res)
  return res.data
}

/** Whether a failed verify is worth trying again later (no network, a 5xx such as the 503s, a session to renew) */
export function isTransientError(error) {
  return error?.errorType === ErrorType.NETWORK || error?.errorType === ErrorType.SERVER || error?.errorType === ErrorType.SESSION_EXPIRED
}

// ─── How the plan reads ──────────────────────────────────────────────────────

/**
 * What Settings and the paywall say about a plan: 'free' | 'trial' | 'pro' | 'problem', with the
 * date it lasts until. A payment Apple is retrying still unlocks everything (grace) or may not
 * (billing_retry): either way the user should fix it in the App Store.
 */
export function planState(subscription) {
  if (!subscription) return { kind: 'free', until: null }
  const until = subscription.expiresAt ? new Date(subscription.expiresAt) : null
  switch (subscription.status) {
    case 'trial':
      return { kind: 'trial', until }
    case 'active':
      return { kind: 'pro', until }
    case 'grace':
    case 'billing_retry':
      return { kind: 'problem', until }
    default:
      return { kind: subscription.plan === 'pro' ? 'pro' : 'free', until }
  }
}

/** Whether the plan is paid for now (a trial counts): nothing to sell then */
export const hasPro = (subscription) => {
  const { kind } = planState(subscription)
  return kind === 'trial' || kind === 'pro' || (kind === 'problem' && subscription?.status === 'grace')
}

/**
 * Whether to show the AI credits left. Without a plan the limit is 0, and while the server does
 * not enforce plans (`enforced: false`) the credits limit nothing, so neither is worth showing.
 */
export const showCredits = (subscription) => !!subscription?.enforced && (subscription?.credits?.limit ?? 0) > 0
