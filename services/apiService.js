import * as authService from './authService'

// Change to your backend URL
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000'

// Error types
export const ErrorType = {
  NETWORK: 'NETWORK',   // no internet / timeout → retry
  SERVER: 'SERVER',     // 5xx → retry
  CLIENT: 'CLIENT',     // 4xx → don't retry
  SESSION_EXPIRED: 'SESSION_EXPIRED', // refresh failed
}

async function buildHeaders() {
  const token = await authService.getAccessToken()
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

async function attemptFetch(endpoint, options) {
  const headers = await buildHeaders()
  return fetch(`${BASE_URL}${endpoint}`, { ...options, headers })
}

// ─── Token refresh ───────────────────────────────────────────────────────────
// Returns null on success, otherwise the ErrorType to report.
// Only a definitive rejection (400/401/403) ends the session; 5xx and network
// failures are transient and keep the user logged in so the next call can retry.

async function refreshSession() {
  const refreshToken = await authService.getRefreshToken()
  if (!refreshToken) {
    await authService.endSession()
    return ErrorType.SESSION_EXPIRED
  }

  let refreshRes
  try {
    refreshRes = await fetch(`${BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
  } catch {
    return ErrorType.NETWORK
  }

  if (refreshRes.status >= 500) return ErrorType.SERVER
  if (!refreshRes.ok) {
    await authService.endSession()
    return ErrorType.SESSION_EXPIRED
  }

  const body = await refreshRes.json()
  // Newer backends rotate the refresh token (sliding session); older ones don't send one
  await authService.saveTokens(body.accessToken, body.refreshToken ?? refreshToken)
  authService.notifySessionRefreshed()
  return null
}

// Concurrent 401s (e.g. a sync pull plus a queued mutation) share one refresh request
let refreshInFlight = null

function refreshSessionOnce() {
  if (!refreshInFlight) {
    refreshInFlight = refreshSession().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

/** Renews the access token now (it carries whether the email is verified). Null on success. */
export const refreshTokens = () => refreshSessionOnce()

// ─── Credits ─────────────────────────────────────────────────────────────────
// The AI routes answer with X-Credits-Remaining: the credits left this period after the call.
// Listeners (useSubscription) keep the plan's numbers current without asking /me again.
const creditListeners = new Set()

export function onCreditsRemaining(listener) {
  creditListeners.add(listener)
  return () => creditListeners.delete(listener)
}

function reportCredits(res) {
  const header = res.headers?.get?.('X-Credits-Remaining')
  if (header == null || header === '') return
  const remaining = Number(header)
  if (Number.isFinite(remaining)) creditListeners.forEach((listener) => listener(remaining))
}

// Development only: a mock may answer some routes before they reach the network
// (services/subscriptionMock, while the subscriptions API is not deployed).
let devInterceptor = null

export function setDevInterceptor(interceptor) {
  if (__DEV__) devInterceptor = interceptor
}

export async function callAPI(endpoint, options = {}) {
  if (__DEV__ && devInterceptor) {
    const mocked = await devInterceptor(endpoint, options)
    if (mocked) return mocked
  }
  try {
    let res = await attemptFetch(endpoint, options)

    // Silent token refresh on 401
    if (res.status === 401) {
      const refreshError = await refreshSessionOnce()
      if (refreshError) return { data: null, errorType: refreshError }

      // Retry original request with new token
      res = await attemptFetch(endpoint, options)
      if (res.status === 401) {
        await authService.endSession()
        return { data: null, errorType: ErrorType.SESSION_EXPIRED }
      }
    }

    reportCredits(res)
    if (res.status >= 500) return { data: null, errorType: ErrorType.SERVER }
    if (!res.ok) {
      // Keep the server's reason so a screen can tell apart 4xx causes it explains differently.
      // `errorBody`: the rest of the answer (a 402 says when the credits renew, resetsAt).
      const body = await res.json().catch(() => null)
      // `retryAfter`: a 429's Retry-After, in seconds as the server sends it
      return { data: null, errorType: ErrorType.CLIENT, status: res.status, errorMessage: body?.error ?? null, errorCode: body?.code ?? null, errorBody: body, retryAfter: res.headers?.get?.('Retry-After') ?? null }
    }

    // 204 (a DELETE that went through) has no body to parse
    if (res.status === 204) return { data: null, errorType: null, status: res.status }
    const data = await res.json()
    return { data, errorType: null, status: res.status }

  } catch {
    // fetch() throws on network errors (no connection, timeout)
    return { data: null, errorType: ErrorType.NETWORK }
  }
}

// ─── Auth ────────────────────────────────────────────────────────────────────
// Each call resolves with the API's answer (usually a session: { user, accessToken, refreshToken })
// plus `created` (a new account), or throws an Error carrying `errorType` (CLIENT / SERVER / NETWORK / SESSION_EXPIRED), the HTTP
// `status` and the server's message, so screens can tell bad input from outages (authErrorMessage).

function authError(errorType, status = null, message = null, code = null, body = null) {
  const err = new Error(message ?? errorType)
  err.errorType = errorType
  err.status = status
  // A stable error code, from API versions that send one next to the message
  err.code = code
  // account_exists_link_required: how that account signs in (['password'], ['google'], …)
  err.methods = Array.isArray(body?.methods) ? body.methods : null
  return err
}

// Saving an invisible account (pay first, account later): register, Apple, Google and login go
// with its session, so the server turns it into this account (same id, `upgraded`) or moves its
// purchase into an existing one (`merged`, or `conflict: 'EXISTING_HAS_PRO'`). Renewed first: the
// access token may be old. Without an invisible session, nothing changes.
async function guestAuthorization() {
  const user = await authService.getBackendUser().catch(() => null)
  if (!authService.isGuestUser(user)) return {}
  await refreshSessionOnce()
  const token = await authService.getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function authPost(path, body, { withSession = false, upgrade = false } = {}) {
  // Verifying an email or asking for a new code needs the (unverified) session's token
  if (withSession) {
    const { data, errorType, status, errorMessage, errorCode } = await callAPI(path, { method: 'POST', body: JSON.stringify(body) })
    if (errorType) throw authError(errorType, status, errorMessage, errorCode)
    return { ...data, created: status === 201 }
  }
  let res
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(upgrade ? await guestAuthorization() : {}) },
      body: JSON.stringify(body),
    })
  } catch {
    throw authError(ErrorType.NETWORK)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw authError(res.status >= 500 ? ErrorType.SERVER : ErrorType.CLIENT, res.status, data.error ?? null, data.code ?? null, data)
  }
  // The API answers 201 when the call made a new account (sign-up, a first Apple/Google sign-in)
  return { ...(await res.json()), created: res.status === 201 }
}

/**
 * Adds an Apple or Google identity to an account the user just signed in to with its password
 * (after account_exists_link_required). `accessToken` is that sign-in's: the session is not
 * stored yet. Resolves { user }; 409 identity_in_use when it belongs to another account,
 * invalid_token when the provider's token expired (Apple's last about 10 minutes), and 403
 * reauth_required when that sign-in is over 10 minutes old.
 */
export async function linkIdentity({ provider, idToken, nonce, authorizationCode, locale }, accessToken) {
  let res
  try {
    res = await fetch(`${BASE_URL}/api/auth/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ provider, idToken, nonce, authorizationCode, locale }),
    })
  } catch {
    throw authError(ErrorType.NETWORK)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw authError(res.status >= 500 ? ErrorType.SERVER : ErrorType.CLIENT, res.status, data.error ?? null, data.code ?? null, data)
  }
  return data
}

