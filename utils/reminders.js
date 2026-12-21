import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'

// One local notification a day that nudges the user to log their spending. It is scheduled on the
// device, so it needs no server and keeps firing offline. Re-scheduling with the same identifier
// replaces the previous one.
const REMINDER_ID = 'daily-reminder'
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

/**
 * Asks for permission and schedules the daily reminder at `hour:minute`.
 * Returns false when the user declines notifications; nothing is scheduled then.
 */
export async function enableDailyReminder({ hour, minute }, { title, body }) {
  const { status } = await Notifications.requestPermissionsAsync()
  if (status !== 'granted') return false

  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {})
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: { title, body, sound: 'default' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
  })
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ hour, minute }))
  return true
}

export async function disableDailyReminder() {
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {})
  await AsyncStorage.removeItem(STORAGE_KEY)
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
