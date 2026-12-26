import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as authService from '../services/authService'
import { fetchUser, refreshTokens } from '../services/apiService'
import { initialSync, isSyncPaused, pauseSync, switchAccountData, syncAll, wipeLocalData } from '../services/syncService'
import { fetchSubscription, hasPro, subscriptionKey } from '../services/subscriptionService'
import Toast from 'react-native-toast-message'
import { es, en } from '../utils/languages'
import { onForeground } from '../utils/foreground'
import { forgetSaveAccount } from '@utils/saveAccount'
import { showAlert } from '../utils/keyboard'
import { setMonitoringUser } from '../services/monitoring'

// How long signing in waits for the plan before syncing anyway (a slow /me must not hold the sync)
const PLAN_WAIT_MS = 4000

const AuthContext = createContext(null)

export function AuthContextProvider({ children }) {
  const qc = useQueryClient()
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [backendUser, setBackendUser] = useState(null)
  // Pay first, account later: the invisible account a purchase made without signing in got
  // ({ id, kind: 'anonymous', name }). Its session is stored like any other, so the API calls
  // (the plan, the AI features) carry it, but isLoggedIn stays false: no sync, no account in
  // Settings, the app as on a device without an account until it is saved (startSession).
  const [guest, setGuest] = useState(null)
  const [loading, setLoading] = useState(true)
  // The latest account, for listeners and AppState callbacks that outlive a render
  const userRef = useRef(null)
  const refreshInFlight = useRef(null)
  // A brand-new account signed up from the welcome screen has no profile on the device yet:
  // the onboarding makes it (with its accounts and cards), so nothing must create it before.
  // The flag holds the id of that account: signing in to any other one (an existing account
  // after signing up but not verifying) drops it, or that account would go through the
  // onboarding and upload a second set of accounts.
  const [needsOnboarding, setNeedsOnboardingState] = useState(false)
  const needsOnboardingRef = useRef(null)

  function markOnboarding(userId) {
    const id = userId ? String(userId) : null
    needsOnboardingRef.current = id
    setNeedsOnboardingState(!!id)
    return authService.setNeedsOnboarding(id).catch(() => {})
  }

  /** Read right after startSession (the state of this render is older) */
  const onboardingPending = () => !!needsOnboardingRef.current

  /** The onboarding created the profile */
  const finishOnboarding = () => (needsOnboardingRef.current ? markOnboarding(null) : Promise.resolve())

  function showUser(user) {
    userRef.current = user
    setBackendUser(user)
  }

  // The stored account is what the API said at sign-in. Re-read it (back in the foreground,
  // after a token renewal, or when the API says the email is verified already) so a code
  // confirmed meanwhile clears "Verify your email" and brings back the Chat tab.
  function refreshUser() {
    if (!refreshInFlight.current) {
      refreshInFlight.current = (async () => {
        const current = userRef.current
        if (!current?.id) return current
        const { data, errorType } = await fetchUser(current.id)
        // A session that ended meanwhile (logout) must not come back through this answer
        if (errorType || !data?.user || userRef.current?.id !== current.id) return userRef.current
        const fresh = data.user
        await authService.saveBackendUser(fresh)
        showUser(fresh)
        if (current.emailVerified === false && fresh.emailVerified !== false) {
          // Verified since this session started: its token still says otherwise and the data
          // routes would refuse it, so renew it, then upload this device's data like a sign-in
          // does: in the background, so the screen waiting on this answer doesn't wait for the
          // sync. A foreground sync starting meanwhile shares this one (syncAll).
          await refreshTokens()
          void initialSync().catch(() => false).then(() => qc.invalidateQueries())
        }
        return fresh
      })()
        .catch(() => userRef.current)
        .finally(() => {
          refreshInFlight.current = null
        })
    }
    return refreshInFlight.current
  }

  useEffect(() => {
    async function restoreSession() {
      let loggedIn = false
      let user = null
      try {
        loggedIn = await authService.isLoggedIn()
        if (loggedIn) {
          user = await authService.getBackendUser()
          if (authService.isGuestUser(user)) {
            // An invisible account: its plan and AI calls only, nothing to sync
            setGuest(user)
            return
          }
          showUser(user)
          // Before the guard decides between onboarding and tabs (loading ends below). '1' was
          // stored before the flag named its account: it can only be this session's.
          const pending = await authService.getNeedsOnboarding().catch(() => null)
          if (pending && (pending === '1' || pending === String(user?.id))) {
            needsOnboardingRef.current = String(user?.id)
            setNeedsOnboardingState(true)
          } else if (pending) {
            await authService.setNeedsOnboarding(null).catch(() => {})
          }
          setIsLoggedIn(true)
        }
      } catch (e) {
        // The app waits on this before showing anything, so a keychain error or a corrupted stored
        // user must not leave it stuck on the splash: carry on as logged out, and drop whatever was
        // stored so the API layer doesn't keep using tokens the UI no longer shows as a session.
        console.error('restoreSession', e)
        if (loggedIn) await authService.clearAuth().catch(() => {})
        loggedIn = false
      } finally {
        setLoading(false)
      }
      if (!loggedIn || authService.isGuestUser(user)) return
      // Sessions from before the data owner was stored: this device's data is theirs
      if (!(await authService.getDataOwner().catch(() => null)) && user?.id) {
        await authService.setDataOwner(user.id).catch(() => {})
      }
      // Sync on every cold start so Device B sees changes from Device A and anything
      // that could not go up last time is tried again.
      // Runs after the UI is up so a slow network never holds the splash screen.
      await refreshUser()
      await syncAll().catch(() => false)
      qc.invalidateQueries()
    }
    restoreSession()
  }, [])

  // Crash reports name the account by its id only (services/monitoring), and no one once it signs
  // out. An invisible account (a purchase without signing in) has an id too.
  const monitoredId = backendUser?.id ?? guest?.id ?? null
  useEffect(() => setMonitoringUser(monitoredId), [monitoredId])

  // The backend rejected the refresh token: reflect the logout in the UI right away
  useEffect(() => {
    return authService.onSessionEnded(() => {
      setIsLoggedIn(false)
      showUser(null)
      setGuest(null)
    })
  }, [])

  // A renewed token may come after the email was confirmed: re-read the account
  useEffect(() => authService.onSessionRefreshed(() => void refreshUser()), [])

  // Full sync whenever the app comes back from the background (logged-in only). Not when it was
  // only inactive: Control Center, Face ID or a system sheet bring it straight back.
  useEffect(() => {
    if (!isLoggedIn) return
    return onForeground(async () => {
      await refreshUser()
      await syncAll().catch(() => false)
      qc.invalidateQueries()
    })
  }, [isLoggedIn])

  // Another account's data is on the device. What it never uploaded exists nowhere else, so the
  // user decides: 'keep' (it goes up to this account), 'discard', or null to stay signed out.
  function askNeverUploaded(counts, language) {
    const t = (language === 'en' ? en : es).accountSwitch
    return new Promise((resolve) => {
      showAlert(t.title(counts), t.body, [
        { text: t.keep, onPress: () => resolve('keep') },
        { text: t.discard, style: 'destructive', onPress: () => resolve('discard') },
        { text: t.cancel, style: 'cancel', onPress: () => resolve(null) },
      ], { cancelable: true, onDismiss: () => resolve(null) })
    })
  }

  // Every way in (password, Apple, sign-up, a verified email, a password reset, saving an
  // invisible account) ends here with the API's session: { user, accessToken, refreshToken }.
  // The account has no language of its own, so the screen that signs in says which one to greet
  // in. `onboarding`: a new account with no profile on the device yet, which the onboarding will
  // create. Returns false when the user chose to stay out (nothing was stored or changed).
  async function startSession(session, { language, onboarding = false } = {}) {
    const { user, accessToken, refreshToken } = session
    // Data left by a different account (its session ended without a logout): what reached its
    // cloud leaves the device. What never went up is never deleted without asking.
    const owner = await authService.getDataOwner().catch(() => null)
    if (owner && owner !== String(user.id)) {
      if (!(await switchAccountData((counts) => askNeverUploaded(counts, language)))) return false
      // The lists on screen still show the previous account's rows
      qc.invalidateQueries()
    }
    if (onboarding) await markOnboarding(user.id)
    await authService.setDataOwner(user.id)
    await authService.saveTokens(accessToken, refreshToken)
    await authService.saveBackendUser(user)
    await authService.retirePurchaseToken(user.id).catch(() => {})
    showUser(user)
    setGuest(null)
    // Only the account that signed up goes on to its onboarding (it comes back here once its
    // email is verified). Dropped in the same render that shows this account, or the local
    // profile would be made from the previous one in between.
    if (needsOnboardingRef.current && needsOnboardingRef.current !== String(user.id)) void markOnboarding(null)
    setIsLoggedIn(true)

    // Saved from an invisible account into one that already had Pro: the server kept both
    // purchases apart, so this Apple ID may be paying twice. Says how to cancel the other one.
    if (session.conflict === 'EXISTING_HAS_PRO') {
      const tg = (language === 'en' ? en : es).guest
      setTimeout(() => showAlert(tg.conflictTitle, tg.conflictBody), 600)
    }

    // Until the email is verified the API refuses data routes, so syncing would only fail.
    // The verify screen calls back here with the verified session.
    if (user?.emailVerified === false) return true

    // The sign-in screen closes now: with thousands of rows the sync takes a while, so it runs
    // in the background behind a "Syncing…" indicator (useSyncing) and the app stays usable.
    const t = (language === 'en' ? en : es).toast
    void syncAfterSignIn(user.id, t)
    return true
  }

  /**
   * Pay first, account later: the session of the invisible account a claimed purchase belongs to
   * (POST /subscriptions/claim). Stored as any session, but nothing syncs and no data owner is set:
   * what's on this device stays as made without a session, and goes up to whichever account it is
   * saved as (startSession).
   */
  async function startGuestSession({ user, accessToken, refreshToken }) {
    await authService.saveTokens(accessToken, refreshToken)
    await authService.saveBackendUser(user)
    // The next purchase or restore without an account carries this account's id
    await authService.setPurchaseToken(user.id).catch(() => {})
    setGuest(user)
  }

  // The invisible account was deleted on the server: forget its session and its purchase token.
  // The data on this iPhone stays, as data without an account (no data owner was ever set).
  async function endGuestSession() {
    await authService.clearAuth()
    await authService.forgetPurchaseToken().catch(() => {})
    await forgetSaveAccount().catch(() => {})
    setGuest(null)
    qc.invalidateQueries()
  }

  // Upload what this device made without a session, then pull the account. What could not go
  // up stays marked and is tried again on the next foreground, as with any sync. The plan comes
  // first: an account without Pro (plans enforced) has no sync, so nothing says "syncing" and
  // nothing is tried (the home screen's banner says where the data is).
  async function syncAfterSignIn(userId, t) {
    const plan = await Promise.race([fetchSubscription().catch(() => null), new Promise((r) => setTimeout(() => r(null), PLAN_WAIT_MS))])
    if (userRef.current?.id !== userId) return
    if (plan) qc.setQueryData(subscriptionKey(userId), plan)
    if (plan?.enforced && !hasPro(plan)) {
      pauseSync()
      Toast.show({ type: 'success', text1: t.loginSuccessTitle })
      return
    }
    Toast.show({ type: 'success', text1: t.loginSuccessTitle, text2: t.loginSyncingSub })
    const synced = await initialSync().catch(() => false)
    // Refetch from SQLite so the UI shows the pulled data
    qc.invalidateQueries()
    // A logout meanwhile cancels the sync: nothing to report then. Nor while the plan has no
    // sync: the home screen's banner says so.
    if (!synced && userRef.current?.id === userId && !isSyncPaused()) {
      Toast.show({ type: 'info', text1: t.loginSyncLaterTitle, text2: t.loginSyncLaterSub })
    }
  }

  // Logging out leaves nothing of the account on the device: its data is in the cloud
  // and comes back on the next login (Settings then removes the local profile too). The logout sheet warns first when something has
  // not been uploaded yet (countUnsynced).
  async function logout() {
    await authService.clearAuth()
    setIsLoggedIn(false)
    showUser(null)
    await wipeLocalData()
    await authService.clearDataOwner()
    await markOnboarding(null)
    qc.invalidateQueries()
  }

  return (
    <AuthContext.Provider
      value={{ isLoggedIn, backendUser, guest, loading, startSession, startGuestSession, endGuestSession, refreshUser, logout, needsOnboarding, onboardingPending, finishOnboarding }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
