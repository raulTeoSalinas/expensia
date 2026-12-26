// Stand-in for services/apiService.js: an API that creates what it is sent and records it, and
// has nothing to send down (its GETs fail as offline, so a sync uploads and stops before the pull).
export const ErrorType = { NETWORK: 'NETWORK', SERVER: 'SERVER', CLIENT: 'CLIENT', SESSION_EXPIRED: 'SESSION_EXPIRED' }

export const posted = []
let next = 1
const created = (key, body) => {
  const id = `srv-${next++}`
  posted.push({ key, id, body })
  return id
}

// A check can have the batch route refuse rows: (row) => its code, or null to create it
let refuse = () => null
export function refuseInBatch(fn) {
  refuse = fn
}

export function resetAPI() {
  posted.length = 0
  refuse = () => null
}

export async function callAPI(endpoint, options = {}) {
  const method = options.method ?? 'GET'
  if (method === 'GET') return { data: null, errorType: ErrorType.NETWORK }
  const body = options.body ? JSON.parse(options.body) : {}
  if (method === 'POST' && endpoint === '/api/accounts') return { data: { account: { id: created('account', body) } }, errorType: null, status: 201 }
  if (method === 'POST' && endpoint === '/api/categories/custom') return { data: { category: { id: created('customCategory', body) } }, errorType: null, status: 201 }
  if (method === 'POST' && endpoint === '/api/transactions/batch') {
    const results = body.transactions.map((t) => {
      const code = refuse(t)
      return code ? { clientId: t.clientId, status: 'rejected', code } : { clientId: t.clientId, status: 'created', transaction: { id: created('transaction', t) } }
    })
    return { data: { results }, errorType: null, status: 200 }
  }
  if (method === 'POST' && endpoint === '/api/transactions') return { data: { transaction: { id: created('transaction', body) } }, errorType: null, status: 201 }
  return { data: null, errorType: ErrorType.NETWORK }
}
