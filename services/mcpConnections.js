import { callAPI } from './apiService'
import { planErrorOf } from './subscriptionService'
import { MCP_MOCK } from '../constants/features'

// Ajustes > Conexiones: the Claude and ChatGPT connections of the account (the MCP), and the code
// that authorizes one on expensia.org/authorize without a password. The connections themselves
// are made on the web; the app lists them, revokes them and asks for the code.
// Contract (2026-12-24): GET /api/mcp/connections, DELETE /api/mcp/connections/:id,
// POST /api/mcp/connect-code. Same Bearer token as the rest of /api; 403 ACCOUNT_REQUIRED for an
// invisible account and 402 SUBSCRIPTION_REQUIRED without Pro come back as a PlanError.

export const MCP_CONNECTIONS_QUERY = 'mcpConnections'

const CLIENT_NAMES = { claude: 'Claude', chatgpt: 'ChatGPT' }
const NAME_MAX = 40

/**
 * A connection as the screens use it: { id, client, name, write, createdAt, lastUsedAt }.
 * `name`: Claude or ChatGPT, or what another client registered (cut to 40 characters).
 * `write`: may record transactions too ("Ver y registrar"), not only read them ("Ver").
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

// A refused request: the PlanError of a 402/403, else an Error with the server's reason
// (`retryAfter` in seconds for a 429)
function fail(res) {
  const planError = planErrorOf(res)
  if (planError) throw planError
  const error = new Error(res.errorMessage ?? res.errorType)
  error.errorType = res.errorType
  error.status = res.status ?? null
  error.code = res.errorCode ?? null
  error.retryAfter = Number(res.errorBody?.retryAfter ?? res.retryAfter) || null
  throw error
}

const server = {
  async list() {
    const res = await callAPI('/api/mcp/connections')
    if (res.errorType) fail(res)
    return res.data?.connections ?? []
  },
  async disconnect(id) {
    const res = await callAPI(`/api/mcp/connections/${encodeURIComponent(id)}`, { method: 'DELETE' })
    // 404: not there any more (or not this account's): gone from the list all the same
    if (res.errorType && res.status !== 404) fail(res)
  },
  async connectCode() {
    const res = await callAPI('/api/mcp/connect-code', { method: 'POST' })
    if (res.errorType) fail(res)
    return res.data
  },
}

// ─── Simulated API ───────────────────────────────────────────────────────────
// The same answers as the contract, kept in memory (a reload starts over). Development only:
// it is chosen below, in one place, while the API doesn't have the routes.

const MINUTE = 60 * 1000
const CODE_SECONDS = Number(process.env.EXPO_PUBLIC_MCP_MOCK_CODE_SECONDS) || 10 * 60
const wait = (ms = 450) => new Promise((resolve) => setTimeout(resolve, ms))

function seed() {
  if (process.env.EXPO_PUBLIC_MCP_MOCK !== 'connected') return []
  const now = Date.now()
  return [
    { id: 'c_mock_claude', client: 'claude', clientName: 'Claude', scopes: ['read', 'write'], createdAt: new Date(now - 26 * 60 * MINUTE).toISOString(), lastUsedAt: new Date(now - 2 * 60 * MINUTE).toISOString() },
    { id: 'c_mock_chatgpt', client: 'chatgpt', clientName: 'ChatGPT', scopes: ['read'], createdAt: new Date(now - 9 * 24 * 60 * MINUTE).toISOString(), lastUsedAt: null },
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
  async connectCode() {
    await wait()
    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')
    return { code, expiresAt: new Date(Date.now() + CODE_SECONDS * 1000).toISOString() }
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

/** A 6-digit code for expensia.org/authorize: { code, expiresAt }. A new one voids the last one. */
export async function requestConnectCode() {
  const { code, expiresAt } = await api.connectCode()
  return { code: String(code), expiresAt }
}
