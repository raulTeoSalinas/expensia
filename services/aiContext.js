import * as authService from './authService'
import { querySQL } from './db'

// Pay first, account later: an invisible account has nothing in the cloud, so the AI routes can't
// read its accounts and categories there. Its parse calls (voice, photo, bank) send them from this
// iPhone instead, as `context`, with the local ids: the answer's accountId / customCategoryId are
// those ids then (matched by matchesId). Signed in, nothing is sent and nothing changes.
const MAX_ACCOUNTS = 50
const MAX_CATEGORIES = 100
const MAX_NAME = 100

/** `{ context }` to spread into a parse body for an invisible account, else {} */
export async function aiContextBody() {
  const user = await authService.getBackendUser().catch(() => null)
  if (!authService.isGuestUser(user)) return {}
  try {
    const [accounts, categories] = await Promise.all([
      querySQL('SELECT id, name, isCC FROM accounts ORDER BY isCC ASC, rowid ASC'),
      querySQL("SELECT id, name, type FROM custom_categories WHERE type IN ('e', 'i') ORDER BY rowid ASC"),
    ])
    return {
      context: {
        accounts: accounts.slice(0, MAX_ACCOUNTS).map((a) => ({ id: String(a.id), name: String(a.name).slice(0, MAX_NAME), isCC: !!a.isCC })),
        customCategories: categories
          .slice(0, MAX_CATEGORIES)
          .map((c) => ({ id: String(c.id), name: String(c.name).slice(0, MAX_NAME), type: c.type })),
      },
    }
  } catch {
    return {}
  }
}

/**
 * Whether a local row is the one an AI answer points to: by its server id (signed in), or by its
 * local id (an invisible account, which sent the local ids as `context`)
 */
export const matchesId = (row, id) => id != null && id !== '' && (row?.backendId === id || (!row?.backendId && String(row?.id) === String(id)))
