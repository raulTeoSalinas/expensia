import { callAPI } from './apiService'
import { planErrorOf } from './subscriptionService'
import { MCP_MOCK } from '../constants/features'

// Ajustes > Conexiones: the Claude and ChatGPT connections of the account (the MCP). They are made
// in Claude or ChatGPT, through the standard OAuth on expensia.org/authorize (Apple, Google or
// email and password); the app only lists them and revokes them.
// Contract (2026-12-24, with the backend's changes and Raúl's decision: no connect code):
// GET /api/mcp/connections and DELETE /api/mcp/connections/:id. Same Bearer token as the rest of
// /api; a saved account only, never Pro (seeing and cutting a connection is never behind the
// paywall). Errors are { error, code } and are told apart by `code`: 403 ACCOUNT_REQUIRED comes
// back as a PlanError.

export const MCP_CONNECTIONS_QUERY = 'mcpConnections'

const CLIENT_NAMES = { claude: 'Claude', chatgpt: 'ChatGPT' }
const NAME_MAX = 40

/**
 * A connection as the screens use it: { id, client, name, write, createdAt, lastUsedAt }.
 * `id`: an opaque UUID. `name`: Claude or ChatGPT, or what another client registered (the server
 * already cleans and cuts it; shown as plain text). `write`: may record, edit or delete too ("Ver y
 * editar"), not only read ("Ver"). `lastUsedAt` is precise to about 5 minutes.
 */
function shape(c) {
  const own = String(c.clientName ?? '').trim().slice(0, NAME_MAX)
  return {
    id: String(c.id),
    client: c.client,
    name: CLIENT_NAMES[c.client] ?? own,
    write: Array.isArray(c.scopes) && c.scopes.includes('write'),
    createdAt: c.createdAt,
    lastUsedAt: c.lastUsedAt ?? null,
  }
}

// A refused request: the PlanError of a 402/403, else an Error with the server's `code`
function fail(res) {
  const planError = planErrorOf(res)
  if (planError) throw planError
  const error = new Error(res.errorMessage ?? res.errorType)
  error.errorType = res.errorType
  error.status = res.status ?? null
  error.code = res.errorCode ?? null
  throw error
}

const server = {
  async list() {
    const res = await callAPI('/api/mcp/connections')
    // 404: an API without the MCP routes yet (the app can ship before the backend). No route, no
    // connection could have been made, so it is the empty list, not an error. The route itself
    // never answers 404 (a missing account is 403 ACCOUNT_REQUIRED).
    if (res.status === 404) return []
    if (res.errorType) fail(res)
    return res.data?.connections ?? []
  },
  async disconnect(id) {
    // 200 { message }. 404 not_found: already revoked, not this account's or not an id; gone
    // from the list all the same
    const res = await callAPI(`/api/mcp/connections/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (res.errorType && res.errorCode !== 'not_found' && res.status !== 404) fail(res)
  },
}

// ─── Simulated API ───────────────────────────────────────────────────────────
// The same answers as the contract, kept in memory (a reload starts over). Development only:
// it is chosen below, in one place, while the API doesn't have the routes.

const MINUTE = 60 * 1000
const wait = (ms = 450) => new Promise((resolve) => setTimeout(resolve, ms))
const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16)
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })

function seed() {
  if (process.env.EXPO_PUBLIC_MCP_MOCK !== 'connected') return []
  const now = Date.now()
  return [
    { id: uuid(), client: 'claude', clientName: 'Claude', scopes: ['read', 'write'], createdAt: new Date(now - 26 * 60 * MINUTE).toISOString(), lastUsedAt: new Date(now - 2 * 60 * MINUTE).toISOString() },
    { id: uuid(), client: 'chatgpt', clientName: 'ChatGPT', scopes: ['read'], createdAt: new Date(now - 9 * 24 * 60 * MINUTE).toISOString(), lastUsedAt: null },
    // Any other MCP client (Cursor, Claude Code, Gemini...): its own name, a blank one, a long one
    { id: uuid(), client: 'other', clientName: 'Cursor', scopes: ['read', 'write'], createdAt: new Date(now - 3 * 24 * 60 * MINUTE).toISOString(), lastUsedAt: new Date(now - 20 * MINUTE).toISOString() },
    { id: uuid(), client: 'other', scopes: ['read'], createdAt: new Date(now - 5 * 24 * 60 * MINUTE).toISOString(), lastUsedAt: null },
    { id: uuid(), client: 'other', clientName: 'Asistente de finanzas del equipo de casa', scopes: ['read'], createdAt: new Date(now - 7 * 24 * 60 * MINUTE).toISOString(), lastUsedAt: new Date(now - 26 * 60 * MINUTE).toISOString() },
  ]
}

let mockRows = null

const mock = {
  async list() {
    await wait()
    mockRows ??= seed()
    return mockRows.map((c) => ({ ...c }))
  },
  async disconnect(id) {
    await wait()
    mockRows = (mockRows ?? seed()).filter((c) => c.id !== id)
  },
}

// The one place that picks the simulated API or the server
const api = __DEV__ && MCP_MOCK ? mock : server

/** The account's active connections, the most recent first */
export async function listConnections() {
  return (await api.list()).map(shape)
}

/** Revokes a connection's tokens at once */
export async function disconnect(id) {
  await api.disconnect(id)
}
