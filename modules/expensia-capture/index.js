import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

// iOS only (the module isn't linked on Android): every call is a no-op where it doesn't exist.
const native = Platform.OS === 'ios' ? requireOptionalNativeModule('ExpensiaCapture') : null

/** Whether this build can capture Apple Pay payments (iOS, with the Shortcuts action). */
export const isCaptureAvailable = () => {
  try {
    return !!native?.isAvailable()
  } catch {
    return false
  }
}

/** The payments the Shortcuts action saved and the app hasn't imported yet. */
export function readPending() {
  if (!native) return []
  try {
    const list = JSON.parse(native.getPending() || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export const removePending = (ids) => native?.removePending(ids)
export const setCaptureContext = ({ categories, accounts, lang }) =>
  native?.setContext(JSON.stringify(categories), JSON.stringify(accounts), lang)
export const clearCapture = () => native?.clear()
export const simulatePayment = ({ amount, merchant, card }) => native?.simulatePayment(String(amount), merchant ?? null, card ?? null)
export const endActivities = (ids, olderThanSeconds = 3600) => native?.endActivities(ids, olderThanSeconds)
