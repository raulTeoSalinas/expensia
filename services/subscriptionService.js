import { callAPI, ErrorType } from './apiService'

// Expensia Pro: the plan that unlocks sync, the AI features and the MCP. The server decides
// who may use what (402 with one of the codes below); the app only shows the plan and sells it.

export const PRODUCTS = { monthly: 'expensia_pro_monthly', annual: 'expensia_pro_annual' }
export const PRODUCT_IDS = [PRODUCTS.monthly, PRODUCTS.annual]

// The API's codes (expensia-api, feat/subscriptions)
export const SUBSCRIPTION_REQUIRED = 'SUBSCRIPTION_REQUIRED'
export const CREDITS_EXHAUSTED = 'CREDITS_EXHAUSTED'
export const TRANSACTION_OTHER_ACCOUNT = 'TRANSACTION_OTHER_ACCOUNT'
// verify: the purchase carries the appAccountToken of another existing account. It may reach
// that account when it signs in later: kept unfinished. (One with no token, such as an offer code
// redeemed in the App Store, or the token of a deleted account, is accepted for this account.)
export const APP_ACCOUNT_TOKEN_MISMATCH = 'APP_ACCOUNT_TOKEN_MISMATCH'
// verify: a subscription shared through Family Sharing. Expensia Pro isn't offered that way:
// finished, and the person is told to subscribe from their own Apple ID.
export const FAMILY_SHARED_NOT_SUPPORTED = 'FAMILY_SHARED_NOT_SUPPORTED'
// verify: a purchase with no token of an existing account (an offer code, a deleted account's)
// links only from a JWS the App Store signed in the last 10 minutes. AppStore.sync() (what
// Restore does) has StoreKit sign it again.
export const STALE_TRANSACTION = 'STALE_TRANSACTION'
// claim (pay first, account later): the purchase belongs to a full account, which has to sign in
export const ACCOUNT_EXISTS = 'ACCOUNT_EXISTS'
// Google Play: /google/claim (409) with a purchase still waiting for its payment (a pending payment
// method, such as cash at a store): nothing is created. /google/verify answers such a purchase with
// 200 and the plan without Pro instead. Either way it is Apple's Ask to Buy: left unacknowledged,
// the person is told the payment is pending, and it goes again when Play says it changed.
export const PURCHASE_PENDING = 'PURCHASE_PENDING'
// An invisible account (a purchase without an account) asked for what needs a saved one: chat,
// sync, the MCP. 403, never a 402: the app asks to create the account, not to buy.
export const ACCOUNT_REQUIRED = 'ACCOUNT_REQUIRED'
// Other verify codes: 400 INVALID_TRANSACTION and UNKNOWN_PRODUCT (not Apple's, or not ours:
// an error, left unfinished in case the server was wrong), 503 SUBSCRIPTIONS_NOT_CONFIGURED and
// VERIFICATION_UNAVAILABLE, and 429 rate_limited (try again later, see isTransientError).


// Where a paywall or a feature's sheet was opened from: its title, and the benefit it leads with
export const SOURCES = ['onboarding', 'voice', 'photo', 'pdf', 'chat', 'sync', 'export', 'mcp', 'settings', 'form', 'ending']
/** The sources that have a sheet of their own before the paywall */
export const SHEET_SOURCES = ['voice', 'photo', 'pdf', 'chat', 'sync', 'export', 'mcp']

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

/**
 * The PlanError for a callAPI answer that is a 402 with a known code, or the 403 ACCOUNT_REQUIRED
 * of an invisible account, else null
 */
