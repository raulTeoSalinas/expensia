// Crash and error reports (Sentry). Off unless a DSN is set (EXPO_PUBLIC_SENTRY_DSN, or
// expo.extra.sentryDsn in the app config) and the app is a release build: in development, and
// in any build without a DSN, Sentry is never started and everything here does nothing.
//
// Expensia holds people's money, so a report says where something broke and never what was in
// it: no amounts, descriptions, account or category names, emails or chat text. Concretely:
//   - the explicit reports below carry tags only (an entity, a code, a status), never a payload
//     or a server message (it can repeat what was typed);
//   - beforeSend / beforeSendTransaction drop request bodies, headers, cookies and `extra`, cut
//     query strings off every URL, and mask amounts and emails in error messages;
//   - beforeBreadcrumb drops console breadcrumbs (logs print rows), keeps only method, status and
//     the URL without its query for requests, and strips the labels Sentry reads from a tapped
//     element (accessibility labels and visible text: a row's label has its amount);
//   - the user is { id } only (sendDefaultPii off), no session replay, no screenshots.
import * as Sentry from '@sentry/react-native'
import * as Application from 'expo-application'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN || Constants.expoConfig?.extra?.sentryDsn || ''

export const monitoringEnabled = !!dsn && !__DEV__

// ─── Scrubbing ────────────────────────────────────────────────────────────────

