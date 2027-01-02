import * as Notifications from 'expo-notifications'
import { es, en } from './languages'
import { reminderChannel } from './reminders'
import { formatPlanDate } from './plan'

// The notice that a free trial is about to turn into a charge: a local notification 5 days before
// the trial ends (Profeco asks to warn at least 5 days before an automatic renewal). The backend
// also sends it by email, so it arrives even without notification permission. Rescheduled
// whenever the plan changes, and cancelled when there is no trial that will renew.

const ID = 'trial-reminder'
export const TRIAL_REMINDER_DAYS = 5
const HOUR = 10 // in the morning of that day

/** The day to warn on: 5 days before a trial that will renew ends; null otherwise */
export function trialReminderDay(subscription) {
  if (subscription?.status !== 'trial' || subscription.willRenew === false || !subscription.expiresAt) return null
  const end = new Date(subscription.expiresAt)
  if (Number.isNaN(end.getTime())) return null
  const day = new Date(end)
  day.setDate(day.getDate() - TRIAL_REMINDER_DAYS)
  day.setHours(HOUR, 0, 0, 0)
  return day
}

/** The notification's moment, if it is still ahead */
function reminderMoment(subscription) {
  const day = trialReminderDay(subscription)
  return day && day.getTime() > Date.now() ? day : null
}

/**
 * Schedules the notification for this plan, or cancels it. Only with permission already given
 * (asking is the welcome screen's, which says what for). Resolves whether one is scheduled.
 */
export async function syncTrialReminder(subscription, lang) {
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {})
  const when = reminderMoment(subscription)
  if (!when) return false
  const { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') return false
  const t = (lang === 'en' ? en : es).subscription.trialNotification
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: { title: t.title, body: t.body(formatPlanDate(subscription.expiresAt, lang)), sound: 'default' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, ...reminderChannel },
  })
  return true
}

/** Whether notifications are allowed, not decided yet ('undetermined'), or denied */
export async function notificationPermission() {
  const { status } = await Notifications.getPermissionsAsync().catch(() => ({ status: 'undetermined' }))
  return status
}

/** Asks for permission (the user tapped to be reminded), then schedules. Resolves the result. */
export async function askForTrialReminder(subscription, lang) {
  const { status } = await Notifications.requestPermissionsAsync().catch(() => ({ status: 'denied' }))
  if (status !== 'granted') return false
  return syncTrialReminder(subscription, lang)
}
