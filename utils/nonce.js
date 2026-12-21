/**
 * A one-time value that ties an Apple identity token to this sign-in, so a token taken from
 * another sign-in can't be replayed to the API. Apple gets its SHA-256 (the token carries
 * that hash) and the API gets the raw value, hashes it and compares.
 *
 * expo-crypto is native: loaded here, on use, so builds made before it was added keep starting.
 */
export async function makeNonce() {
  const Crypto = require('expo-crypto')
  const raw = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('')
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw)
  return { raw, hashed }
}
