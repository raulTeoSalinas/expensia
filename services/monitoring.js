// Crash and error reports (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is set and the app is a
// release build: in development, and in any build without a DSN, Sentry is never started and
// everything here does nothing. The DSN comes from the environment only (EAS environment
// variables), never from expo.extra, which ships in the public manifest.
//
// Expensia holds people's money, so a report says where something broke and never what was in
// it: no amounts, descriptions, account or category names, file names, emails or chat text.
// Concretely:
//   - the explicit reports below carry tags only (an entity, a code, a status), never a payload
//     or a server message (it can repeat what was typed);
//   - any other error (one nobody caught, a rejected promise) keeps its type and stack, and its
//     message only when it is one of the engine's own (KNOWN_ERRORS, which name code, not data),
//     with digits, paths, file URLs and quoted text taken out and cut short; any other message is
//     replaced (a server message or one an app error builds can hold anything);
//   - beforeSend / beforeSendTransaction drop request bodies, headers, cookies and `extra`, and cut
//     query strings off every URL;
//   - beforeBreadcrumb drops console breadcrumbs (logs print rows), keeps only method, status and
//     the URL without its query for requests, and strips the labels Sentry reads from a tapped
//     element (accessibility labels and visible text: a row's label has its amount);
//   - the user is { id } only (sendDefaultPii off), no session replay, no screenshots.
import * as Sentry from '@sentry/react-native'
import * as Application from 'expo-application'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN || ''

export const monitoringEnabled = !!dsn && !__DEV__

// Each kind is its own issue in Sentry; the tags split it further (fingerprint)
const MESSAGES = {
  sync_failed: 'Sync: rows were refused and marked failed',
  ai_request_failed: 'AI request failed',
  sqlite_migration_failed: 'SQLite migration failed',
  iap_failed: 'In-app purchase failed',
}
const FIXED_MESSAGES = new Set(Object.values(MESSAGES))

// ─── Scrubbing ────────────────────────────────────────────────────────────────

