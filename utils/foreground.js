import { AppState } from 'react-native'

/**
 * Calls `listener` when the app comes back from the background (the person left it and opened
 * it again), not when it was only inactive: Control Center, Face ID, a system or StoreKit sheet
 * leave the app inactive and bring it straight back to active. Returns the unsubscribe.
 */
export function onForeground(listener) {
  let wentBackground = AppState.currentState === 'background'
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'background') wentBackground = true
    else if (next === 'active' && wentBackground) {
      wentBackground = false
      listener()
    }
  })
  return () => sub.remove()
}
