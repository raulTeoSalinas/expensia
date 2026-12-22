import * as SecureStore from 'expo-secure-store'

const KEYS = {
  ACCESS_TOKEN: 'expensia_access_token',
  REFRESH_TOKEN: 'expensia_refresh_token',
  BACKEND_USER: 'expensia_backend_user',
  // Whose synced data is on this device. Kept after a session expires, cleared on logout.
  DATA_OWNER: 'expensia_data_owner',
  // A new account made from the welcome screen: the onboarding still has to create the profile
  NEEDS_ONBOARDING: 'expensia_needs_onboarding',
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
