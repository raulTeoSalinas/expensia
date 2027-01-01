import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { PRODUCT_IDS } from './subscriptionService'
import { MOCK_SUBSCRIPTIONS, mockStore } from './subscriptionMock'

// StoreKit 2 through expo-iap: products, purchases, restore and the App Store's own
// subscription sheet. Only iOS sells the plan for now. In development the mock store
// (EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=1) stands in for it, since StoreKit only sells from a
// signed build (sandbox) or from Xcode with a .storekit file.

// A build made before expo-iap was added (an older simulator or TestFlight build running newer
// JS) has no ExpoIap native module. expo-iap's JS still loads there and only asks for the
// module on its first call, which throws "Cannot find native module 'ExpoIap'" from the
// provider at launch. So the module is looked up first: without it this build sells nothing,
// sets no listeners, and the app goes on without Pro for sale.
let iap
function native() {
  if (Platform.OS !== 'ios') return null
  if (iap === undefined) {
    iap = null
    if (requireOptionalNativeModule('ExpoIap')) {
      try {
        iap = require('expo-iap')
      } catch (e) {
        console.log('Loading expo-iap failed:', e?.message)
      }
    }
  }
  return iap
}

const impl = () => (MOCK_SUBSCRIPTIONS ? mockStore : native())

/** Whether this build can sell the plan */
export const storeAvailable = () => !!impl()

let connecting = null

/** Opens the store connection once; later calls share it. Resolves false when it fails. */
export function connectStore() {
  const store = impl()
  if (!store) return Promise.resolve(false)
  if (!connecting) {
    connecting = Promise.resolve(store.initConnection())
      .then(() => true)
      .catch((e) => {
        console.log('Store connection failed:', e?.message)
        connecting = null
        return false
      })
  }
  return connecting
}

// Days in a StoreKit period ('day' | 'week' | 'month' | 'year')
const PERIOD_DAYS = { day: 1, week: 7, month: 30, year: 365 }

/**
 * The plan's products as the paywall shows them, prices as StoreKit gives them (in the user's
 * storefront currency): [{ id, period: 'month'|'year', displayPrice, price, currency,
 * trialDays, groupId }]. Unknown or missing products are left out.
 */
export async function loadProducts() {
  const store = impl()
  if (!store || !(await connectStore())) return []
  const products = (await store.fetchProducts({ skus: PRODUCT_IDS, type: 'subs' })) ?? []
  if (__DEV__) logIntroOffers(products)
  return products
    .filter((p) => PRODUCT_IDS.includes(p.id))
    .map((p) => {
      const freeTrial = p.introductoryPricePaymentModeIOS === 'free-trial'
      const unit = p.introductoryPriceSubscriptionPeriodIOS
      const count = Number(p.introductoryPriceNumberOfPeriodsIOS ?? 1) || 1
      return {
        id: p.id,
        period: p.subscriptionPeriodUnitIOS === 'year' ? 'year' : 'month',
        displayPrice: p.displayPrice,
        price: typeof p.price === 'number' ? p.price : Number(p.price),
        currency: p.currency ?? null,
        trialDays: freeTrial && PERIOD_DAYS[unit] ? PERIOD_DAYS[unit] * count : 0,
        groupId: p.subscriptionGroupIdIOS ?? null,
      }
    })
}

// Development only: what StoreKit says of each plan's free trial, to tell in Metro why the paywall
// shows "Subscribe" instead of the trial (no intro offer for this storefront vs. not eligible)
function logIntroOffers(products) {
  for (const p of products) {
    console.log('[store] intro offer', p.id, {
      mode: p.introductoryPricePaymentModeIOS,
      price: p.introductoryPriceIOS,
      unit: p.introductoryPriceSubscriptionPeriodIOS,
      periods: p.introductoryPriceNumberOfPeriodsIOS,
      group: p.subscriptionGroupIdIOS,
      offers: (p.subscriptionOffers ?? []).map((o) => ({ id: o.id, type: o.type, paymentMode: o.paymentMode, period: o.period })),
    })
  }
}

/** Whether this Apple ID can still take the free trial of the group (once per group) */
export async function introOfferEligible(groupId) {
  const store = impl()
  if (!store || !groupId) {
    if (__DEV__) console.log('[store] intro eligibility: not asked', { store: !!store, groupId })
    return false
  }
  try {
    const eligible = !!(await store.isEligibleForIntroOfferIOS(groupId))
    if (__DEV__) console.log('[store] intro eligibility', groupId, eligible)
    return eligible
  } catch (e) {
    if (__DEV__) console.log('[store] intro eligibility failed', groupId, e?.code, e?.message)
    return false
  }
}

