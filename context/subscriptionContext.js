import { createContext, use, useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Toast from 'react-native-toast-message'
import { useAuth } from './authContext'
import { ExpensiaContext } from './expensiaContext'
import { claimGooglePurchase, claimPurchase, onCreditsRemaining } from '../services/apiService'
import { getPurchaseToken } from '../services/authService'
import { hasCloudCopies, isSyncPaused, onSyncPausedChange, pauseSync, syncAll } from '../services/syncService'
import { useNetworkStatus } from '../hooks/useNetworkStatus'
import { onForeground } from '@utils/foreground'
import {
  ACCOUNT_EXISTS,
  APP_ACCOUNT_TOKEN_MISMATCH,
  FAMILY_SHARED_NOT_SUPPORTED,
  fetchSubscription,
  fetchSubscriptionConfig,
  SUBSCRIPTION_CONFIG_KEY,
  subscriptionKey,
  PLAN_CREDITS,
  PRODUCT_IDS,
  PURCHASE_PENDING,
  STALE_TRANSACTION,
  endsAt,
  hasPro,
  isTransientError,
  TRANSACTION_OTHER_ACCOUNT,
  verifyAppleTransaction,
  verifyGooglePurchase,
} from '../services/subscriptionService'
import * as store from '../services/store'
import * as held from '../services/heldTransactions'
import { es, en } from '@utils/languages'
import { openAccountSheet, openProSheet } from '@utils/plan'
import { syncTrialReminder } from '@utils/trialReminder'
import { markClaimed } from '@utils/saveAccount'
import { whileSystemUI } from '../services/appLock'
import { purchaseFailureReporter, reportIapFailed } from '../services/monitoring'

// A purchase StoreKit refuses is reported once, whichever of its two answers comes first
const purchaseFailures = purchaseFailureReporter()

// Expensia Pro across the app:
//   - the account's plan from /api/subscriptions/me (React Query), read again on every launch
//     and back in the foreground (authContext invalidates all queries after its sync), and kept
//     current by the X-Credits-Remaining header of the AI routes;
//   - one StoreKit listener for the whole app, so a transaction that arrives at any moment
//     (a purchase, a renewal, Ask to Buy approved later, one left unfinished last time) goes
//     to the server, and is finished only once the server has confirmed it;
//   - purchase() and restore() for the paywall and Settings;
//   - pay first, account later: without an account, a purchase carries this iPhone's purchase
//     token (Keychain) and is claimed (POST /subscriptions/claim), which gives the session of an
//     invisible account (authContext's guest). From then on that account is the owner here, as a
//     signed-in one would be, minus sync, chat and the MCP (the server answers ACCOUNT_REQUIRED).
// Whether anything is locked is never decided here: the server answers 402 when it is.

const SubscriptionContext = createContext(null)

export { subscriptionKey }

// Both products are one App Store subscription group: a transaction of either is the plan's
const inGroup = (sku) => PRODUCT_IDS.includes(sku)
// How long the paywall waits for the server once StoreKit has answered
const PURCHASE_TIMEOUT_MS = 60_000
// The statuses of an account that had Pro and no longer has it
const LAPSED = ['expired', 'revoked', 'billing_retry']

// How long a {later} answer stands for a second delivery of the same transaction (the launch
// replay and the sign-in retry come within moments; a return from the background asks again)
const LATER_SHARED_MS = 15_000

// A transaction's id, as deliveries and holds know it
const txId = (purchase) => String(purchase.transactionId ?? purchase.id)

// What needs a saved account, not only Pro (the server answers ACCOUNT_REQUIRED to an invisible one)
const ACCOUNT_SOURCES = ['chat', 'sync', 'mcp']

// Apple takes appAccountToken only as a UUID (the API's ids are)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function SubscriptionProvider({ children }) {
  const qc = useQueryClient()
  const { isLoggedIn, backendUser, guest, startGuestSession } = useAuth()
  const startGuestRef = useRef(startGuestSession)
  startGuestRef.current = startGuestSession
  const { user } = use(ExpensiaContext)
  // The name the invisible account gets when a purchase is claimed: the onboarding's
  const nameRef = useRef(user?.name)
  nameRef.current = user?.name
  const lang = user?.language === 'en' ? 'en' : 'es'
  const langRef = useRef(lang)
  langRef.current = lang
  const t = (lang === 'en' ? en : es).subscription
  const tRef = useRef(t)
  tRef.current = t

  // An invisible account (a purchase claimed without signing in): the owner of its plan here
  const isGuest = !isLoggedIn && !!guest
  const isGuestRef = useRef(isGuest)
  isGuestRef.current = isGuest
  // No account signed in (an invisible one or none): a purchase or a Restore goes through claim
  const guestBuyerRef = useRef(!isLoggedIn)
  guestBuyerRef.current = !isLoggedIn
  const userId = isLoggedIn ? backendUser?.id ?? null : guest?.id ?? null
  // Until the email is verified the API refuses the account's routes (an invisible account has
  // no email to verify)
  const verified = (isLoggedIn && backendUser?.emailVerified !== false) || isGuest
  const key = subscriptionKey(userId)
  const keyRef = useRef(key)
  keyRef.current = key
  // The account transactions go to: signed in, and verified
  const owner = verified ? userId : null
  const userIdRef = useRef(owner)
  userIdRef.current = owner

  const query = useQuery({
    queryKey: key,
    queryFn: fetchSubscription,
    enabled: !!userId && verified,
    staleTime: 60_000,
    retry: 1,
  })

  // Whether this server sells Pro, known without an account. A failure is not kept as an answer:
  // a 429 tries once more after its Retry-After, anything else on the next launch or foreground.
  const config = useQuery({
    queryKey: SUBSCRIPTION_CONFIG_KEY,
    queryFn: fetchSubscriptionConfig,
    staleTime: 10 * 60_000,
    retry: (count, e) => count < 1 && e?.status === 429,
    retryDelay: (_, e) => e?.retryAfterMs ?? 5000,
  })
  const configRef = useRef(config)
  configRef.current = config
  // Pro is offered (Settings' section, the onboarding, the paywall's button) only by a server that
  // sells it and enforces plans: never by an old server or one that lets everyone in anyway.
  // /config says so; signed in, /me says it too, so a /config that failed doesn't hide the offer
  // (or Restore) from an account whose plan the server enforces.
  const subscription = query.data ?? null
  const proOffered = (config.data?.available === true && config.data?.enforced === true) || (!!owner && subscription?.enforced === true)
  const configEnforced = proOffered
  // Not known yet: /config still loading, or failed with /me not saying either (no account, or
  // /me failed too). The paywall shows a spinner, or "Try again", rather than "not available".
  const meAnswered = !!owner && query.isSuccess
  const offerState = proOffered ? 'offered' : meAnswered || config.isSuccess ? 'unavailable' : config.isError || (owner && query.isError) ? 'unknown' : 'loading'
  const retryOffer = useCallback(() => {
    void configRef.current.refetch()
    void qc.invalidateQueries({ queryKey: keyRef.current })
  }, [qc])
  // What each plan brings and what each call costs, from /config or the fallback while it loads or fails
  const planCredits = config.data?.credits ?? PLAN_CREDITS

  // Whether a Pro feature has to ask for Pro before calling the server, so a recording or a photo
  // isn't spent on a call that would be refused. Signed in, /me decides (unknown until it answers:
  // then the server's 402 does); signed out, the public config.
  const needsPro = owner ? !!subscription?.enforced && !hasPro(subscription) : configEnforced
  const needsProRef = useRef(needsPro)
  needsProRef.current = needsPro
  /**
   * Opens the feature's sheet and resolves true when the feature needs Pro first, or (chat, sync,
   * the MCP) a saved account: Pro on an invisible account gets "Crea tu cuenta para usar esto"
   */
  // Pro comes first: without it (no session, or an invisible account whose Pro ended) the paywall.
  // With Pro on an invisible account, what needs a saved account asks to create it.
  const gate = useCallback((source) => {
    if (needsProRef.current) {
      openProSheet(source)
      return true
    }
    if (isGuestRef.current && ACCOUNT_SOURCES.includes(source)) {
      openAccountSheet(source)
      return true
    }
    return false
  }, [])

  // The notice 5 days before a trial is charged: rescheduled when the plan changes, cancelled
  // when it won't renew or there is no trial (or no account) any more
  const reminderKey = owner ? (query.isSuccess ? `${subscription?.status}|${subscription?.expiresAt}|${subscription?.willRenew}|${lang}` : null) : 'none'
  useEffect(() => {
    if (reminderKey === null) return
    void syncTrialReminder(owner ? subscription : null, lang).catch((e) => console.log('Trial reminder failed:', e?.message))
  }, [reminderKey])

  // An AI call says how many credits are left: no need to ask /me again
  useEffect(
    () =>
      onCreditsRemaining((remaining) => {
        qc.setQueryData(keyRef.current, (old) =>
          old?.credits ? { ...old, credits: { ...old.credits, remaining, used: Math.max(0, (old.credits.limit ?? remaining) - remaining) } } : old
        )
      }),
    [qc]
  )

  // ─── Transactions ──────────────────────────────────────────────────────────
  // The purchase the paywall waits for: { resolve, timer }. Any transaction of the plan's
  // subscription group settles it (both products are one group: an upgrade can come back as the
  // other product). Any other transaction is handled in the background and only announced with
  // a toast.
  const waiter = useRef(null)
  // Transactions on their way to the server, by id: a second delivery of the same one (the
  // listener and buy()'s own answer, a retry) shares the run instead of starting another
  const inFlight = useRef(new Map())
  // Transactions just finished, with how they ended and for which account: StoreKit's launch
  // replay and retryPending bring the same one moments apart, and the second isn't sent again
  // (verify is rate limited per account). Marked `repeat`, so it isn't announced twice. Only for
  // a minute: a Restore later, or another account, asks the server again.
  const finished = useRef(new Map())
  const remember = (id, account, outcome) => finished.current.set(id, { account, at: Date.now(), outcome })
  // Transactions StoreKit was already asked to sign again (AppStore.sync) in this session: once
  // per transaction, never in a loop
  const resigned = useRef(new Set())

  // The same purchase signed just now: AppStore.sync() (as Restore), then StoreKit's copy of this
  // transaction, or of the latest one of its subscription. Null when StoreKit doesn't have it.
  const freshlySigned = async (purchase) => {
    const list = await store.restoreTransactions().catch(() => [])
    const original = purchase.originalTransactionIdentifierIOS
    const again = list.find((p) => txId(p) === txId(purchase)) ?? (original ? list.find((p) => p.originalTransactionIdentifierIOS === original) : null)
    return again ? store.signedTransactionOf(again) : null
  }
  const [phase, setPhaseState] = useState(null) // null | 'purchasing' | 'verifying' | 'restoring'
  // The same, at once, for listeners: a purchase or a Restore in progress says its own outcome
  const phaseRef = useRef(null)
  const setPhase = (next) => {
    phaseRef.current = next
    setPhaseState(next)
  }
  // Transactions already celebrated: the listener and buy()'s own answer can both bring one
  const announced = useRef(new Set())

  const settle = (outcome) => {
    const w = waiter.current
    if (!w) return false
    waiter.current = null
    clearTimeout(w.timer)
    w.resolve(outcome)
    return true
  }

  // Pay first, account later: a transaction with no account signed in goes to claim, which answers
  // with the session of the invisible account it belongs to (made now, or the one a reinstall or
  // another iPhone left). Resolves as deliverNow, plus `claimed`, or { accountExists } when it is a
  // full account's purchase: left unfinished, it reaches that account once it signs in here.
  // Only a purchase made here without an account (it carries this iPhone's token) goes by itself;
  // any other waits for a Restore the person asks for (`explicit`).
  const claimNow = async (purchase, id, explicit) => {
    if (!explicit) {
      const token = store.accountTokenOf(purchase).toLowerCase()
      const mine = String((await getPurchaseToken().catch(() => '')) ?? '').toLowerCase()
      if (!token || token !== mine) return { later: true }
    }
    if (store.isFamilyShared(purchase)) {
      await store.finish(purchase).catch(() => {})
      void held.release(id)
      return { familyShared: true }
    }
    try {
      const jws = await store.signedTransactionOf(purchase)
      if (!jws) return { error: true }
      const claim = (signedTransaction) =>
        store.usesGooglePlay()
          ? claimGooglePurchase({ purchaseToken: signedTransaction, productId: purchase.productId, name: nameRef.current, locale: langRef.current })
          : claimPurchase({ signedTransaction, name: nameRef.current, locale: langRef.current })
      let session
      try {
        session = await claim(jws)
      } catch (e) {
        // A purchase nobody has links only from a JWS signed in the last 10 minutes: signed again once
        if (e?.code !== STALE_TRANSACTION || resigned.current.has(id)) throw e
        resigned.current.add(id)
        const fresh = await freshlySigned(purchase)
        if (!fresh) throw e
        session = await claim(fresh)
      }
      const account = String(session.user.id)
      await startGuestRef.current(session)
      userIdRef.current = account
      if (session.subscription) qc.setQueryData(subscriptionKey(account), session.subscription)
      await store.finish(purchase).catch((e) => console.log('finishTransaction failed:', e?.message))
      void held.release(id)
      // For "Guarda tu cuenta": when this account got its Pro (once per invisible account)
      await markClaimed(account).catch(() => {})
      const outcome = { ok: true, data: session.subscription ?? null, claimed: true }
      remember(id, account, outcome)
      return outcome
    } catch (e) {
      if (e?.code === ACCOUNT_EXISTS) return { accountExists: true }
      // Play: not paid yet, so no account was made. Left unacknowledged (Play delivers it again
      // once it is paid, and the retries send it), and said as Ask to Buy is.
      if (e?.code === PURCHASE_PENDING) return { deferred: true }
      if (e?.code === FAMILY_SHARED_NOT_SUPPORTED) {
        await store.finish(purchase).catch(() => {})
        void held.release(id)
        return { familyShared: true }
      }
      if (isTransientError(e)) return { later: true }
      console.log('Claiming the purchase failed:', e?.status, e?.code)
      reportIapFailed({ stage: 'claim', status: e?.status, code: e?.code })
      return { error: true }
    }
  }

  // Sends one transaction to the server and finishes it once the server has it.
  // Resolves { ok, data } | { otherAccount } | { familyShared } | { deferred } | { later } | { error }.
  // `explicit`: a purchase or a Restore the person asked for, sent even when an earlier answer
  // says it would be refused again; otherwise (StoreKit's launch replay, a retry) it isn't.
  const deliverNow = useCallback(
    async (purchase, id, explicit) => {
      // Without a session there is no account to give it to: StoreKit hands it over again
      // on the next launch, unfinished
      const account = userIdRef.current
      if (!account) return guestBuyerRef.current ? claimNow(purchase, id, explicit) : { later: true }
      // Shared by a family member: Expensia Pro isn't offered through Family Sharing, and the
      // server would refuse it. Finished quietly, without a verify; only a purchase or a Restore
      // says why (the outcome), never a transaction that arrives by itself.
      if (store.isFamilyShared(purchase)) {
        await store.finish(purchase).catch(() => {})
        void held.release(id)
        remember(id, account, { familyShared: true })
        return { familyShared: true }
      }
      try {
        if (!explicit) {
          // Already refused (403) for this same account: the answer would be the same. Only a
          // purchase made for another account can be: one with no token (an offer code redeemed
          // in the App Store) or with this account's is always sent, the server takes it for this one
          const token = store.accountTokenOf(purchase).toLowerCase()
          const foreign = UUID.test(token) && token !== String(account).toLowerCase()
          if (foreign && (await held.isHeldFor(id, account))) return { otherAccount: true }
          // Refused for good not long ago: not tried again by itself
          if (await held.hasFailedFor(id, account)) return { error: true }
        }
        const jws = await store.signedTransactionOf(purchase)
        if (!jws) return { error: true }
        // StoreKit's JWS to /apple/verify, Play's purchase token to /google/verify
        const verify = (proof) =>
          store.usesGooglePlay()
            ? verifyGooglePurchase({ purchaseToken: proof, productId: purchase.productId, locale: langRef.current })
            : verifyAppleTransaction(proof, langRef.current)
        let data
        try {
          data = await verify(jws)
        } catch (e) {
          // Signed too long ago for the server to link it: signed again once and sent again. If
          // the server still refuses it, it ends as any lasting refusal below (remembered, an
          // {error}: no alert in the background, the generic one in Restore).
          if (e?.code !== STALE_TRANSACTION || resigned.current.has(id)) throw e
          resigned.current.add(id)
          const fresh = await freshlySigned(purchase)
          if (!fresh || userIdRef.current !== account) throw e
          data = await verify(fresh)
        }
        // The plan is this account's: written under its key, and only while it is still the one
        // signed in (another account may have signed in while the server answered)
        const current = userIdRef.current === account
        if (current) qc.setQueryData(subscriptionKey(account), data)
        // Play: a purchase still waiting for its payment is answered with the plan as it is, without
        // Pro, and nothing linked. Not acknowledged: it goes again when Play delivers it paid, or on
        // the next retry (Google's notification links it on the server meanwhile).
        if (store.usesGooglePlay() && !hasPro(data)) {
          remember(id, account, { deferred: true, data })
          return { deferred: true, data }
        }
        await store.finish(purchase).catch((e) => console.log('finishTransaction failed:', e?.message))
        void held.release(id)
        // Sync may have paused for lack of a plan: go on now
        if (current && !isGuestRef.current && isSyncPaused()) void syncAll().catch(() => false).then(() => qc.invalidateQueries())
        remember(id, account, { ok: true, data })
        return { ok: true, data }
      } catch (e) {
        if (e?.code === TRANSACTION_OTHER_ACCOUNT) {
          // The server already gave this subscription to another account: delivered, so
          // StoreKit can let it go (it would come back on every launch otherwise)
          await store.finish(purchase).catch(() => {})
          void held.release(id)
          remember(id, account, { otherAccount: true })
          return { otherAccount: true }
        }
        // The server tells a family-shared one too (StoreKit didn't say so): the same, finished
        if (e?.code === FAMILY_SHARED_NOT_SUPPORTED) {
          await store.finish(purchase).catch(() => {})
          void held.release(id)
          remember(id, account, { familyShared: true })
          return { familyShared: true }
        }
        // Bought for another existing Expensia account: not finished, so it reaches that account
        // when it signs in on this iPhone. Not sent again while this account is the one signed in.
        if (e?.code === APP_ACCOUNT_TOKEN_MISMATCH) {
          await held.hold(id, account)
          return { otherAccount: true }
        }
        // No network, a 5xx, a 404 from a server being deployed, a 429, a session being renewed:
        // left unfinished, tried again on the next launch, foreground or reconnection
        if (isTransientError(e)) {
          remember(id, account, { later: true })
          return { later: true }
        }
        // Anything else (a 400, a product the server doesn't sell) would be refused again: left
        // unfinished in case the server was wrong, but not sent again by itself for a day
        console.log('Verifying the transaction failed:', e?.status, e?.code)
        reportIapFailed({ stage: 'verify', status: e?.status, code: e?.code })
        await held.fail(id, account)
        return { error: true }
      }
    },
    [qc]
  )

  const deliver = useCallback(
    (purchase, { explicit = false } = {}) => {
      const id = txId(purchase)
      // Answered moments ago for this account: StoreKit's launch replay and the retry when the
      // account is known bring it twice. A {later} is only shared for a few seconds, and never
      // with a purchase or a Restore, which ask again.
      const done = finished.current.get(id)
      // A {deferred} (a Play payment still pending) the same: it may be paid by the next delivery.
      const brief = done?.outcome.later || done?.outcome.deferred
      const fresh = done && done.account === userIdRef.current && Date.now() - done.at < (brief ? LATER_SHARED_MS : 60_000)
      if (fresh && !(brief && explicit)) {
        return Promise.resolve({ ...done.outcome, repeat: true })
      }
      const running = inFlight.current.get(id)
      if (running) return running
      const run = deliverNow(purchase, id, explicit).finally(() => inFlight.current.delete(id))
      inFlight.current.set(id, run)
      return run
    },
    [deliverNow]
  )

  // Said only when a transaction nobody waited for turned the plan on, not for a renewal.
  // Unknown until /me answers (a transaction replayed at launch): then nothing. Never while a
  // purchase or a Restore is under way (it says its own outcome), and once per transaction.
  const announce = (before, outcome, id) => {
    if (outcome.repeat || waiter.current || phaseRef.current) return
    if (outcome.ok && before && !hasPro(before) && hasPro(outcome.data)) {
      if (announced.current.has(id)) return
      announced.current.add(id)
      Toast.show({ type: 'success', text1: tRef.current.successTitle, text2: tRef.current.successBody })
    }
  }

  useEffect(() => {
    if (!store.storeAvailable()) return
    const offPurchase = store.onPurchase(async (purchase) => {
      if (!inGroup(purchase.productId)) return
      if (purchase.purchaseState === 'pending') {
        // Ask to Buy, or a payment still processing: nothing to deliver yet
        settle({ deferred: true })
        return
      }
      if (purchase.purchaseState && purchase.purchaseState !== 'purchased') return
      const w = waiter.current
      if (w) setPhase('verifying')
      const before = qc.getQueryData(keyRef.current)
      // While a purchase waits, what StoreKit brings is that purchase: sent whatever came before
      const outcome = await deliver(purchase, { explicit: !!w })
      if (w && waiter.current === w && settle(outcome)) return
      announce(before, outcome, txId(purchase))
    })
    // Only an error about this purchase ends it: a cancel, Ask to Buy, or one for the plan's
    // products. Others (a background transaction of something else) leave it waiting.
    const offError = store.onPurchaseError((error) => {
      if (store.isUserCancelled(error)) settle({ cancelled: true })
      else if (store.isDeferred(error)) settle({ deferred: true })
      else if (inGroup(error?.productId)) {
        purchaseFailures.fail('purchase', error?.code)
        settle({ error: true })
      }
    })
    void store.connectStore()
    return () => {
      offPurchase()
      offError()
    }
  }, [deliver])

  // StoreKit hands unfinished transactions over by itself only at launch. They go to the server
  // again when an account signs in afterwards (one bought for it reaches it, one refused for
  // another account gets another chance; deliver() skips those already refused for this one),
  // when the app comes back to the foreground, and when the network comes back.
  const retrying = useRef(false)
  const retryPending = useCallback(async () => {
    const account = userIdRef.current
    if (!account || !store.storeAvailable() || retrying.current) return
    retrying.current = true
    try {
      const pending = await store.pendingTransactions().catch(() => [])
      for (const purchase of pending) {
        if (userIdRef.current !== account) return
        if (purchase.purchaseState && purchase.purchaseState !== 'purchased') continue
        const before = qc.getQueryData(subscriptionKey(account))
        announce(before, await deliver(purchase), txId(purchase))
      }
    } finally {
      retrying.current = false
    }
  }, [deliver, qc])

  useEffect(() => {
    if (owner) void retryPending()
  }, [owner, retryPending])

  // Back from the background or back online: the transactions left unfinished go again, and a
  // /config that failed is asked again (signed out nothing else refreshes it). Not when the app
  // only went inactive (Control Center, Face ID, StoreKit's own sheet during a purchase).
  const onReturn = useCallback(() => {
    void retryPending()
    if (configRef.current.isError) void configRef.current.refetch()
  }, [retryPending])
  useEffect(() => onForeground(onReturn), [onReturn])
  useNetworkStatus(onReturn)

  /**
   * Whether this Apple ID already pays for Pro on another Expensia account: an active subscription
   * of the plan's group bought with another account's token. Buying again would charge it twice
   * and the server would keep the plan on the first account (409 TRANSACTION_OTHER_ACCOUNT).
   */
  const appleIdTaken = useCallback(async () => {
    // Without an account, the token a purchase made here would carry
    const own = userIdRef.current ?? (guestBuyerRef.current ? await getPurchaseToken().catch(() => null) : null)
    const account = String(own ?? '').toLowerCase()
    if (!account || !store.storeAvailable()) return false
    const active = await store.activeSubscriptions().catch(() => [])
    return active.some((p) => {
      if (store.isFamilyShared(p)) return false
      const token = store.accountTokenOf(p).toLowerCase()
      return UUID.test(token) && token !== account
    })
  }, [])

  // Whether this account's own subscription renews, as StoreKit on this iPhone has it (its renewal
  // info): turning auto-renew off in Apple's sheet shows here at once, while the server's
  // willRenew waits for Apple's notification. Null when this Apple ID has no subscription of the
  // account's (bought elsewhere, another Apple ID, the mock store): /me alone decides then.
  const [deviceWillRenew, setDeviceWillRenew] = useState(null)
  const readRenewal = useCallback(async () => {
    const account = String(userIdRef.current ?? '').toLowerCase()
    if (!account || !store.storeAvailable()) return setDeviceWillRenew(null)
    const active = await store.activeSubscriptions().catch(() => [])
    const mine = active.find((p) => store.accountTokenOf(p).toLowerCase() === account)
    setDeviceWillRenew(store.willAutoRenew(mine))
  }, [])
  useEffect(() => {
    void readRenewal()
    return onForeground(() => void readRenewal())
  }, [owner, readRenewal])
  // Apple's sheet to cancel or turn the plan back on: when it closes, read both answers again
  const manage = useCallback(async () => {
    await whileSystemUI(() => store.openManageSubscriptions())
    void readRenewal()
    void qc.invalidateQueries({ queryKey: keyRef.current })
  }, [readRenewal, qc])

  /**
   * Buys a product for the signed-in account. Resolves { ok } | { cancelled } | { deferred } |
   * { otherAccount } | { later } | { error }.
   */
  const purchase = useCallback(
    async (sku) => {
      // Every purchase made here carries the account's id as appAccountToken, so it reaches this
      // account wherever it is restored: never charge one without it
      // Without an account: this iPhone's purchase token, the invisible account's id once claimed
      let token = UUID.test(String(userIdRef.current ?? '')) ? String(userIdRef.current) : null
      if (!token && !userIdRef.current && guestBuyerRef.current) token = await getPurchaseToken().catch(() => null)
      if (!token || !UUID.test(token)) return { error: true }
      // Never charge an Apple ID that already pays for Pro on another account
      if (await appleIdTaken()) return { otherAccount: true }
      // The plan before buying: if the answer comes after the paywall stopped waiting, the toast
      // says it went through
      const before = qc.getQueryData(keyRef.current)
      setPhase('purchasing')
      purchaseFailures.begin()
      try {
        settle({ cancelled: true }) // a purchase left waiting is over
        const outcome = new Promise((resolve) => {
          waiter.current = { resolve, timer: null }
        })
        const w = waiter.current
        let bought = null
        try {
          bought = await whileSystemUI(() => store.buy(sku, token))
        } catch (e) {
          if (!store.isUserCancelled(e) && !store.isDeferred(e)) purchaseFailures.fail('buy', e?.code)
          settle(store.isUserCancelled(e) ? { cancelled: true } : store.isDeferred(e) ? { deferred: true } : { error: true })
        }
        if (waiter.current === w) {
          // StoreKit's own answer may carry the transaction: delivered from here too, in case the
          // listener never brings it (deliver shares the run when it does)
          const got = [bought].flat().find((p) => p && inGroup(p.productId))
          if (got?.purchaseState === 'pending') settle({ deferred: true })
          else if (got && (!got.purchaseState || got.purchaseState === 'purchased')) {
            setPhase('verifying')
            void deliver(got, { explicit: true }).then((o) => {
              if (waiter.current === w) settle(o)
              // Past the wait (PURCHASE_TIMEOUT_MS) nobody shows this outcome: the toast does
              else announce(before, o, txId(got))
            })
          }
        }
        // However it goes, the button never spins forever: past this the purchase is said to be
        // safe, and it reaches the account in the background (the toast says when)
        if (waiter.current === w) w.timer = setTimeout(() => waiter.current === w && settle({ later: true }), PURCHASE_TIMEOUT_MS)
        return await outcome
      } finally {
        setPhase(null)
      }
    },
    [deliver, qc, appleIdTaken]
  )

  /** "Restore purchases": resolves { ok } | { none } | { otherAccount } | { familyShared } | { deferred } | { later } | { error } | { cancelled } */
  const restore = useCallback(async () => {
    // Without an account it goes to claim: the purchase brings back its invisible account
    if (!userIdRef.current && !guestBuyerRef.current) return { error: true }
    setPhase('restoring')
    try {
      const transactions = await whileSystemUI(() => store.restoreTransactions())
      // One a family member shares is never this account's: finished quietly, and said only if
      // it's all there is
      const shared = transactions.filter(store.isFamilyShared)
      shared.forEach((p) => void store.finish(p).catch(() => {}))
      const own = transactions.filter((p) => !store.isFamilyShared(p))
      if (own.length === 0) {
        if (shared.length) return { familyShared: true }
        await qc.invalidateQueries({ queryKey: keyRef.current })
        return { none: true }
      }
      // Restore just ran AppStore.sync(): these are signed already, no need to ask StoreKit again
      own.forEach((p) => resigned.current.add(txId(p)))
      // Newest first, until one gives the plan. Asked for: each is sent even if it was refused
      // before (that costs a verify, and it's the person's call). No network or a 429 ends the
      // round: the next ones would only get the same.
      let first = null
      for (const p of own) {
        const outcome = await deliver(p, { explicit: true })
        if (outcome.ok || outcome.later) return outcome
        first ??= outcome
      }
      return first
    } catch (e) {
      // Closed Apple's sign-in prompt: nothing to say
      if (store.isUserCancelled(e)) return { cancelled: true }
      console.log('Restore failed:', e?.message)
      reportIapFailed({ stage: 'restore', code: e?.code })
      return { error: true }
    } finally {
      setPhase(null)
    }
  }, [deliver, qc])

  // ─── Sync paused ───────────────────────────────────────────────────────────
  // Without Pro (once plans are enforced) the server refuses every backup route: the app goes on
  // as on a device without an account, everything saved here, and sync waits in silence. /me says
  // so before any request does, so saves don't even try; once it says Pro again, sync goes on.
  const [syncPaused, setSyncPaused] = useState(isSyncPaused())
  useEffect(() => onSyncPausedChange(setSyncPaused), [])
  const backupAllowed = owner && !isGuest && query.isSuccess ? (subscription?.enforced && !hasPro(subscription) ? 'no' : 'yes') : null
  useEffect(() => {
    if (backupAllowed === 'no') pauseSync()
    else if (backupAllowed === 'yes' && isSyncPaused()) void syncAll().catch(() => false).then(() => qc.invalidateQueries())
  }, [backupAllowed])

  // How the home screen speaks of the backup: 'paused' for an account whose data is in the cloud
  // without Pro to sync it (it had Pro and lost it, or it synced before plans were charged),
  // 'billing' for a payment Apple keeps retrying, 'local' for one with nothing in the cloud.
  // null with Pro, without an account, or while plans aren't enforced.
  // Whether the cloud has data: /me's backup.hasCloudData when the server says it; otherwise rows
  // on this iPhone that reached the cloud once (a new iPhone has none: only the server can tell).
  const noBackup = !!owner && !isGuest && !!subscription?.enforced && !hasPro(subscription)
  const [cloudCopies, setCloudCopies] = useState(false)
  useEffect(() => {
    if (!noBackup) return
    let live = true
    void hasCloudCopies()
      .then((found) => live && setCloudCopies(found))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [noBackup, owner])
  const cloudFlag = subscription?.backup?.hasCloudData
  const hasCloudData = typeof cloudFlag === 'boolean' ? cloudFlag : cloudCopies
  const backup = noBackup
    ? subscription.status === 'billing_retry'
      ? 'billing'
      : LAPSED.includes(subscription.status) || hasCloudData
        ? 'paused'
        : 'local'
    : null
  // When the server deletes the paused backup, if it says (/me's backup.deleteAt)
  const backupDeleteAt = backup === 'paused' || backup === 'billing' ? subscription?.backup?.deleteAt ?? null : null

  return (
    <SubscriptionContext
      value={{
        subscription,
        configEnforced,
        planCredits,
        needsPro,
        gate,
        loading: query.isLoading,
        // Whether the plan and the server's offer are known (or failed): what useProNudges waits for
        planReady: (owner ? !query.isPending : true) && !config.isPending,
        refresh: () => qc.invalidateQueries({ queryKey: keyRef.current }),
        // Selling needs a store and a server that sells; managing a plan only the store
        canBuy: store.storeAvailable() && proOffered,
        canManage: store.storeAvailable(),
        proOffered,
        offerState,
        retryOffer,
        backup,
        backupDeleteAt,
        // Whether the account's cloud has data (meaningful without Pro): for the sign-out alert
        hasCloudData,
        // Whether the account had Pro and lost it (what the Pro reminder waits for)
        lapsed: !!owner && !!subscription?.enforced && !hasPro(subscription) && LAPSED.includes(subscription.status),
        // Pay first, account later: Pro on an invisible account (no sync, chat or MCP until saved)
        isGuest,
        phase,
        purchase,
        restore,
        appleIdTaken,
        manage,
        // When the plan ends because auto-renew is off (Settings, the paywall, Home's last days)
        endsAt: owner ? endsAt(subscription, deviceWillRenew) : null,
        syncPaused,
      }}
    >
      {children}
    </SubscriptionContext>
  )
}

export function useSubscription() {
  return use(SubscriptionContext)
}