const stripQuery = (url) => (typeof url === 'string' ? url.replace(/[?#].*$/, '') : url)

const MAX_TEXT = 120

// Free text with what can name a person's data taken out: file URLs and paths on the phone (a
// statement's file name), query strings, emails, every digit (amounts, dates, card endings, ids)
// and quoted text, except a quoted code name ('amount', 'foo.bar'). Cut to MAX_TEXT.
export function maskText(text) {
  if (typeof text !== 'string') return text
  const masked = text
    .replace(/\b(?:file|content|ph|assets-library):\/\/[^'"\n]*/gi, '[file]')
    .replace(/(^|[\s(=:])\/(?:var|private|Users|data|storage|sdcard|tmp|Library|mnt)\/[^'"\n]*/g, '$1[path]')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\d/g, '#')
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, '"…"')
    .replace(/'([^'\n]*)'/g, (quoted, inside) => (/^[A-Za-z_$][\w$.]{0,40}$/.test(inside) ? quoted : "'…'"))
  return masked.length > MAX_TEXT ? `${masked.slice(0, MAX_TEXT)}…` : masked
}

// The engine's and React's own messages: they name code (a property, a function, a hook), never
// what was typed. Any other message is replaced, so a server's reason or a file name never leaves.
const KNOWN_ERRORS = [
  /^Cannot read propert(y|ies) /,
  /^Cannot set propert(y|ies) /,
  /^Cannot convert (undefined|null)/,
  /^[\w$.]+ is not a function\b/,
  /^(undefined|null) is not an object\b/,
  /^[\w$]+ is not defined$/,
  /^[\w$.]+ is not iterable\b/,
  /^Property '[\w$]+' doesn't exist$/,
  /^Maximum call stack size exceeded/,
  /^Network request failed$/,
  /^Invalid time value$/,
  /^JSON Parse error: /,
  /^Unexpected (token|end of input)/,
  /^Rendered (more|fewer) hooks than/,
  /^Too many re-renders/,
  /^Text strings must be rendered within a <Text> component/,
  /^Requiring unknown module/,
]

export const REMOVED_MESSAGE = 'Message removed (services/monitoring)'

/** An error's message as it may leave the phone */
export function cleanErrorMessage(text) {
  if (typeof text !== 'string' || text === '') return text
  if (FIXED_MESSAGES.has(text)) return text
  return KNOWN_ERRORS.some((pattern) => pattern.test(text)) ? maskText(text) : REMOVED_MESSAGE
}

const cleanType = (type) => (typeof type === 'string' && /^[A-Za-z_$][\w$.]{0,63}$/.test(type) ? type : 'Error')

function scrubRequest(request) {
  if (!request) return request
  return { method: request.method, url: stripQuery(request.url) }
}

function scrubException(exception) {
  for (const value of exception?.values ?? []) {
    value.type = cleanType(value.type)
    value.value = cleanErrorMessage(value.value)
    for (const frame of value.stacktrace?.frames ?? []) delete frame.vars
    if (value.mechanism?.data) delete value.mechanism.data
  }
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
  if (event.message) event.message = cleanErrorMessage(event.message)
  if (event.logentry) event.logentry = { message: cleanErrorMessage(event.logentry.message) }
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
  // Sentry's own record of an earlier error repeats its message: cleaned the same way
  const message = category.startsWith('sentry.') ? cleanErrorMessage(crumb.message) : maskText(crumb.message)
  // Anything else (app lifecycle): its data kept only as numbers and booleans, or as strings once
  // masked
  const data = {}
  for (const [key, value] of Object.entries(crumb.data ?? {})) {
    if (typeof value === 'number' || typeof value === 'boolean') data[key] = value
    else if (typeof value === 'string') data[key] = maskText(stripQuery(value))
  }
  return { ...crumb, message, data }
}

// ─── Start ────────────────────────────────────────────────────────────────────

let started = false

export function initMonitoring() {
  if (!monitoringEnabled || started) return
  started = true
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version
  const build = Application.nativeBuildVersion
  const appId = Application.applicationId
  // The same names sentry-cli gives the source maps it uploads from Xcode. Without all three, the
  // native SDK's own (the same, read from the binary)
  const named = !!(appId && version && build)
  Sentry.init({
    dsn,
    ...(named ? { release: `${appId}@${version}+${build}`, dist: String(build) } : {}),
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

/** Sync requests refused for good: their rows are now 'failed'. `rows`: how many, when one report
 *  stands for a whole run (the batch route); `codes`: the distinct codes among them. */
export function reportSyncFailed({ entity, operation, status, code, errorType, rows, codes }) {
  report('sync_failed', { entity, operation, status, code, errorType, rows, codes }, ['entity', 'code'])
}

// What a person did, not a bug: a file the server can't take (too big, locked, too many pages, a
// type it doesn't read) and too many requests in a row. The screen already says why.
const EXPECTED_AI_CODES = new Set([
  'attachment_unsupported',
  'attachment_too_large',
  'pdf_too_many_pages',
  'pdf_password',
  'statement_too_long',
  'pdf_too_big',
  'pdf_locked',
  'pdf_too_long',
])
const EXPECTED_AI_STATUSES = new Set([413, 429])

/** /api/chat or /api/bank-parse not answered. Plan errors are expected and not reported, and
 *  neither is no connection or an expired session (the phone's state, not a bug) nor a refusal the
 *  screen explains (EXPECTED_AI_CODES, 413, 429). */
export function reportAiRequestFailed({ route, status, code, errorType }) {
  if (errorType === 'NETWORK' || errorType === 'SESSION_EXPIRED') return
  if (EXPECTED_AI_STATUSES.has(Number(status)) || EXPECTED_AI_CODES.has(code)) return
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

/** One report per purchase attempt: StoreKit refuses one both ways, buy() throwing and the error
 *  event, in either order. `begin()` when a purchase starts; an error with no attempt begun is
 *  reported as it comes. */
export function purchaseFailureReporter() {
  let attempt = null
  return {
    begin() {
      attempt = { reported: false }
    },
    fail(stage, code) {
      if (attempt?.reported) return
      if (attempt) attempt.reported = true
      reportIapFailed({ stage, code })
    },
  }
}
