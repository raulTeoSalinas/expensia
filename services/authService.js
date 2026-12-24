import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'

const KEYS = {
  ACCESS_TOKEN: 'expensia_access_token',
  REFRESH_TOKEN: 'expensia_refresh_token',
  BACKEND_USER: 'expensia_backend_user',
  // Whose synced data is on this device. Kept after a session expires, cleared on logout.
  DATA_OWNER: 'expensia_data_owner',
  // A new account made from the welcome screen: the onboarding still has to create the profile
  NEEDS_ONBOARDING: 'expensia_needs_onboarding',
  // Pay first, account later: the appAccountToken of a purchase made without an account. Kept in
  // the Keychain, which outlives a reinstall, and never cleared by a logout.
  PURCHASE_TOKEN: 'expensia_purchase_token',
}

/** An invisible account: made by the server when a purchase is claimed without signing in */
export const isGuestUser = (user) => user?.kind === 'anonymous'

/**
 * The UUID a purchase made without an account carries as appAccountToken. The server makes the
 * invisible account with this same id when the purchase is claimed. Created the first time.
 */
export async function getPurchaseToken() {
  const stored = await SecureStore.getItemAsync(KEYS.PURCHASE_TOKEN)
  if (stored) return stored
  const token = Crypto.randomUUID()
  await SecureStore.setItemAsync(KEYS.PURCHASE_TOKEN, token)
  return token
}

/**
 * An account signed in with this id: when it is the purchase token (the invisible account was
 * saved, same id), a purchase made later without an account needs another one, or the server
 * would take it for this full account's (409 ACCOUNT_EXISTS)
 */
export async function retirePurchaseToken(userId) {
  const stored = await SecureStore.getItemAsync(KEYS.PURCHASE_TOKEN)
  if (stored && userId && stored.toLowerCase() === String(userId).toLowerCase()) await SecureStore.deleteItemAsync(KEYS.PURCHASE_TOKEN)
}

/** The invisible account was deleted: the next purchase without an account gets a new UUID */
export async function forgetPurchaseToken() {
  await SecureStore.deleteItemAsync(KEYS.PURCHASE_TOKEN)
}

/** After a claim: the invisible account's id is the token from then on (a restore may bring another) */
export async function setPurchaseToken(token) {
  if (token) await SecureStore.setItemAsync(KEYS.PURCHASE_TOKEN, String(token))
}

export async function saveTokens(accessToken, refreshToken) {
  await SecureStore.setItemAsync(KEYS.ACCESS_TOKEN, accessToken)
  await SecureStore.setItemAsync(KEYS.REFRESH_TOKEN, refreshToken)
}

export async function getAccessToken() {
  return SecureStore.getItemAsync(KEYS.ACCESS_TOKEN)
}

export async function getRefreshToken() {
  return SecureStore.getItemAsync(KEYS.REFRESH_TOKEN)
}

export async function saveBackendUser(user) {
  await SecureStore.setItemAsync(KEYS.BACKEND_USER, JSON.stringify(user))
}

export async function getBackendUser() {
  const raw = await SecureStore.getItemAsync(KEYS.BACKEND_USER)
  return raw ? JSON.parse(raw) : null
}

export async function clearAuth() {
  await SecureStore.deleteItemAsync(KEYS.ACCESS_TOKEN)
  await SecureStore.deleteItemAsync(KEYS.REFRESH_TOKEN)
  await SecureStore.deleteItemAsync(KEYS.BACKEND_USER)
}

export async function getDataOwner() {
  return SecureStore.getItemAsync(KEYS.DATA_OWNER)
}

export async function setDataOwner(userId) {
  await SecureStore.setItemAsync(KEYS.DATA_OWNER, String(userId))
}

export async function clearDataOwner() {
  await SecureStore.deleteItemAsync(KEYS.DATA_OWNER)
}

// Apple gives the person's name only on their first sign-in to the app. If the API call then
// fails, a retry would come without it, so it is kept (per Apple user) until the API has it.
const appleNameKey = (appleUser) => `expensia_apple_name_${String(appleUser).replace(/[^\w.-]/g, '_')}`

export async function rememberAppleName(appleUser, name) {
  if (appleUser && name) await SecureStore.setItemAsync(appleNameKey(appleUser), name)
}

export async function recallAppleName(appleUser) {
  return appleUser ? SecureStore.getItemAsync(appleNameKey(appleUser)) : null
}

export async function forgetAppleName(appleUser) {
  if (appleUser) await SecureStore.deleteItemAsync(appleNameKey(appleUser))
}

/** The id of the account that signed up here and still has to go through the onboarding, or null */
export async function getNeedsOnboarding() {
  return (await SecureStore.getItemAsync(KEYS.NEEDS_ONBOARDING)) || null
}

export async function setNeedsOnboarding(userId) {
  if (userId) await SecureStore.setItemAsync(KEYS.NEEDS_ONBOARDING, String(userId))
  else await SecureStore.deleteItemAsync(KEYS.NEEDS_ONBOARDING)
}

// ─── Session-ended notifications ─────────────────────────────────────────────
// apiService clears tokens when the backend rejects the refresh token; the auth
// context subscribes here so the UI logs out at that moment, not on next launch.

const sessionEndedListeners = new Set()

export function onSessionEnded(listener) {
  sessionEndedListeners.add(listener)
  return () => sessionEndedListeners.delete(listener)
}

export async function endSession() {
  await clearAuth()
  sessionEndedListeners.forEach((listener) => listener())
}

// apiService renews the access token on its own; the auth context listens to re-read the
// account then (its email may have been confirmed since the last token).
const sessionRefreshedListeners = new Set()

export function onSessionRefreshed(listener) {
  sessionRefreshedListeners.add(listener)
  return () => sessionRefreshedListeners.delete(listener)
}

export function notifySessionRefreshed() {
  sessionRefreshedListeners.forEach((listener) => listener())
}

export async function isLoggedIn() {
  const token = await getAccessToken()
  return !!token
}
