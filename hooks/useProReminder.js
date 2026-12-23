import { useEffect, useRef } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router, useIsFocused } from 'expo-router'
import { useSubscription } from '@context/subscriptionContext'
import { onForeground } from '@utils/foreground'

// When the paywall last came up by itself, on this device
const KEY = 'proReminder.lastShownAt.v1'
// At most once every this long: a reminder, not a wall (App Review 5.6 on manipulative prompts)
const EVERY_MS = 3 * 24 * 60 * 60 * 1000

// Set when the app opens (launch, back from the background) and spent the first moment the plan
// is known: signing in, buying or anything else during a visit never brings the paywall up
let armed = true

/**
 * For an account that had Pro and lost it (the backup is paused, or Apple keeps retrying the
 * payment): the paywall, with its X, as the app opens on Summary, at most once every 3 days.
 * Never for an account that never had Pro, and never over another screen.
 */
export default function useProReminder() {
  const { backup, lapsed, canBuy, canManage, planReady } = useSubscription()
  const focused = useIsFocused()
  // 'paused' also covers an account that synced before plans were charged and never had Pro:
  // its banner says so, but the paywall doesn't come up by itself for it
  const due = (backup === 'paused' && lapsed && canBuy) || (backup === 'billing' && canManage)
  const state = useRef({})
  state.current = { focused, due, planReady }

  const evaluate = async () => {
    if (!armed || !state.current.planReady) return
    armed = false
    if (!state.current.focused || !state.current.due) return
    const last = Number(await AsyncStorage.getItem(KEY).catch(() => null)) || 0
    if (Date.now() - last < EVERY_MS) return
    await AsyncStorage.setItem(KEY, String(Date.now())).catch(() => {})
    router.push({ pathname: '/paywall', params: { source: 'sync' } })
  }

  // At launch: once /me and /config have answered
  useEffect(() => {
    void evaluate()
  }, [planReady])

  // Back from the background counts as opening the app (not Control Center, Face ID or a system
  // sheet, which only leave it inactive). It goes by the plan as last read; /me is read again
  // meanwhile (authContext), and a change shows on the next opening.
  useEffect(
    () =>
      onForeground(() => {
        armed = true
        void evaluate()
      }),
    []
  )
}
