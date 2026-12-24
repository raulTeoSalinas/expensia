import AsyncStorage from '@react-native-async-storage/async-storage'
import { inviteClosed, inviteShown, withOpen, withSaves } from './proNudgeRules'

// What the Pro modals keep on this device (hooks/useProNudges decides, utils/proNudgeRules times):
const CAP_KEY = 'proNudges.lastShownAt.v1' // ms: when any of them last came up by itself
const ACTIVITY_KEY = 'proNudges.activity.v1' // { opens: [YYYY-MM-DD], saves: [ms] }
const FIRST_KEY = 'proNudges.firstSummary.v1' // ms: Summary seen for the first time (end of the onboarding)
const INVITE_KEY = 'proNudges.invite.v1' // { first, last, count, quickCloses, pausedUntil, shownAt }
export const LAPSE_KEY = 'proReminder.state.v2' // { lapse, first, last, count } (kept from useProReminder)
// Development only: shifts the clock these rules see, to check the timing without waiting days.
// Set it with AsyncStorage (ms); release builds ignore it.
const CLOCK_KEY = 'debug.nudgeClockOffset.v1'

let clockOffset = 0
let clockRead = false

/** The time the nudges go by: the real clock, shifted in development by debug.nudgeClockOffset.v1 */
export async function nudgeNow() {
  if (__DEV__ && !clockRead) {
    clockRead = true
    clockOffset = Number(await AsyncStorage.getItem(CLOCK_KEY).catch(() => 0)) || 0
  }
  return Date.now() + (__DEV__ ? clockOffset : 0)
}

async function readJSON(key) {
  try {
    return JSON.parse((await AsyncStorage.getItem(key)) ?? 'null')
  } catch {
    return null
  }
}

const write = (key, value) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {})

export const readCap = async () => Number(await AsyncStorage.getItem(CAP_KEY).catch(() => null)) || null
export const markShown = async (now) => write(CAP_KEY, now)
export const readActivity = () => readJSON(ACTIVITY_KEY)
export const readInvite = () => readJSON(INVITE_KEY)
export const readLapse = () => readJSON(LAPSE_KEY)
export const writeLapse = (state) => write(LAPSE_KEY, state)

/** The app opened now (launch or back from the background): counts toward "active" */
export async function noteOpen() {
  const now = await nudgeNow()
  const next = withOpen(await readActivity(), now)
  await write(ACTIVITY_KEY, next)
  return next
}

/** Transactions were saved (by hand, ExpensIA or a statement): counts toward "active" */
export async function noteSaves(count) {
  if (!count) return
  const now = await nudgeNow()
  await write(ACTIVITY_KEY, withSaves(await readActivity(), count, now))
}

/** When Summary was first seen (the onboarding ended): stored the first time, then read */
export async function firstSummaryAt(now) {
  const stored = Number(await AsyncStorage.getItem(FIRST_KEY).catch(() => null))
  if (stored) return stored
  await AsyncStorage.setItem(FIRST_KEY, String(now)).catch(() => {})
  return now
}

/** The invitation comes up now */
export async function noteInviteShown(now) {
  await write(INVITE_KEY, { ...inviteShown(await readInvite(), now), shownAt: now })
}

/** The invitation closed: to the paywall, or not (how fast decides the 60-day pause) */
export async function noteInviteClosed(toPaywall) {
  const now = await nudgeNow()
  const state = await readInvite()
  const dwell = Number.isFinite(state?.shownAt) ? now - state.shownAt : Infinity
  await write(INVITE_KEY, inviteClosed(state, dwell, toPaywall, now))
}
