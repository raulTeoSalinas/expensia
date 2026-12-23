import AsyncStorage from '@react-native-async-storage/async-storage'

// Transactions not to send to the server again by themselves, for the account signed in when
// the server refused them. StoreKit hands an unfinished transaction over on every launch, and
// verify is rate limited per account: one that can only get the same answer would spend it.
// Only ids are kept, nothing about the purchase. An explicit Restore or purchase sends them anyway.
//
//   held:   refused with 403 APP_ACCOUNT_TOKEN_MISMATCH (bought for another existing Expensia
//           account): { [transactionId]: userId }. Left unfinished so it reaches its account;
//           once another account signs in, it goes to the server again.
//   failed: refused for good (400 INVALID_TRANSACTION, UNKNOWN_PRODUCT...): { [transactionId]:
//           { userId, at } }. Tried by itself again only after a day, in case the server changed.
//
// v1 also held purchases with no appAccountToken (an offer code redeemed in the App Store),
// which the server refused then and accepts now: dropped, so they go to the server again.

const HELD_KEY = 'subscription.heldTransactions.v2'
const FAILED_KEY = 'subscription.failedTransactions.v1'
const OLD_KEYS = ['subscription.heldTransactions.v1']
const FAILED_FOR_MS = 24 * 60 * 60 * 1000

// One load per key, shared: two calls at once must not each make a map and lose the other's write
function storeOf(key) {
  let loading = null
  const load = () => {
    if (!loading) {
      loading = AsyncStorage.getItem(key)
        .then((raw) => {
          const parsed = raw ? JSON.parse(raw) : {}
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
        })
        .catch(() => ({}))
    }
    return loading
  }
  const save = async () => {
    const map = await load()
    await AsyncStorage.setItem(key, JSON.stringify(map)).catch((e) => console.log('Saving', key, 'failed:', e?.message))
  }
  return { load, save }
}

const held = storeOf(HELD_KEY)
const failed = storeOf(FAILED_KEY)
void AsyncStorage.multiRemove(OLD_KEYS).catch(() => {})

/** Whether the server already refused this transaction for this same account (another account's) */
export async function isHeldFor(transactionId, userId) {
  if (!transactionId || !userId) return false
  return (await held.load())[transactionId] === String(userId)
}

/** Remembers that the server refused this transaction for this account */
export async function hold(transactionId, userId) {
  if (!transactionId || !userId) return
  const map = await held.load()
  if (map[transactionId] === String(userId)) return
  map[transactionId] = String(userId)
  await held.save()
}

/** Whether the server refused this transaction for good, for this account, within the last day */
export async function hasFailedFor(transactionId, userId) {
  if (!transactionId || !userId) return false
  const entry = (await failed.load())[transactionId]
  return entry?.userId === String(userId) && Date.now() - Number(entry.at) < FAILED_FOR_MS
}

/** Remembers that the server refused this transaction for good, for this account */
export async function fail(transactionId, userId) {
  if (!transactionId || !userId) return
  const map = await failed.load()
  map[transactionId] = { userId: String(userId), at: Date.now() }
  await failed.save()
}

/** Forgets a transaction (delivered, or finished) */
export async function release(transactionId) {
  if (!transactionId) return
  for (const s of [held, failed]) {
    const map = await s.load()
    if (!(transactionId in map)) continue
    delete map[transactionId]
    await s.save()
  }
}