const stripQuery = (url) => (typeof url === 'string' ? url.replace(/[?#].*$/, '') : url)

// Amounts ($1,234.56, -$85.50, 1,234.56, 85.50), emails and query strings inside free text
export function maskText(text) {
  if (typeof text !== 'string') return text
  return text
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/[-+]?\$\s?\d[\d,]*(\.\d+)?/g, '[amount]')
    .replace(/\b\d{1,3}(,\d{3})+(\.\d+)?\b/g, '[amount]')
    .replace(/\b\d+\.\d{2}\b/g, '[amount]')
}

function scrubRequest(request) {
  if (!request) return request
  return { method: request.method, url: stripQuery(request.url) }
}

function scrubException(exception) {
  for (const value of exception?.values ?? []) value.value = maskText(value.value)
}

// What any event keeps of its user, device and request
function scrubCommon(event) {
  if (event.request) event.request = scrubRequest(event.request)
  event.user = event.user?.id ? { id: String(event.user.id) } : undefined
  delete event.extra
  delete event.server_name
  if (event.contexts?.device) delete event.contexts.device.name
  event.breadcrumbs = (event.breadcrumbs ?? []).map(scrubBreadcrumb).filter(Boolean)
  return event
}

export function scrubEvent(event) {
  scrubCommon(event)
  if (event.message) event.message = maskText(event.message)
  if (event.logentry) event.logentry = { message: maskText(event.logentry.message) }
  scrubException(event.exception)
  return event
}

export function scrubTransaction(event) {
  scrubCommon(event)
  event.transaction = stripQuery(event.transaction)
  for (const span of event.spans ?? []) {
    span.description = maskText(span.description)
    if (span.data) {
      for (const key of ['url', 'http.url', 'http.query', 'http.fragment', 'server.address']) {
        if (key in span.data) delete span.data[key]
      }
    }
  }
  return event
}

const TOUCH_CATEGORIES = new Set(['touch', 'ui.multiClick'])
const HTTP_CATEGORIES = new Set(['xhr', 'fetch', 'http'])

export function scrubBreadcrumb(crumb) {
  if (!crumb) return null
  const category = crumb.category ?? ''
  if (category === 'console') return null
  if (TOUCH_CATEGORIES.has(category)) {
    const path = Array.isArray(crumb.data?.path)
      ? crumb.data.path.map(({ name, element, file }) => ({ name, element, file }))
      : undefined
    const root = path?.[0]?.name
    return { ...crumb, message: root ? `Touch event within element: ${root}` : 'Touch event', data: path ? { path } : undefined }
  }
  if (HTTP_CATEGORIES.has(category)) {
    const data = crumb.data ?? {}
    return { ...crumb, message: undefined, data: { method: data.method, status_code: data.status_code, url: stripQuery(data.url) } }
  }
  if (category === 'navigation') {
    const data = crumb.data ?? {}
    return { ...crumb, message: maskText(crumb.message), data: { from: stripQuery(data.from), to: stripQuery(data.to) } }
  }
  // Anything else (app lifecycle, sentry events): its text masked, its data kept only as numbers
  // and booleans, or as strings once masked
  const data = {}
  for (const [key, value] of Object.entries(crumb.data ?? {})) {
    if (typeof value === 'number' || typeof value === 'boolean') data[key] = value
    else if (typeof value === 'string') data[key] = maskText(stripQuery(value))
  }
  return { ...crumb, message: maskText(crumb.message), data }
}

// ─── Start ────────────────────────────────────────────────────────────────────

let started = false

export function initMonitoring() {
  if (!monitoringEnabled || started) return
  started = true
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0'
  const build = Application.nativeBuildVersion ?? '0'
  const appId = Application.applicationId ?? 'com.raul-salinas.expensia'
  Sentry.init({
    dsn,
    // The same names sentry-cli gives the source maps it uploads from Xcode
    release: `${appId}@${version}+${build}`,
    dist: String(build),
    environment: Updates.channel || 'production',
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableCaptureFailedRequests: false,
    enableUserInteractionTracing: false,
    enableNetworkBreadcrumbs: false,
    maxBreadcrumbs: 50,
    // No session replay, even if a later default added it
    integrations: (defaults) => defaults.filter((integration) => !/replay/i.test(integration.name)),
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubTransaction,
    beforeBreadcrumb: scrubBreadcrumb,
  })
  // Which JS bundle was running: the embedded one, or an EAS Update
  Sentry.setTag('update_id', Updates.updateId ?? 'embedded')
  Sentry.setTag('embedded_launch', String(!!Updates.isEmbeddedLaunch))
}

/** The root component, wrapped for Sentry (touch breadcrumbs, the error boundary) when it runs */
export const wrapRoot = (Component) => (monitoringEnabled ? Sentry.wrap(Component) : Component)

/** The signed-in account's id, or null when no one is signed in */
export function setMonitoringUser(id) {
  if (!started) return
  Sentry.setUser(id ? { id: String(id) } : null)
}

// ─── Explicit reports: tags only ──────────────────────────────────────────────

// Each kind is its own issue in Sentry; the tags split it further (fingerprint)
const MESSAGES = {
  sync_failed: 'Sync: a row was refused and marked failed',
  ai_request_failed: 'AI request failed',
  sqlite_migration_failed: 'SQLite migration failed',
  iap_failed: 'In-app purchase failed',
}

const tagValue = (value) => (value == null || value === '' ? undefined : String(value).slice(0, 64))

function report(kind, tags, fingerprintKeys) {
  if (!started) return
  try {
    const clean = {}
    for (const [key, value] of Object.entries(tags)) {
      const v = tagValue(value)
      if (v !== undefined) clean[key] = v
    }
    Sentry.withScope((scope) => {
      scope.setTags({ kind, ...clean })
      scope.setFingerprint([kind, ...fingerprintKeys.map((key) => clean[key] ?? '-')])
      Sentry.captureException(new Error(MESSAGES[kind]))
    })
  } catch {
    // Reporting must never break what it reports on
  }
}

/** A sync request refused for good: the row is now 'failed' */
export function reportSyncFailed({ entity, operation, status, code, errorType }) {
  report('sync_failed', { entity, operation, status, code, errorType }, ['entity', 'code'])
}

/** /api/chat or /api/bank-parse not answered. Plan errors are expected and not reported, and
 *  neither is no connection or an expired session: the phone's state, not a bug. */
export function reportAiRequestFailed({ route, status, code, errorType }) {
  if (errorType === 'NETWORK' || errorType === 'SESSION_EXPIRED') return
  report('ai_request_failed', { route, status, code, errorType }, ['route', 'errorType', 'code'])
}

/** Opening or upgrading the local database failed */
export function reportMigrationFailed({ stage, table, error }) {
  const code = /code\s*:?\s*(\d+)/i.exec(String(error?.message ?? ''))?.[1]
  report('sqlite_migration_failed', { stage, table, sqliteCode: code }, ['stage', 'table'])
}

/** StoreKit or the server refused a purchase, a verify, a claim or a restore */
export function reportIapFailed({ stage, status, code }) {
  report('iap_failed', { stage, status, code }, ['stage', 'code'])
}
