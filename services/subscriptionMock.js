import { Alert } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as authService from './authService'
import { setDevInterceptor } from './apiService'
import { PLAN_CREDITS } from './subscriptionService'

// DEVELOPMENT ONLY. Until expensia-api serves /api/subscriptions, and since StoreKit sells only
// from a signed build (sandbox) or from Xcode with a .storekit file, this file plays both:
//   - the API: /api/subscriptions/me and /apple/verify, answered before the network;
//   - the App Store: two products, purchases, Ask to Buy, restore, unfinished transactions that
//     come back on the next launch until they are finished (as StoreKit does).
// Turned on with EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=1 in a development build; release builds never
// use it (__DEV__ is false there). EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=store plays only the App Store
// and leaves the API to the real server (one started with a verifier that accepts these fake
// transactions, see docs/subscriptions.md). Optional with =1, to try what the server will do once
// it enforces:
//   EXPO_PUBLIC_SUBSCRIPTIONS_MOCK_ENFORCE=required  → AI and data routes answer 402 SUBSCRIPTION_REQUIRED without Pro
//   EXPO_PUBLIC_SUBSCRIPTIONS_MOCK_ENFORCE=credits   → AI routes answer 402 CREDITS_EXHAUSTED
//   EXPO_PUBLIC_SUBSCRIPTIONS_MOCK_ASK_TO_BUY=1      → a purchase waits for approval (pending) for a few seconds
// The signed transactions are fake ("mock." + base64 of the transaction's JSON, the fields named
// as in Apple's JWSTransactionDecodedPayload): a server checking Apple's signature refuses them.

const MODE = __DEV__ ? process.env.EXPO_PUBLIC_SUBSCRIPTIONS_MOCK ?? '' : ''
/** The App Store is played here */
export const MOCK_SUBSCRIPTIONS = MODE === '1' || MODE === 'store'
/** /api/subscriptions and the 402s are played here too */
const MOCK_API = MODE === '1'
const ENFORCE = MOCK_API ? process.env.EXPO_PUBLIC_SUBSCRIPTIONS_MOCK_ENFORCE ?? '' : ''
const ASK_TO_BUY = MOCK_SUBSCRIPTIONS && process.env.EXPO_PUBLIC_SUBSCRIPTIONS_MOCK_ASK_TO_BUY === '1'

const KEY = 'subscriptionMock.v1'
const DAY = 24 * 60 * 60 * 1000
const TRIAL_DAYS = 14
const LIMITS = PLAN_CREDITS

// { apple: { productId, originalTransactionId, transactionId, purchasedAt, expiresAt, trial, appAccountToken,
//   ownership ('FAMILY_SHARED' for one a family member shares; PURCHASED otherwise) } | null
//   (this Apple ID's subscription)
//   introUsed, unfinished: [purchase], owners: { originalTransactionId: userId } }
async function load() {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null)
  const state = raw ? JSON.parse(raw) : {}
  return { apple: null, introUsed: false, unfinished: [], owners: {}, ...state }
}
const save = (state) => AsyncStorage.setItem(KEY, JSON.stringify(state))

// The transaction as Apple signs it (only the fields the server reads)
const encode = (apple, appAccountToken) =>
  `mock.${btoa(
    JSON.stringify({
      productId: apple.productId,
      originalTransactionId: apple.originalTransactionId,
      transactionId: apple.transactionId,
      purchaseDate: apple.purchasedAt,
      expiresDate: apple.expiresAt,
      signedDate: Date.now(),
      offerDiscountType: apple.trial ? 'FREE_TRIAL' : undefined,
      appAccountToken,
      inAppOwnershipType: apple.ownership ?? 'PURCHASED',
      environment: 'Sandbox',
    })
  )}`
function decode(jws) {
  if (typeof jws !== 'string' || !jws.startsWith('mock.')) return null
  try {
    return JSON.parse(atob(jws.slice(5)))
  } catch {
    return null
  }
}

// ─── The API ─────────────────────────────────────────────────────────────────

