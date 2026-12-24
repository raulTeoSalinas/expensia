import AsyncStorage from '@react-native-async-storage/async-storage'

// Pay first, account later: when the invisible account got its Pro, and how many of the
// "Guarda tu cuenta" reminders it has had. { id, claimedAt, shown }
const KEY = 'saveAccount.v1'
const DAY_MS = 24 * 60 * 60 * 1000
// Days after buying when "Guarda tu cuenta" opens by itself on Summary, then never again
export const SAVE_REMINDER_DAYS = [1, 3, 7, 14]

async function read() {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null')
    return parsed && typeof parsed.id === 'string' && Number.isFinite(parsed.claimedAt) ? parsed : null
  } catch {
    return null
  }
}

/** A claim gave this invisible account its Pro: the reminders count from now (once per account) */
export async function markClaimed(id) {
  const stored = await read()
  if (stored?.id === String(id)) return
  await AsyncStorage.setItem(KEY, JSON.stringify({ id: String(id), claimedAt: Date.now(), shown: 0 }))
}

/**
 * How many reminders are due by `now` for what was stored: the next count when one is due, else
 * null. Days missed while the app was closed bring one reminder, not one per day missed.
 */
export function dueReminder(stored, id, now = Date.now()) {
  if (!stored || stored.id !== String(id)) return null
  const shown = Number(stored.shown) || 0
  if (shown >= SAVE_REMINDER_DAYS.length) return null
  const passed = SAVE_REMINDER_DAYS.filter((d) => now - stored.claimedAt >= d * DAY_MS).length
  return passed > shown ? passed : null
}

/** Whether a reminder is due now, without spending it */
export async function hasDueReminder(id, now = Date.now()) {
  return dueReminder(await read(), id, now) !== null
}

/** Spends the reminder due now, if any. Resolves true when "Guarda tu cuenta" should open. */
export async function takeDueReminder(id, now = Date.now()) {
  const stored = await read()
  const next = dueReminder(stored, id, now)
  if (next === null) return false
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...stored, shown: next }))
  return true
}

// The Home card ("Tus gastos solo están en este iPhone"): its X hides it for a week
const HIDE_KEY = 'guestNotice.hiddenUntil.v1'
const HIDE_MS = 7 * DAY_MS

export async function guestNoticeHidden() {
  const until = Number(await AsyncStorage.getItem(HIDE_KEY).catch(() => null)) || 0
  return Date.now() < until
}

export async function hideGuestNotice() {
  await AsyncStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_MS)).catch(() => {})
}

/** The invisible account is gone (deleted): no more reminders or Home card for it */
export async function forgetSaveAccount() {
  await AsyncStorage.multiRemove([KEY, HIDE_KEY])
}