export function planErrorOf(res) {
  if (res?.status === 403 && res.errorCode === ACCOUNT_REQUIRED) return new PlanError(ACCOUNT_REQUIRED)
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

// The AI credits each plan brings (a month of Pro, the whole trial) and what each call costs. The
// server sends them in /config (expensia-api CREDIT_LIMITS and CREDIT_COSTS); these only stand in
// while it loads, or if it fails. What an account has right now always comes from /me
// (credits.limit).
export const PLAN_CREDITS = { pro: 300, trial: 100, costs: { chat: 1, voice: 1, photo: 3, pdfPage: 3 } }

const positiveInt = (value, fallback) => (Number.isInteger(value) && value > 0 ? value : fallback)

// /config's `credits`, each value checked on its own
function planCreditsOf(credits) {
  const costs = credits?.costs
  return {
    pro: positiveInt(credits?.pro, PLAN_CREDITS.pro),
    trial: positiveInt(credits?.trial, PLAN_CREDITS.trial),
    costs: Object.fromEntries(Object.entries(PLAN_CREDITS.costs).map(([k, v]) => [k, positiveInt(costs?.[k], v)])),
  }
}

// /config's own failure: not cached as an answer, so the next read asks again. `retryAfterMs`:
// what a 429 asks to wait (Retry-After), for the one retry React Query makes.
export class ConfigUnavailable extends Error {
  constructor(status, retryAfterMs = null) {
    super('subscription_config_unavailable')
    this.status = status ?? null
    this.retryAfterMs = retryAfterMs
  }
}

/**
 * Whether this server sells Expensia Pro, asked without an account (GET /api/subscriptions/config,
 * public): { available, enforced, credits }. The app offers Pro (Settings' section, the onboarding,
 * the paywall's button) only when it is available and enforced: a server from before plans (404)
 * answers available: false, and a failure (no network, a 5xx, a 429) throws ConfigUnavailable,
 * so nothing is sold until it answers and the failure is never kept as an answer.
 * `credits`: { trial, pro, costs: { voice, photo, pdfPage, chat } }.
 */
export async function fetchSubscriptionConfig() {
  const res = await callAPI('/api/subscriptions/config')
  if (res.status === 404) return { available: false, enforced: false, credits: planCreditsOf(null) }
  if (res.errorType) {
    const seconds = Number(res.retryAfter)
    throw new ConfigUnavailable(res.status, res.status === 429 && seconds > 0 ? Math.min(seconds, 60) * 1000 : null)
  }
  return {
    available: true,
    enforced: res.data?.enforced === true,
    credits: planCreditsOf(res.data?.credits),
  }
}

/** React Query's key for an account's plan (/me) */
export const subscriptionKey = (userId) => ['subscription', userId ?? null]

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

/**
 * The same for a Google Play purchase: the server asks Play for the purchase token and answers as
 * /apple/verify does (the plan, or the same error codes).
 */
export async function verifyGooglePurchase({ purchaseToken, productId, locale }) {
  const res = await callAPI('/api/subscriptions/google/verify', {
    method: 'POST',
    body: JSON.stringify({ purchaseToken, productId, ...(locale ? { locale } : {}) }),
  })
  if (res.errorType) throw requestError(res)
  return res.data
}

/**
 * Whether a failed verify is worth trying again later: no network, a 5xx such as the 503s, a
 * session to renew, a 404 (a server from before plans, or one being deployed) or a 429 (too
 * many verifies for this account). The transaction stays unfinished and goes again on the next
 * launch or foreground, without an error on screen.
 */
export function isTransientError(error) {
  if (error?.status === 404 || error?.status === 503 || error?.status === 429) return true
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
 * When a plan that is paid for now ends without renewing: auto-renew is off, as the server has it
 * from Apple (/me's willRenew) or as StoreKit on this iPhone says for the account's own
 * subscription (`deviceWillRenew`, which changes the moment it is turned off in Apple's sheet,
 * before Apple tells the server). Null while it renews, has no date, or already ended.
 */
export function endsAt(subscription, deviceWillRenew = null) {
  if (!hasPro(subscription) || subscription?.status === 'grace') return null
  if (subscription.willRenew !== false && deviceWillRenew !== false) return null
  const until = subscription.expiresAt ? new Date(subscription.expiresAt) : null
  return until && until.getTime() > Date.now() ? until : null
}

/**
 * Whether to show the AI credits left. Without a plan the limit is 0, and while the server does
 * not enforce plans (`enforced: false`) the credits limit nothing, so neither is worth showing.
 */
export const showCredits = (subscription) => !!subscription?.enforced && (subscription?.credits?.limit ?? 0) > 0