const AI_ROUTES = ['/api/chat', '/api/voice-parse', '/api/image-parse', '/api/bank-parse']
const DATA_ROUTES = ['/api/accounts', '/api/transactions', '/api/categories']
const startsWithAny = (endpoint, routes) => routes.some((r) => endpoint.startsWith(r))

function monthStart(offset = 0) {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth() + offset, 1)
}

async function me() {
  const user = await authService.getBackendUser().catch(() => null)
  const state = await load()
  const apple = state.apple
  const mine = apple && state.owners[apple.originalTransactionId] === String(user?.id) && apple.expiresAt > Date.now()
  const status = !mine ? (apple && state.owners[apple.originalTransactionId] === String(user?.id) ? 'expired' : 'none') : apple.trial ? 'trial' : 'active'
  const limit = !mine ? 0 : apple.trial ? LIMITS.trial : LIMITS.pro
  const used = ENFORCE === 'credits' ? limit : 0
  return {
    plan: mine ? 'pro' : 'free',
    status,
    productId: mine ? apple.productId : null,
    expiresAt: mine ? new Date(apple.expiresAt).toISOString() : null,
    willRenew: !!mine,
    source: mine ? 'app_store' : null,
    enforced: ENFORCE !== '',
    // A trial's credits last the trial, as the server counts them
    credits: { limit, used, remaining: limit - used, resetsAt: (mine && apple.trial ? new Date(apple.expiresAt) : monthStart(1)).toISOString() },
  }
}

const ok = (data) => ({ data, errorType: null, status: 200 })
const refuse = (status, code, extra = {}) => ({
  data: null,
  errorType: 'CLIENT',
  status,
  errorMessage: code,
  errorCode: code,
  errorBody: { error: code, code, ...extra },
})

async function verify(body) {
  const user = await authService.getBackendUser().catch(() => null)
  const claims = decode(JSON.parse(body ?? '{}').signedTransaction)
  if (!claims) return refuse(400, 'INVALID_TRANSACTION')
  // As the server: Family Sharing refused; no token (an offer code redeemed in the App Store)
  // taken for this account; another account's token refused (here any other token counts as one)
  if (claims.inAppOwnershipType === 'FAMILY_SHARED') return refuse(403, 'FAMILY_SHARED_NOT_SUPPORTED')
  const state = await load()
  const me_ = String(user?.id ?? '').toLowerCase()
  const token = String(claims.appAccountToken ?? '').toLowerCase()
  const owner = state.owners[claims.originalTransactionId]
  if (owner && owner !== String(user?.id) && token !== me_) return refuse(409, 'TRANSACTION_OTHER_ACCOUNT')
  if (token && token !== me_) return refuse(403, 'APP_ACCOUNT_TOKEN_MISMATCH')
  state.owners[claims.originalTransactionId] = String(user?.id)
  await save(state)
  return ok(await me())
}

/** Answers the subscription routes, and the 402s ENFORCE asks for; null lets a call through */
export async function mockInterceptor(endpoint, options = {}) {
  if (endpoint === '/api/subscriptions/config') return ok({ enforced: ENFORCE !== '', credits: PLAN_CREDITS })
  if (endpoint === '/api/subscriptions/me') {
    await new Promise((r) => setTimeout(r, 300))
    return ok(await me())
  }
  if (endpoint === '/api/subscriptions/apple/verify') {
    await new Promise((r) => setTimeout(r, 700))
    return verify(options.body)
  }
  if (!ENFORCE) return null
  const plan = await me()
  if (ENFORCE === 'credits' && startsWithAny(endpoint, AI_ROUTES)) {
    return refuse(402, 'CREDITS_EXHAUSTED', { resetsAt: plan.credits.resetsAt })
  }
  if (ENFORCE === 'required' && plan.plan !== 'pro' && startsWithAny(endpoint, [...AI_ROUTES, ...DATA_ROUTES])) {
    return refuse(402, 'SUBSCRIPTION_REQUIRED')
  }
  return null
}

// ─── The App Store ───────────────────────────────────────────────────────────

