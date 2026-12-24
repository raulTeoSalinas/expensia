import { useSyncExternalStore } from 'react'
import { Linking, Platform } from 'react-native'
import * as LocalAuthentication from 'expo-local-authentication'
import * as SecureStore from 'expo-secure-store'

// Lock the app with Face ID / Touch ID (or the phone's code). Free, off by default, local only: the
// preference lives in this phone's SecureStore and never syncs.
//
// When it asks (components/AppLock.js drives this from AppState):
//   - always on a cold start (this module locks itself as it loads),
//   - on a return from the background once `delay` seconds have passed since the app went there
//     (0 = immediately: it locks as it goes to the background).
// While the app is inactive or in the background with the lock on, a cover with the brand hides it
// from the app switcher.
//
// System UI the app opens itself (photo and PDF pickers, the camera, the share sheet, Sign in with
// Apple or Google, the App Store's sheets, permission alerts, the Face ID prompt) also takes the
// app out of `active`. Those calls run inside `whileSystemUI`, and while one is open state changes
// neither cover the app nor start the lock's clock; only a stay away longer than SYSTEM_UI_MAX_MS
// still locks.

const KEY = 'expensia.appLock'
export const LOCK_DELAYS = [0, 60, 300] // seconds
const SYSTEM_UI_MAX_MS = 5 * 60 * 1000
// The return to `active` can arrive a moment after the picker's promise resolves
const SYSTEM_UI_GRACE_MS = 1000

function readPref() {
  try {
    const raw = SecureStore.getItem(KEY)
    const p = raw ? JSON.parse(raw) : null
    return { enabled: !!p?.enabled, delay: LOCK_DELAYS.includes(p?.delay) ? p.delay : 0 }
  } catch {
    return { enabled: false, delay: 0 }
  }
}

const pref = readPref()
let state = {
  enabled: pref.enabled,
  delay: pref.delay,
  // A cold start always asks
  locked: pref.enabled,
  // The brand over the app while it is inactive or in the background
  covered: false,
}
const listeners = new Set()
const emit = (patch) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
export const getLockState = () => state
export const useAppLock = () => useSyncExternalStore(subscribe, getLockState)

function savePref() {
  SecureStore.setItemAsync(KEY, JSON.stringify({ enabled: state.enabled, delay: state.delay })).catch((e) =>
    console.log('Saving the lock preference failed:', e?.message)
  )
}

// ——— System UI the app opened itself ———

let systemUI = 0
let systemUISince = 0
/** Runs `fn` (a picker, a share sheet, a sign-in) without letting it cover or lock the app */
export async function whileSystemUI(fn) {
  if (systemUI === 0) systemUISince = Date.now()
  systemUI += 1
  try {
    return await fn()
  } finally {
    setTimeout(() => {
      systemUI -= 1
    }, SYSTEM_UI_GRACE_MS)
  }
}
const inSystemUI = () => systemUI > 0

// ——— AppState ———

let backgroundAt = null // when the app went to the background on its own
let systemUIAway = false // ...or while system UI it opened was up

export function onAppStateChange(next) {
  if (!state.enabled) return
  if (next === 'active') {
    const away = backgroundAt == null ? 0 : Date.now() - backgroundAt
    const lock =
      backgroundAt != null && (systemUIAway ? Date.now() - systemUISince > SYSTEM_UI_MAX_MS : away >= state.delay * 1000)
    backgroundAt = null
    systemUIAway = false
    emit({ covered: false, locked: state.locked || lock })
    return
  }
  if (inSystemUI()) {
    if (next === 'background' && backgroundAt == null) {
      backgroundAt = Date.now()
      systemUIAway = true
    }
    return
  }
  if (next === 'background') {
    if (backgroundAt == null) backgroundAt = Date.now()
    // Immediately: locked before the app is even out of sight
    emit({ covered: true, locked: state.locked || state.delay === 0 })
    return
  }
  // inactive: the app switcher, Control Center, a notification pulled down
  if (!state.covered) emit({ covered: true })
}

/** Whether a return to the foreground right now would show the lock */
export function wouldLock() {
  if (!state.enabled) return false
  if (state.locked) return true
  if (backgroundAt == null) return false
  const away = Date.now() - backgroundAt
  return systemUIAway ? Date.now() - systemUISince > SYSTEM_UI_MAX_MS : away >= state.delay * 1000
}

// ——— Deep links that arrive while locked (app/+native-intent.js) ———

let heldUrl = null
export function holdUrl(url) {
  heldUrl = url
}
function releaseHeldUrl() {
  const url = heldUrl
  heldUrl = null
  // Back through the router's own handling, now unlocked
  if (url) setTimeout(() => Linking.openURL(url).catch(() => {}), 300)
}

// ——— What the phone has ———

/**
 * 'face' | 'fingerprint' | 'iris' | 'biometric' | 'passcode' | 'none': what will unlock the app.
 * 'passcode' when the phone has a code but no enrolled biometrics.
 */
export async function lockMethod() {
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync()
    if (level === LocalAuthentication.SecurityLevel.NONE) return 'none'
    if (level === LocalAuthentication.SecurityLevel.SECRET) return 'passcode'
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync()
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'face'
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'fingerprint'
    if (types.includes(LocalAuthentication.AuthenticationType.IRIS)) return 'iris'
    return 'biometric'
  } catch {
    return 'none'
  }
}

/** The method's name as the phone calls it: Face ID / Touch ID on iOS, huella / rostro on Android */
export function methodName(method, t) {
  const names = Platform.OS === 'ios' ? t.methodsIOS : t.methodsAndroid
  return names[method] ?? names.biometric
}

/**
 * The system prompt. Its own fallback to the phone's code stays on, so a face that doesn't match
 * never shuts anyone out. { ok, cancelled }
 */
export async function authenticate(t, prompt = t.prompt) {
  const result = await whileSystemUI(() =>
    LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel: t.cancel,
      disableDeviceFallback: false,
    })
  ).catch((e) => ({ success: false, error: e?.message }))
  if (result.success) return { ok: true }
  return { ok: false, error: result.error, cancelled: ['user_cancel', 'system_cancel', 'app_cancel'].includes(result.error) }
}

// ——— Changes ———

export async function unlock(t) {
  const r = await authenticate(t)
  if (r.ok) {
    emit({ locked: false, covered: false })
    releaseHeldUrl()
  }
  return r
}

/** Turning it on or off asks once; nothing changes if that fails */
export async function setLockEnabled(enabled, t) {
  if (enabled === state.enabled) return { ok: true }
  const r = await authenticate(t, enabled ? t.enablePrompt : t.disablePrompt)
  if (!r.ok) return r
  backgroundAt = null
  emit({ enabled, locked: false, covered: false })
  savePref()
  return { ok: true }
}

export function setLockDelay(delay) {
  if (!LOCK_DELAYS.includes(delay) || delay === state.delay) return
  emit({ delay })
  savePref()
}

/**
 * Off without asking, for when asking can't work or isn't the user's: the phone no longer has
 * biometrics or a code, or there is no user (a fresh install where the keychain kept the setting).
 */
export function dropLock() {
  backgroundAt = null
  emit({ enabled: false, locked: false, covered: false })
  savePref()
  releaseHeldUrl()
}
