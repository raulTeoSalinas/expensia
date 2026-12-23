import { createContext, use, useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Toast from 'react-native-toast-message'
import { useAuth } from './authContext'
import { ExpensiaContext } from './expensiaContext'
import { onCreditsRemaining } from '../services/apiService'
import { isSyncPaused, onSyncPausedChange, syncAll } from '../services/syncService'
import {
  APP_ACCOUNT_TOKEN_MISMATCH,
  fetchSubscription,
  fetchSubscriptionConfig,
  SUBSCRIPTION_CONFIG_KEY,
  PLAN_CREDITS,
  hasPro,
  isTransientError,
  TRANSACTION_OTHER_ACCOUNT,
  verifyAppleTransaction,
} from '../services/subscriptionService'
import * as store from '../services/store'
import * as held from '../services/heldTransactions'
import { es, en } from '@utils/languages'
import { openProSheet } from '@utils/plan'
import { syncTrialReminder } from '@utils/trialReminder'

// Expensia Pro across the app:
//   - the account's plan from /api/subscriptions/me (React Query), read again on every launch
//     and back in the foreground (authContext invalidates all queries after its sync), and kept
//     current by the X-Credits-Remaining header of the AI routes;
//   - one StoreKit listener for the whole app, so a transaction that arrives at any moment
//     (a purchase, a renewal, Ask to Buy approved later, one left unfinished last time) goes
//     to the server, and is finished only once the server has confirmed it;
//   - purchase() and restore() for the paywall and Settings.
// Whether anything is locked is never decided here: the server answers 402 when it is.

const SubscriptionContext = createContext(null)

export const subscriptionKey = (userId) => ['subscription', userId ?? null]

// Apple takes appAccountToken only as a UUID (the API's ids are)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function SubscriptionProvider({ children }) {
  const qc = useQueryClient()
  const { isLoggedIn, backendUser } = useAuth()
  const { user } = use(ExpensiaContext)
  const lang = user?.language === 'en' ? 'en' : 'es'
  const langRef = useRef(lang)
  langRef.current = lang
  const t = (lang === 'en' ? en : es).subscription
  const tRef = useRef(t)
  tRef.current = t

  const userId = isLoggedIn ? backendUser?.id ?? null : null
  // Until the email is verified the API refuses the account's routes
  const verified = isLoggedIn && backendUser?.emailVerified !== false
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

  // Whether plans are enforced, known without an account: the onboarding offers Pro only then
  const config = useQuery({ queryKey: SUBSCRIPTION_CONFIG_KEY, queryFn: fetchSubscriptionConfig, staleTime: 10 * 60_000, retry: 0 })
  const configEnforced = config.data?.enforced === true
  // What each plan brings and what each call costs, from /config or the fallback while it loads or fails
  const planCredits = config.data?.credits ?? PLAN_CREDITS

  // Whether a Pro feature has to ask for Pro before calling the server, so a recording or a photo
  // isn't spent on a call that would be refused. Signed in, /me decides (unknown until it answers:
  // then the server's 402 does); signed out, the public config.
  const subscription = query.data ?? null
  const needsPro = owner ? !!subscription?.enforced && !hasPro(subscription) : configEnforced
  const needsProRef = useRef(needsPro)
  needsProRef.current = needsPro
  /** Opens the feature's sheet and resolves true when the feature needs Pro first */
  const gate = useCallback((source) => {
    if (!needsProRef.current) return false
    openProSheet(source)
    return true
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
  // The purchase the paywall waits for: { sku, resolve }. Any other transaction is handled
  // in the background and only announced with a toast.
  const waiter = useRef(null)
  const inFlight = useRef(new Set())
  const [phase, setPhase] = useState(null) // null | 'purchasing' | 'verifying' | 'restoring'

  const settle = (sku, outcome) => {
    const w = waiter.current
    if (w && (!sku || w.sku === sku)) {
      waiter.current = null
      w.resolve(outcome)
      return true
    }
    return false
  }

  /**
   * Sends one transaction to the server and finishes it once the server has it.
   * Resolves { ok, data } | { otherAccount } | { later } | { error }.
   */
  const deliver = useCallback(
    async (purchase) => {
      const id = purchase.transactionId ?? purchase.id
      if (inFlight.current.has(id)) return { later: true }
      // Without a session there is no account to give it to: StoreKit hands it over again
      // on the next launch, unfinished
      const account = userIdRef.current
      if (!account) return { later: true }
      inFlight.current.add(id)
      try {
        // Already refused (403) for this same account: the answer would be the same
        if (await held.isHeldFor(id, account)) return { otherAccount: true }
        const jws = await store.signedTransactionOf(purchase)
        if (!jws) return { error: true }
        const data = await verifyAppleTransaction(jws, langRef.current)
        qc.setQueryData(keyRef.current, data)
        await store.finish(purchase).catch((e) => console.log('finishTransaction failed:', e?.message))
        void held.release(id)
        // Sync may have paused for lack of a plan: go on now
        if (isSyncPaused()) void syncAll().catch(() => false).then(() => qc.invalidateQueries())
        return { ok: true, data }
      } catch (e) {
        if (e?.code === TRANSACTION_OTHER_ACCOUNT) {
          // The server already gave this subscription to another account: delivered, so
          // StoreKit can let it go (it would come back on every launch otherwise)
          await store.finish(purchase).catch(() => {})
          void held.release(id)
          return { otherAccount: true }
        }
        // Bought for another Expensia account (or with no account at all): not finished, so it
        // reaches that account when it signs in on this iPhone. Not sent again while this
        // account is the one signed in.
        if (e?.code === APP_ACCOUNT_TOKEN_MISMATCH) {
          await held.hold(id, account)
          return { otherAccount: true }
        }
        // No network, a 5xx, a session being renewed: left unfinished, tried again next launch
        if (isTransientError(e)) return { later: true }
        console.log('Verifying the transaction failed:', e?.status, e?.code)
        return { error: true }
      } finally {
        inFlight.current.delete(id)
      }
    },
    [qc]
  )

  useEffect(() => {
    if (!store.storeAvailable()) return
    const offPurchase = store.onPurchase(async (purchase) => {
      if (purchase.purchaseState === 'pending') {
        // Ask to Buy, or a payment still processing: nothing to deliver yet
        settle(purchase.productId, { deferred: true })
        return
      }
      if (purchase.purchaseState && purchase.purchaseState !== 'purchased') return
      const waited = waiter.current?.sku === purchase.productId
      if (waited) setPhase('verifying')
      // Unknown until /me answers (a transaction replayed at launch): then say nothing
      const before = qc.getQueryData(keyRef.current)
      const outcome = await deliver(purchase)
      if (settle(purchase.productId, outcome)) return
      // Not something the paywall is waiting for (an Ask to Buy approved later, one left
      // unfinished): say so only when it turned the plan on, not for a renewal
      if (outcome.ok && before && !hasPro(before) && hasPro(outcome.data)) {
        Toast.show({ type: 'success', text1: tRef.current.successTitle, text2: tRef.current.successBody })
      }
    })
    const offError = store.onPurchaseError((error) => {
      settle(null, store.isUserCancelled(error) ? { cancelled: true } : store.isDeferred(error) ? { deferred: true } : { error: true })
    })
    void store.connectStore()
    return () => {
      offPurchase()
      offError()
    }
  }, [deliver])

  // StoreKit hands unfinished transactions over only at launch. When an account signs in
  // afterwards (or the session was not ready when they came), they go to the server now: one
  // bought for this account reaches it, and one the server refused for another account (403)
  // gets another chance. deliver() skips those already refused for this same account.
  useEffect(() => {
    if (!owner || !store.storeAvailable()) return
    let cancelled = false
    void (async () => {
      const pending = await store.pendingTransactions().catch(() => [])
      for (const purchase of pending) {
        if (cancelled || userIdRef.current !== owner) return
        if (purchase.purchaseState && purchase.purchaseState !== 'purchased') continue
        const before = qc.getQueryData(keyRef.current)
        const outcome = await deliver(purchase)
        if (outcome.ok && before && !hasPro(before) && hasPro(outcome.data)) {
          Toast.show({ type: 'success', text1: tRef.current.successTitle, text2: tRef.current.successBody })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [owner, deliver, qc])

  /**
   * Buys a product for the signed-in account. Resolves { ok } | { cancelled } | { deferred } |
   * { otherAccount } | { later } | { error }.
   */
  const purchase = useCallback(async (sku) => {
    // The server refuses a purchase without appAccountToken = the account's id: never charge one
    const token = UUID.test(String(userIdRef.current ?? '')) ? String(userIdRef.current) : null
    if (!token) return { error: true }
    setPhase('purchasing')
    try {
      const outcome = new Promise((resolve) => {
        settle(null, { cancelled: true }) // a purchase left waiting is over
        waiter.current = { sku, resolve }
      })
      await store.buy(sku, token).catch((e) => {
        settle(sku, store.isUserCancelled(e) ? { cancelled: true } : { error: true })
      })
      return await outcome
    } finally {
      setPhase(null)
    }
  }, [])

  /** "Restore purchases": resolves { ok } | { none } | { otherAccount } | { later } | { error } */
  const restore = useCallback(async () => {
    if (!userIdRef.current) return { error: true }
    setPhase('restoring')
    try {
      const transactions = await store.restoreTransactions()
      if (transactions.length === 0) {
        await qc.invalidateQueries({ queryKey: keyRef.current })
        return { none: true }
      }
      return await deliver(transactions[0])
    } catch (e) {
      console.log('Restore failed:', e?.message)
      return { error: true }
    } finally {
      setPhase(null)
    }
  }, [deliver, qc])

  // ─── Sync paused ───────────────────────────────────────────────────────────
  // A discreet notice, once per launch; Settings keeps showing it
  const [syncPaused, setSyncPaused] = useState(isSyncPaused())
  const told = useRef(false)
  useEffect(
    () =>
      onSyncPausedChange((value) => {
        setSyncPaused(value)
        if (!value || told.current) return
        told.current = true
        Toast.show({
          type: 'info',
          text1: tRef.current.syncPaused,
          text2: tRef.current.syncPausedBody,
          onPress: () => {
            Toast.hide()
            openProSheet('sync')
          },
        })
      }),
    []
  )

  return (
    <SubscriptionContext
      value={{
        subscription,
        configEnforced,
        planCredits,
        needsPro,
        gate,
        loading: query.isLoading,
        refresh: () => qc.invalidateQueries({ queryKey: keyRef.current }),
        canBuy: store.storeAvailable(),
        phase,
        purchase,
        restore,
        manage: store.openManageSubscriptions,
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