const purchaseListeners = new Set()
const errorListeners = new Set()
const emit = (purchase) => purchaseListeners.forEach((l) => l(purchase))

const PRODUCTS = [
  { id: 'expensia_pro_monthly', displayPrice: '$69.00', price: 69, unit: 'month' },
  { id: 'expensia_pro_annual', displayPrice: '$549.00', price: 549, unit: 'year' },
]

function purchaseOf(apple, appAccountToken, state = 'purchased') {
  return {
    id: `${apple.originalTransactionId}-${apple.transactionId}`,
    transactionId: apple.transactionId,
    originalTransactionIdentifierIOS: apple.originalTransactionId,
    productId: apple.productId,
    purchaseState: state,
    purchaseToken: state === 'purchased' ? encode(apple, appAccountToken) : null,
    appAccountToken,
    ownershipTypeIOS: apple.ownership === 'FAMILY_SHARED' ? 'family_shared' : 'purchased',
    transactionDate: apple.purchasedAt,
    platform: 'ios',
  }
}

export const mockStore = {
  async initConnection() {
    // StoreKit hands unfinished transactions over again on every launch
    const state = await load()
    setTimeout(() => state.unfinished.forEach(emit), 1500)
    return true
  },
  async fetchProducts() {
    await new Promise((r) => setTimeout(r, 400))
    return PRODUCTS.map((p) => ({
      id: p.id,
      displayPrice: p.displayPrice,
      price: p.price,
      currency: 'MXN',
      subscriptionPeriodUnitIOS: p.unit,
      introductoryPricePaymentModeIOS: 'free-trial',
      introductoryPriceSubscriptionPeriodIOS: 'day',
      introductoryPriceNumberOfPeriodsIOS: String(TRIAL_DAYS),
      subscriptionGroupIdIOS: 'mock-group',
    }))
  },
  async isEligibleForIntroOfferIOS() {
    return !(await load()).introUsed
  },
  async requestPurchase({ request }) {
    const { sku, appAccountToken } = request.apple
    const state = await load()
    const trial = !state.introUsed
    const now = Date.now()
    const apple = {
      productId: sku,
      originalTransactionId: state.apple?.originalTransactionId ?? `mock-${now}`,
      transactionId: `t-${now}`,
      purchasedAt: now,
      trial,
      expiresAt: now + (trial ? TRIAL_DAYS * DAY : sku.endsWith('annual') ? 365 * DAY : 30 * DAY),
      appAccountToken,
    }
    if (ASK_TO_BUY) setTimeout(() => emit(purchaseOf(apple, appAccountToken, 'pending')), 500)
    setTimeout(async () => {
      const next = await load()
      next.apple = apple
      next.introUsed = true
      const purchase = purchaseOf(apple, appAccountToken)
      next.unfinished = [...next.unfinished.filter((p) => p.productId !== sku), purchase]
      await save(next)
      emit(purchase)
    }, ASK_TO_BUY ? 6000 : 900)
  },
  purchaseUpdatedListener(listener) {
    purchaseListeners.add(listener)
    return { remove: () => purchaseListeners.delete(listener) }
  },
  purchaseErrorListener(listener) {
    errorListeners.add(listener)
    return { remove: () => errorListeners.delete(listener) }
  },
  async finishTransaction({ purchase }) {
    const state = await load()
    state.unfinished = state.unfinished.filter((p) => p.transactionId !== purchase.transactionId)
    await save(state)
  },
  async restorePurchases() {
    await new Promise((r) => setTimeout(r, 600))
  },
  async getAvailablePurchases() {
    const { apple } = await load()
    if (!apple || apple.expiresAt < Date.now()) return []
    // StoreKit gives the token the purchase was made with, whoever is signed in now
    return [purchaseOf(apple, apple.appAccountToken)]
  },
  async getPendingTransactionsIOS() {
    return (await load()).unfinished
  },
  async showManageSubscriptionsIOS() {
    Alert.alert('App Store (mock)', 'Apple shows its subscription sheet here on a device.')
    return []
  },
}

if (MOCK_API) setDevInterceptor(mockInterceptor)