/** The email inside an Apple or Google ID token (a JWT), to fill in the sign-in form; null if unreadable */
export function tokenEmail(idToken) {
  try {
    const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const email = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).email
    return typeof email === 'string' ? email : null
  } catch {
    return null
  }
}

export const PROVIDER_NAMES = { apple: 'Apple', google: 'Google' }

export const login = (email, password) => authPost('/api/auth/login', { email, password }, { upgrade: true })
export const register = ({ name, email, password, locale }) => authPost('/api/auth/register', { name, email, password, locale }, { upgrade: true })
// `nonce`: the raw value whose SHA-256 went to Apple (utils/nonce)
export const signInWithApple = ({ identityToken, authorizationCode, name, nonce, locale }) =>
  authPost('/api/auth/apple', { identityToken, authorizationCode, name, nonce, locale }, { upgrade: true })
export const signInWithGoogle = ({ idToken, locale }) => authPost('/api/auth/google', { idToken, locale }, { upgrade: true })
/**
 * Pay first, account later: hands a purchase made without an account (its JWS) to the server,
 * which answers with the session of the invisible account the purchase belongs to (made now, or
 * the one a reinstall or another iPhone left) plus its plan: { user, accessToken, refreshToken,
 * subscription }. Throws with `code`: 409 ACCOUNT_EXISTS (a full account's purchase: sign in),
 * 403 STALE_TRANSACTION, FAMILY_SHARED_NOT_SUPPORTED, 400 APP_ACCOUNT_TOKEN_REQUIRED.
 */
