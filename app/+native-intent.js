import { holdUrl, wouldLock } from '../services/appLock'

// A link that opens the app (a Live Activity's payment, expensia://settings/export...) while the app
// lock will ask first waits for the unlock: the router goes nowhere now (on a cold start it opens
// the app's start), and services/appLock opens the link again once unlocked. Otherwise a screen
// would be presented above the lock.
export function redirectSystemPath({ path, initial }) {
  try {
    if (!path || String(path).includes('expo-development-client') || !wouldLock()) return path
    const url = String(path).includes('://') ? String(path) : `expensia://${String(path).replace(/^\//, '')}`
    holdUrl(url)
    return initial ? '/' : null
  } catch {
    return path
  }
}
