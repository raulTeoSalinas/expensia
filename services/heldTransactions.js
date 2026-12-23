import AsyncStorage from '@react-native-async-storage/async-storage'

// Transactions the server refused with 403 APP_ACCOUNT_TOKEN_MISMATCH (bought for another
// existing Expensia account), and the account that was signed in then: { [transactionId]: userId }.
// They stay unfinished in StoreKit so they reach their account, and StoreKit hands them over on
// every launch: while the same account is signed in, sending one again would only get the same
// 403. Once another account signs in, it goes to the server again.
// Only ids are kept, nothing about the purchase.
//
// v1 also held purchases with no appAccountToken (an offer code redeemed in the App Store),
// which the server refused then and accepts now: dropped, so they go to the server again.

const KEY = 'subscription.heldTransactions.v2'
const OLD_KEYS = ['subscription.heldTransactions.v1']

let cache = null

async function load() {
  if (cache) return cache
  void AsyncStorage.multiRemove(OLD_KEYS).catch(() => {})
  try {
    const raw = await AsyncStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    cache = {}
  }
  return cache
}

async function save() {
  await AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch((e) => console.log('Saving held transactions failed:', e?.message))
}

/** Whether the server already refused this transaction for this same account */
export async function isHeldFor(transactionId, userId) {
  if (!transactionId || !userId) return false
  return (await load())[transactionId] === String(userId)
}

/** Remembers that the server refused this transaction for this account */
export async function hold(transactionId, userId) {
  if (!transactionId || !userId) return
  const held = await load()
  if (held[transactionId] === String(userId)) return
  held[transactionId] = String(userId)
  await save()
}

/** Forgets a transaction (delivered, or finished for another account) */
export async function release(transactionId) {
  if (!transactionId) return
  const held = await load()
  if (!(transactionId in held)) return
  delete held[transactionId]
  await save()
}