export const claimPurchase = ({ signedTransaction, name, locale }) =>
  authPost('/api/subscriptions/claim', { signedTransaction, ...(name ? { name: String(name).slice(0, 100) } : {}), ...(locale ? { locale } : {}) })
/** The same for a Google Play purchase (its purchase token); answers as claimPurchase does. */
export const claimGooglePurchase = ({ purchaseToken, productId, name, locale }) =>
  authPost('/api/subscriptions/google/claim', { purchaseToken, productId, ...(name ? { name: String(name).slice(0, 100) } : {}), ...(locale ? { locale } : {}) })
export const verifyEmail = (code) => authPost('/api/auth/verify-email', { code }, { withSession: true })
export const resendVerification = (locale) => authPost('/api/auth/resend-verification', { locale }, { withSession: true })
export const forgotPassword = (email, locale) => authPost('/api/auth/forgot-password', { email, locale })
export const resetPassword = ({ email, code, newPassword }) => authPost('/api/auth/reset-password', { email, code, newPassword })

/** Deletes the account and all its data on the server, which also revokes its Apple tokens. */
export const deleteAccount = (id) => callAPI(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' })

/** The signed-in account as the API has it now: { data: { user } } or an errorType. */
export const fetchUser = (id) => callAPI(`/api/users/${encodeURIComponent(id)}`)

// The API's rules, shared by the forms and their texts
export const MIN_PASSWORD_LENGTH = 6
export const CODE_LENGTH = 6

/**
 * What to tell the user about a failed auth call, from strings.authScreen. `provider` ('apple' |
 * 'google') names the account a rejected Apple/Google token came from.
 */
export function authErrorMessage(error, t, { provider } = {}) {
  // Apple/Google sign-in turned off on the server ("not configured") or its keys out of reach:
  // not the user's connection, so don't send them to check it. (Elsewhere a 503 is an outage.)
  if (provider && error?.status === 503) return t.errorUnavailable
  if (!error?.errorType || error.errorType === ErrorType.NETWORK || error.errorType === ErrorType.SERVER) return t.errorNetwork
  if (error.errorType === ErrorType.SESSION_EXPIRED) return t.errorSessionExpired
  if (error.status === 429) return t.errorTooMany
  // The API's `code` for each error (expensia-api); the English text below is for older servers
  switch (error.code) {
    case 'invalid_credentials':
      return t.errorCredentials
    case 'email_in_use':
      return t.errorEmailInUse
    case 'invalid_code':
      return t.errorCode
    case 'registration_disabled':
      return t.errorRegisterClosed
    case 'invalid_token':
    case 'invalid_nonce':
      return provider === 'google' ? t.errorGoogle : provider === 'apple' ? t.errorApple : t.errorGeneric
    // A password change or a deleted account ended this session
    case 'session_revoked':
    case 'unauthorized':
      return t.errorSessionExpired
    // Linking needs a sign-in from the last 10 minutes
    case 'reauth_required':
      return t.errorReauth
    // 503: retryable
    case 'busy':
      return t.errorBusy
    case 'token_no_email':
      return t.errorProviderNoEmail
    case 'password_too_short':
      return t.errorPasswordShort(MIN_PASSWORD_LENGTH)
    // Apple or Google gave an email that already has an account with a password, and the
    // provider doesn't own that address (not gmail.com, icloud.com...): it isn't linked
    case 'account_exists_link_required': {
      // The sign-in screen links the identity when the account has a password (linkIdentity);
      // otherwise it names the button that account uses
      const others = (error.methods ?? []).map((m) => PROVIDER_NAMES[m]).filter(Boolean)
      return error.methods && !error.methods.includes('password') && others.length > 0
        ? t.errorUseProvider(others)
        : t.errorLinkWithPassword
    }
    case 'identity_in_use':
      return t.errorIdentityInUse(PROVIDER_NAMES[provider] ?? 'Apple')
    case 'provider_not_configured':
    case 'provider_unavailable':
      return t.errorUnavailable
    case 'rate_limited':
      return t.errorTooMany
  }
  switch (error.message) {
    case 'Invalid credentials':
      return t.errorCredentials
    case 'Email already in use':
      return t.errorEmailInUse
    case 'Invalid or expired code':
      return t.errorCode
    case 'Registration is disabled':
      return t.errorRegisterClosed
    case 'Invalid token':
      return provider === 'google' ? t.errorGoogle : provider === 'apple' ? t.errorApple : t.errorGeneric
    case 'Token has no email':
      return t.errorProviderNoEmail
    default:
      return error.message?.startsWith('Password must be') ? t.errorPasswordShort(MIN_PASSWORD_LENGTH) : t.errorGeneric
  }
}
