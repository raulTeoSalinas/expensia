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
      return { data: null, errorType: ErrorType.CLIENT, status: res.status, errorMessage: body?.error ?? null }
    }

    const data = await res.json()
    return { data, errorType: null, status: res.status }

  } catch {
    // fetch() throws on network errors (no connection, timeout)
    return { data: null, errorType: ErrorType.NETWORK }
  }
}

// Throws an Error whose `errorType` is CLIENT (wrong email/password),
// SERVER (5xx) or NETWORK, so screens can tell bad credentials from outages.
export async function login(email, password) {
  let res
  try {
    res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  } catch {
    const err = new Error('Network error')
    err.errorType = ErrorType.NETWORK
    throw err
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const err = new Error(body.error ?? 'Invalid credentials')
    err.errorType = res.status >= 500 ? ErrorType.SERVER : ErrorType.CLIENT
    throw err
  }

  return res.json()
}

export function loginErrorMessage(error) {
  if (error?.errorType === ErrorType.CLIENT) return 'Correo o contraseña incorrectos'
  return 'No se pudo conectar con el servidor. Intenta de nuevo en unos minutos.'
}
