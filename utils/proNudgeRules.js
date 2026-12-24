// When the Pro modals may come up by themselves. Pure functions (no storage, no React), so the
// timing can be checked with any clock. utils/proNudges keeps the state; hooks/useProNudges decides.

export const DAY = 24 * 60 * 60 * 1000

// One Pro modal a week in total, whichever it is (billing, lapsed, "Guarda tu cuenta", invitation)
export const WEEKLY_CAP = 7 * DAY

/** Whether the shared weekly cap lets any Pro modal come up now */
export function capOpen(lastShownAt, now) {
  return !Number.isFinite(lastShownAt) || now - lastShownAt >= WEEKLY_CAP
}

// ─── Lost Pro (billing retry, or lapsed): the paywall, less often each time ─────────────────────

// The wait after each showing grows (3, 7, 14, then every 30 days): a reminder, not a wall (App
// Review 5.6 on manipulative prompts). The weekly cap stretches the first ones to 7.
const LAPSE_WAITS = [3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY]
// It stops this long after Pro ended (or, without that date, after it first came up)
const LAPSE_STOP_AFTER = 60 * DAY

/**
 * Whether to show the lost-Pro paywall now, and the state to keep if so. A new lapse (Pro came
 * back and ended again) starts over. `lapse`: the date Pro ended, or 'unknown'.
 */
export function nextReminder(stored, lapse, now = Date.now()) {
  const state = stored && stored.lapse === lapse ? stored : null
  const ended = lapse !== 'unknown' ? new Date(lapse).getTime() : state?.first ?? now
  if (now - ended >= LAPSE_STOP_AFTER) return null
  if (state) {
    const wait = LAPSE_WAITS[Math.min(state.count, LAPSE_WAITS.length) - 1] ?? LAPSE_WAITS[0]
    if (now - state.last < wait) return null
  }
  return { lapse, first: state?.first ?? now, last: now, count: (state?.count ?? 0) + 1 }
}

// ─── The weekly invitation, for active people without Pro ───────────────────────────────────────

// Active: opened the app on 3 different days of the last 7, or saved 5 transactions in them
const ACTIVE_WINDOW = 7 * DAY
const ACTIVE_DAYS = 3
const ACTIVE_SAVES = 5
// Never in the first day after the onboarding
export const GRACE = DAY
// Closed 3 times in a row in under 2 s: 60 days without it
const QUICK_CLOSE_MS = 2000
const QUICK_CLOSES = 3
const PAUSE = 60 * DAY
// What the activity log keeps (a little more than the window)
const KEEP = 14 * DAY

/** The local day of a moment, as YYYY-MM-DD */
export function dayOf(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The activity log after opening the app now. { opens: [YYYY-MM-DD], saves: [ms] } */
export function withOpen(activity, now) {
  const opens = [...new Set([...(activity?.opens ?? []), dayOf(now)])].filter((d) => now - new Date(`${d}T12:00:00`).getTime() < KEEP)
  return { opens, saves: (activity?.saves ?? []).filter((t) => now - t < KEEP) }
}

/** The activity log after saving `count` transactions now */
export function withSaves(activity, count, now) {
  const saves = [...(activity?.saves ?? []).filter((t) => now - t < KEEP), ...Array.from({ length: Math.max(0, count) }, () => now)]
  return { opens: activity?.opens ?? [], saves: saves.slice(-50) }
}

/** Opened the app on 3 different days of the last 7, or saved 5 transactions in them */
export function isActive(activity, now) {
  const since = dayOf(now - ACTIVE_WINDOW + DAY)
  const days = (activity?.opens ?? []).filter((d) => d >= since).length
  const saves = (activity?.saves ?? []).filter((t) => now - t < ACTIVE_WINDOW).length
  return days >= ACTIVE_DAYS || saves >= ACTIVE_SAVES
}

/**
 * The wait between invitations, which drops on its own: every 7 days in the first 30 since the
 * first showing, every 14 until day 90, then every 30
 */
export function inviteInterval(first, now) {
  const age = now - first
  return age < 30 * DAY ? 7 * DAY : age < 90 * DAY ? 14 * DAY : 30 * DAY
}

/** Whether the invitation's own rhythm (not the weekly cap) lets it come up now */
export function inviteDue(state, now) {
  if (Number.isFinite(state?.pausedUntil) && now < state.pausedUntil) return false
  if (!Number.isFinite(state?.last)) return true
  return now - state.last >= inviteInterval(state.first ?? state.last, now)
}

/** The state after showing the invitation now */
export function inviteShown(state, now) {
  return { ...state, first: state?.first ?? now, last: now, count: (state?.count ?? 0) + 1 }
}

/**
 * The state after the invitation closed, `dwell` ms after it showed. `toPaywall`: it led to the
 * paywall (never a quick close). Three quick closes in a row pause it 60 days.
 */
export function inviteClosed(state, dwell, toPaywall, now) {
  const quick = !toPaywall && dwell < QUICK_CLOSE_MS
  const quickCloses = quick ? (state?.quickCloses ?? 0) + 1 : 0
  if (quickCloses >= QUICK_CLOSES) return { ...state, quickCloses: 0, pausedUntil: now + PAUSE }
  return { ...state, quickCloses }
}

/**
 * Which Pro modal is due, by priority: billing > lapsed > "Guarda tu cuenta" > invitation.
 * Each flag says that one is due by its own rules; null when none is or the cap is closed.
 */
export function pickNudge({ capOpen: open, billing, lapsed, saveAccount, invite }) {
  if (!open) return null
  if (billing) return 'billing'
  if (lapsed) return 'lapsed'
  if (saveAccount) return 'saveAccount'
  if (invite) return 'invite'
  return null
}

/**
 * The invitation's copy this time, rotating among those that apply: the month's expenses, the
 * expenses only on this iPhone (without a backup), and the receipt photo
 */
export function inviteVariant(count, { monthExpenses, localExpenses, backedUp }) {
  const variants = []
  if (monthExpenses > 0) variants.push('month')
  if (!backedUp && localExpenses > 0) variants.push('local')
  variants.push('photo')
  return variants[(count ?? 0) % variants.length]
}
