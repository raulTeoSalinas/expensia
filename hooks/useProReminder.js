import { useEffect, useRef } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router, useIsFocused } from 'expo-router'
import { useSubscription } from '@context/subscriptionContext'
import { onForeground } from '@utils/foreground'

const DAY = 24 * 60 * 60 * 1000
// When the paywall came up by itself for this lapse, on this device:
// { lapse: the date Pro ended (or 'unknown'), first, last: ms, count }
const KEY = 'proReminder.state.v2'
// The wait after each showing grows (3, 7, 14, then every 30 days): a reminder, not a wall (App
// Review 5.6 on manipulative prompts)
const WAITS = [3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY]
// It stops this long after Pro ended (or, without that date, after it first came up)
const STOP_AFTER = 60 * DAY

// Set when the app opens (launch, back from the background) and spent the first moment the plan
// is known: signing in, buying or anything else during a visit never brings the paywall up
let armed = true

const readState = async () => {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null')
  } catch {
    return null
  }
}

/**
 * Whether to show it now, and the state to keep if so. A new lapse (Pro came back and ended
 * again) starts over. Pure, for the timing rules: 3, 7, 14, then 30 days since the last showing,
 * and never once 60 days have passed since Pro ended.
 */
export function nextReminder(stored, lapse, now = Date.now()) {
  const state = stored && stored.lapse === lapse ? stored : null
  const ended = lapse !== 'unknown' ? new Date(lapse).getTime() : state?.first ?? now
  if (now - ended >= STOP_AFTER) return null
  if (state) {
    const wait = WAITS[Math.min(state.count, WAITS.length) - 1] ?? WAITS[0]
    if (now - state.last < wait) return null
  }
  return { lapse, first: state?.first ?? now, last: now, count: (state?.count ?? 0) + 1 }
}

/**
 * For an account that had Pro and lost it (the backup is paused, or Apple keeps retrying the
 * payment): the paywall, with its X, as the app opens on Summary, less often each time (3, 7, 14,
 * then 30 days) and no more 60 days after Pro ended. Never for an account that never had Pro, and
 * never over another screen.
 */
export default function useProReminder() {
  const { subscription, backup, lapsed, canBuy, canManage, planReady } = useSubscription()
  const focused = useIsFocused()
  // 'paused' also covers an account that synced before plans were charged and never had Pro:
  // its banner says so, but the paywall doesn't come up by itself for it
  const due = (backup === 'paused' && lapsed && canBuy) || (backup === 'billing' && canManage)
  const state = useRef({})
  // The date Pro ended, as /me keeps it once the plan lapsed (its last expiry)
  const lapse = subscription?.expiresAt ?? 'unknown'
  state.current = { focused, due, planReady, lapse }

  const evaluate = async () => {
    if (!armed || !state.current.planReady) return
    armed = false
    if (!state.current.focused || !state.current.due) return
    const next = nextReminder(await readState(), state.current.lapse)
    if (!next) return
    await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {})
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
