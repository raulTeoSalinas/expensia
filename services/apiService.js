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

export async function callAPI(endpoint, options = {}) {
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

    if (res.status >= 500) return { data: null, errorType: ErrorType.SERVER }
    if (!res.ok) {
      // Keep the server's reason so a screen can tell apart 4xx causes it explains differently.
      const body = await res.json().catch(() => null)
      return { data: null, errorType: ErrorType.CLIENT, status: res.status, errorMessage: body?.error ?? null, errorCode: body?.code ?? null }
    }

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

function authError(errorType, status = null, message = null, code = null) {
  const err = new Error(message ?? errorType)
  err.errorType = errorType
  err.status = status
  // A stable error code, from API versions that send one next to the message
  err.code = code
  return err
}

async function authPost(path, body, { withSession = false } = {}) {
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw authError(ErrorType.NETWORK)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw authError(res.status >= 500 ? ErrorType.SERVER : ErrorType.CLIENT, res.status, data.error ?? null, data.code ?? null)
  }
  // The API answers 201 when the call made a new account (sign-up, a first Apple/Google sign-in)
  return { ...(await res.json()), created: res.status === 201 }
}

export const login = (email, password) => authPost('/api/auth/login', { email, password })
export const register = ({ name, email, password, locale }) => authPost('/api/auth/register', { name, email, password, locale })
// `nonce`: the raw value whose SHA-256 went to Apple (utils/nonce)
export const signInWithApple = ({ identityToken, authorizationCode, name, nonce, locale }) =>
  authPost('/api/auth/apple', { identityToken, authorizationCode, name, nonce, locale })
export const signInWithGoogle = ({ idToken, locale }) => authPost('/api/auth/google', { idToken, locale })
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
      return provider === 'google' ? t.errorGoogle : provider === 'apple' ? t.errorApple : t.errorGeneric
    case 'token_no_email':
      return t.errorProviderNoEmail
    case 'password_too_short':
      return t.errorPasswordShort(MIN_PASSWORD_LENGTH)
    // Apple or Google gave an email that already has an account with a password, and the
    // provider doesn't own that address (not gmail.com, icloud.com...): it isn't linked
    case 'account_exists_link_required':
      return t.errorLinkWithPassword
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
