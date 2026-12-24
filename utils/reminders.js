import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { whileSystemUI } from '../services/appLock'

import { es, en } from './languages'

// A local notification each day that nudges the user to log their spending, with a different text
// for each day of the week: seven weekly ones, one per weekday, at the same time. They are
// scheduled on the device, so they need no server and keep firing offline. Re-scheduling with the
// same identifiers replaces them.
const LEGACY_ID = 'daily-reminder' // the single DAILY one from before the weekday texts
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] // expo-notifications: 1 = Sunday … 7 = Saturday
const reminderId = (weekday) => `daily-reminder-${weekday}`
const STORAGE_KEY = 'reminderTime'

export const DEFAULT_REMINDER = { hour: 21, minute: 0 }

/** Show reminders as a banner even while the app is open. Call once at startup. */
export function configureNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  })
}

/** The reminder's { title, body } for a weekday (1 = Sunday … 7 = Saturday) in 'es' or 'en'. */
export function reminderText(weekday, language) {
  return (language === 'en' ? en : es).reminderScreen.weekdayNotifications[weekday]
}

/** Today's reminder text, for previews. */
export const todaysReminderText = (language) => reminderText(new Date().getDay() + 1, language)

const cancelAll = () =>
  Promise.all([LEGACY_ID, ...WEEKDAYS.map(reminderId)].map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})))

// Permission already granted: (re)schedules the seven and saves the time.
async function scheduleWeek({ hour, minute }, language) {
  await cancelAll()
  for (const weekday of WEEKDAYS) {
    const { title, body } = reminderText(weekday, language)
    await Notifications.scheduleNotificationAsync({
      identifier: reminderId(weekday),
      content: { title, body, sound: 'default' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute },
    })
  }
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ hour, minute }))
}

/**
 * Asks for permission and schedules the reminder every day at `hour:minute`, with that weekday's
 * text in `language`. Returns false when the user declines notifications; nothing is scheduled then.
 */
export async function enableDailyReminder({ hour, minute }, language) {
  const { status } = await whileSystemUI(() => Notifications.requestPermissionsAsync())
  if (status !== 'granted') return false
  await scheduleWeek({ hour, minute }, language)
  return true
}

export async function disableDailyReminder() {
  await cancelAll()
  await AsyncStorage.removeItem(STORAGE_KEY)
}

/**
 * Moves a reminder from before the weekday texts (one DAILY notification) to the seven weekly
 * ones, at its saved time. Never asks for permission: without it, nothing changes. Call at launch.
 */
export async function migrateDailyReminder(language) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  if (!scheduled.some((n) => n.identifier === LEGACY_ID)) return
  const time = await getReminderTime()
  if (!time) return
  const { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') return
  await scheduleWeek(time, language)
}

/** The saved reminder time, or null when reminders are off. */
export async function getReminderTime() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
