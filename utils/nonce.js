import { requireOptionalNativeModule } from 'expo'

/**
 * A one-time value that ties an Apple identity token to this sign-in, so a token taken from
 * another sign-in can't be replayed to the API. Apple gets its SHA-256 (the token carries
 * that hash) and the API gets the raw value, hashes it and compares.
 *
 * expo-crypto is native, and an update can bring this code to a binary built before it was
 * added. There its native module is missing, and requiring expo-crypto from an event handler
 * doesn't throw here: Metro hands the failure to React Native's fatal error handler, which
 * closes a release build. So the module is looked up first, and without it this returns null:
 * the sign-in goes on without a nonce (Apple only puts one in the token when asked, and the API
 * accepts a token without one while it doesn't require them).
 */
export async function makeNonce() {
  if (!requireOptionalNativeModule('ExpoCrypto')) return null
  let Crypto
  try {
    Crypto = require('expo-crypto')
    if (!Crypto?.getRandomBytes || !Crypto?.digestStringAsync) return null
  } catch {
    return null
  }
  try {
    const raw = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('')
    const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw)
    return { raw, hashed }
  } catch {
    return null
  }
}
