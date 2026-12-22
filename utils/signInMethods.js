// How an account signs in, from the user the API returns. Newer APIs send `signInMethods`
// ('password' first when it has one, then each provider once, alphabetically) and `identities`
// ({ provider, email } per linked Apple or Google account); older ones only `hasPassword`.

const PRIVATE_RELAY = /@privaterelay\.appleid\.com$/i

/** An Apple "Hide My Email" address, which Apple forwards to the real inbox. */
export const isPrivateRelay = (email) => typeof email === 'string' && PRIVATE_RELAY.test(email.trim())

/**
 * The account's ways in: 'password', 'apple', 'google'. Without `signInMethods` (an API from
 * before it) it is guessed: a password when `hasPassword`, Apple when the email is Apple's
 * private relay. May be empty when nothing tells.
 */
export function signInMethodsOf(user) {
  if (!user) return []
  if (Array.isArray(user.signInMethods)) {
    return user.signInMethods.filter((m) => m === 'password' || m === 'apple' || m === 'google')
  }
  const methods = []
  if (user.hasPassword) methods.push('password')
  if (isPrivateRelay(user.email)) methods.push('apple')
  return methods
}

/**
 * What the Settings card leads with: 'password' (its email, as before), or the provider it
 * signs in with when it has no password. Null when unknown.
 */
export function primarySignIn(user) {
  const methods = signInMethodsOf(user)
  if (methods.includes('password')) return 'password'
  return methods.find((m) => m === 'apple' || m === 'google') ?? null
}

/** The email that provider gave when it was linked, else the account's. */
export function providerEmail(user, provider) {
  const identity = Array.isArray(user?.identities) ? user.identities.find((i) => i?.provider === provider && i.email) : null
  return identity?.email ?? user?.email ?? null
}