/**
 * Starts a purchase. The result comes through onPurchase / onPurchaseError; StoreKit's own answer
 * (the purchase, a list of them, or nothing) is returned too, in case the listener never brings it.
 * `appAccountToken`: the account's id (a UUID), which Apple puts in the signed transaction
 * so the server can tell whose subscription it is.
 */
export async function buy(sku, appAccountToken) {
  const store = impl()
  if (!store || !(await connectStore())) throw new Error('store_unavailable')
  return (await store.requestPurchase({ request: { apple: { sku, appAccountToken } }, type: 'subs' })) ?? null
}

/**
 * The plan's transactions not finished yet (StoreKit's Transaction.unfinished). StoreKit hands
 * them over by itself only at launch; this is for when another account signs in meanwhile.
 */
export async function pendingTransactions() {
  const store = impl()
  if (!store?.getPendingTransactionsIOS || !(await connectStore())) return []
  const pending = (await store.getPendingTransactionsIOS().catch(() => null)) ?? []
  return pending.filter((p) => PRODUCT_IDS.includes(p.productId))
}

/** Every transaction StoreKit delivers: purchases, renewals, Ask to Buy approvals, restores */
export function onPurchase(listener) {
  const store = impl()
  if (!store) return () => {}
  const sub = store.purchaseUpdatedListener(listener)
  return () => sub.remove()
}

export function onPurchaseError(listener) {
  const store = impl()
  if (!store) return () => {}
  const sub = store.purchaseErrorListener(listener)
  return () => sub.remove()
}

/** The transaction's JWS, for the server (StoreKit 2's jwsRepresentation) */
export async function signedTransactionOf(purchase) {
  if (purchase?.purchaseToken) return purchase.purchaseToken
  const store = impl()
  if (!store?.getTransactionJwsIOS) return null
  return (await store.getTransactionJwsIOS(purchase.productId).catch(() => null)) || null
}

/**
 * Whether a family member shares this subscription with the Apple ID (Family Sharing). Expensia Pro
 * isn't offered that way: such a transaction is never the account's to verify.
 */
export const isFamilyShared = (purchase) => String(purchase?.ownershipTypeIOS ?? '').toLowerCase() === 'family_shared'

/** Tells StoreKit the transaction is delivered. Only after the server confirmed it. */
export async function finish(purchase) {
  const store = impl()
  if (!store) return
  await store.finishTransaction({ purchase, isConsumable: false })
}

/**
 * Asks the App Store for this Apple ID's purchases again ("Restore purchases") and resolves
 * the plan's transactions that are still active, newest first.
 */
export async function restoreTransactions() {
  const store = impl()
  if (!store || !(await connectStore())) throw new Error('store_unavailable')
  await store.restorePurchases()
  const purchases = (await store.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })) ?? []
  return purchases
    .filter((p) => PRODUCT_IDS.includes(p.productId))
    .sort((a, b) => Number(b.transactionDate ?? 0) - Number(a.transactionDate ?? 0))
}

/**
 * The plan's subscriptions this Apple ID has right now (StoreKit's Transaction.currentEntitlements),
 * without asking the App Store again: no sign-in prompt. Empty when the store can't say.
 */
export async function activeSubscriptions() {
  const store = impl()
  if (!store || !(await connectStore())) return []
  const purchases = (await store.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true }).catch(() => null)) ?? []
  return purchases.filter((p) => PRODUCT_IDS.includes(p.productId))
}

/** Apple's own sheet to change plan or cancel */
export async function openManageSubscriptions() {
  const store = impl()
  if (store?.showManageSubscriptionsIOS) {
    await store.showManageSubscriptionsIOS()
    return
  }
  if (store?.deepLinkToSubscriptions) await store.deepLinkToSubscriptions({})
}

/** expo-iap's code for a purchase the user closed without buying */
export const isUserCancelled = (error) => error?.code === 'user-cancelled' || error?.code === 'E_USER_CANCELLED'

/** Ask to Buy (a parent must approve) or a payment still being processed */
export const isDeferred = (error) => error?.code === 'deferred-payment' || error?.code === 'pending'
