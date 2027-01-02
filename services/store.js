import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { PRODUCT_IDS } from './subscriptionService'
import { MOCK_SUBSCRIPTIONS, mockStore } from './subscriptionMock'

// StoreKit 2 through expo-iap: products, purchases, restore and the App Store's own
// subscription sheet. In development the mock store (EXPO_PUBLIC_SUBSCRIPTIONS_MOCK=1) stands in
// for it, since StoreKit only sells from a signed build (sandbox) or from Xcode with a .storekit file.
//
// Google Play Billing goes through the same expo-iap and the same functions below, with the same
// product ids, each a subscription with one auto-renewing base plan and a free-trial offer. It is
// off until the API verifies Play purchases (/api/subscriptions/google/verify and /claim):
// EXPO_PUBLIC_GOOGLE_PLAY_BILLING=1 turns it on. Off, Android sells nothing, as before, and the
// paywall says so instead of offering a plan it can't deliver.
export const GOOGLE_PLAY_BILLING = process.env.EXPO_PUBLIC_GOOGLE_PLAY_BILLING === '1'
const ANDROID = Platform.OS === 'android'
// app.json's android.package
const PLAY_PACKAGE = 'com.raulsalinas.expensia'

// A build made before expo-iap was added (an older simulator or TestFlight build running newer
// JS) has no ExpoIap native module. expo-iap's JS still loads there and only asks for the
// module on its first call, which throws "Cannot find native module 'ExpoIap'" from the
// provider at launch. So the module is looked up first: without it this build sells nothing,
// sets no listeners, and the app goes on without Pro for sale.
let iap
function native() {
  if (Platform.OS !== 'ios' && !(ANDROID && GOOGLE_PLAY_BILLING)) return null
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

/** Whether purchases here are Google Play's (verified with /google/verify), not StoreKit's */
export const usesGooglePlay = () => ANDROID && !MOCK_SUBSCRIPTIONS && !!native()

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
  if (usesGooglePlay()) return products.filter((p) => PRODUCT_IDS.includes(p.id)).map(playProduct).filter(Boolean)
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

// Google Play: the offer each product is bought with (its offerToken), chosen in loadProducts
const playOffers = new Map()
// ISO 8601 periods as Play writes them ('P1M', 'P1Y', 'P7D', 'P1W')
const isoDays = (period) => {
  const m = /^P(\d+)([DWMY])$/.exec(String(period ?? ''))
  return m ? Number(m[1]) * { D: 1, W: 7, M: 30, Y: 365 }[m[2]] : 0
}

/**
 * A Play subscription as loadProducts gives it. Play lists only the offers this Google account
 * can take, so a free-trial offer (a phase that costs 0) means the trial is there for it; without
 * one it buys the base plan. The price is the base plan's recurring phase. Null without a base plan.
 */
function playProduct(p) {
  const offers = p.subscriptionOffers ?? []
  const phasesOf = (o) => o?.pricingPhasesAndroid?.pricingPhaseList ?? []
  const isFree = (phase) => Number(phase.priceAmountMicros) === 0
  const trial = offers.find((o) => phasesOf(o).some(isFree))
  const base = offers.find((o) => !phasesOf(o).some(isFree)) ?? trial
  const chosen = trial ?? base
  const recurring = phasesOf(chosen).filter((phase) => !isFree(phase)).at(-1)
  if (!chosen?.offerTokenAndroid || !recurring) return null
  playOffers.set(p.id, chosen.offerTokenAndroid)
  const free = phasesOf(trial).find(isFree)
  return {
    id: p.id,
    period: isoDays(recurring.billingPeriod) >= 365 ? 'year' : 'month',
    displayPrice: recurring.formattedPrice,
    price: Number(recurring.priceAmountMicros) / 1e6,
    currency: recurring.priceCurrencyCode ?? null,
    trialDays: free ? isoDays(free.billingPeriod) * (Number(free.billingCycleCount) || 1) : 0,
    // Play has no subscription groups: one id for both, so useProOffer asks for eligibility once
    groupId: 'google-play',
  }
}

/** Whether this Apple ID can still take the free trial of the group (once per group) */
export async function introOfferEligible(groupId) {
  // Play lists the trial offer only to a Google account that can still take it, so a product's
  // trialDays (playProduct) already say it
  if (usesGooglePlay()) return true
  const store = impl()
  if (!store || !groupId) return false
  try {
    return !!(await store.isEligibleForIntroOfferIOS(groupId))
  } catch {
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
  if (usesGooglePlay()) {
    // Play needs the offer's token (the trial, or the base plan); the account's id goes as
    // obfuscatedAccountId, Play's counterpart of appAccountToken
    if (!playOffers.has(sku)) await loadProducts()
    const offerToken = playOffers.get(sku)
    if (!offerToken) throw new Error('store_unavailable')
    const google = { skus: [sku], subscriptionOffers: [{ sku, offerToken }], obfuscatedAccountId: appAccountToken }
    return (await store.requestPurchase({ request: { google }, type: 'subs' })) ?? null
  }
  return (await store.requestPurchase({ request: { apple: { sku, appAccountToken } }, type: 'subs' })) ?? null
}

/**
 * The account id a purchase was made for: Apple's appAccountToken, or on Google Play the
 * obfuscatedAccountId buy() sent. Empty string when it has none.
 */
export const accountTokenOf = (purchase) => String(purchase?.appAccountToken ?? purchase?.obfuscatedAccountIdAndroid ?? '')

/** Whether the store still renews this subscription (StoreKit's renewal info, Play's autoRenewing); null when it can't say */
export function willAutoRenew(purchase) {
  const flag = usesGooglePlay() ? purchase?.autoRenewingAndroid : purchase?.renewalInfoIOS?.willAutoRenew
  return typeof flag === 'boolean' ? flag : null
}

// Play: the plan's purchases this Google account has now (active subscriptions, acknowledged or not)
async function playPurchases(store) {
  const purchases = (await store.getAvailablePurchases()) ?? []
  return purchases.filter((p) => PRODUCT_IDS.includes(p.productId) && p.purchaseState === 'purchased')
}

/**
 * The plan's transactions not finished yet (StoreKit's Transaction.unfinished). StoreKit hands
 * them over by itself only at launch; this is for when another account signs in meanwhile.
 */
export async function pendingTransactions() {
  const store = impl()
  // Play: a purchase not acknowledged yet. Play refunds it if it stays so for 3 days.
  if (usesGooglePlay()) {
    if (!(await connectStore())) return []
    return (await playPurchases(store).catch(() => [])).filter((p) => p.isAcknowledgedAndroid === false)
  }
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

/** The transaction's JWS, for the server (StoreKit 2's jwsRepresentation); on Google Play, the purchase token */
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
  // Play keeps the account's purchases on the phone: no sync to ask for
  if (usesGooglePlay()) return (await playPurchases(store)).sort((a, b) => Number(b.transactionDate ?? 0) - Number(a.transactionDate ?? 0))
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
  if (usesGooglePlay()) return playPurchases(store).catch(() => [])
  const purchases = (await store.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true }).catch(() => null)) ?? []
  return purchases.filter((p) => PRODUCT_IDS.includes(p.productId))
}

/** Apple's own sheet to change plan or cancel; on Android, Play's subscriptions page */
export async function openManageSubscriptions() {
  const store = impl()
  if (usesGooglePlay()) {
    const active = await activeSubscriptions()
    await store.deepLinkToSubscriptions({ skuAndroid: active[0]?.productId ?? PRODUCT_IDS[0], packageNameAndroid: PLAY_PACKAGE })
    return
  }
  if (store?.showManageSubscriptionsIOS) {
    await store.showManageSubscriptionsIOS()
    return
  }
  if (store?.deepLinkToSubscriptions) await store.deepLinkToSubscriptions({})
}

/**
 * Whether a plan with this /me `source` is managed in this phone's store, so Manage opens its
 * page: 'app_store' on iOS, 'play_store' (the API's name for Play subscriptions) on Android.
 */
export const managesSource = (source) => source === (usesGooglePlay() ? 'play_store' : 'app_store')

/** expo-iap's code for a purchase the user closed without buying */
export const isUserCancelled = (error) => error?.code === 'user-cancelled' || error?.code === 'E_USER_CANCELLED'

/** Ask to Buy (a parent must approve) or a payment still being processed */
export const isDeferred = (error) => error?.code === 'deferred-payment' || error?.code === 'pending'
