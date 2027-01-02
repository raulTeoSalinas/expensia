import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { whileSystemUI } from '../services/appLock'
import { formatLocalDate } from './dates'
import { isDueAlert, normalizeCardReminder, reminderDates } from './cardDates'
import { es, en } from './languages'
import { reminderChannel } from './reminders'

// A credit card's reminders: one for its due date (on the day, or 1, 3 or 5 days before) and one
// when its statement closes.
// Local notifications like the daily reminder (utils/reminders): no server, and they fire offline.
// A monthly trigger can't say "the 31st, or the month's last day", so each one is scheduled on its
// concrete dates for the next two months (utils/cardDates: reminderDates) and they're all worked
// out again whenever the cards change and each time the app opens or comes back
// (useCardReminderSync). iOS keeps 64 pending notifications per app: the daily reminder takes 7,
// these take at most MAX_SCHEDULED, the soonest first.
// Settings live on this phone (AsyncStorage), by the card's local id, so they never reach the
// server. A reminder only exists for a date the card has saved; a deleted card's are cancelled
// with the next sync, since it's no longer in the list.
// Texts never carry an amount: anyone can read the lock screen.

const STORAGE_KEY = 'cardReminders'
const ID_PREFIX = 'card-reminder-'
const MONTHS_AHEAD = 2
const MAX_SCHEDULED = 50

// A new card starts with no reminders; dueAlert: null | 0 (on the day) | 1 | 3 | 5 days before
export const DEFAULT_CARD_REMINDER = { dueAlert: null, cutoff: false, hour: 9, minute: 0 }

const pad = (n) => String(n).padStart(2, '0')

/**
 * Every card's settings, by card id. Settings saved with the two due date switches (before / on
 * the day) are moved to the one choice the first time they're read, and saved that way.
 */
export async function getCardReminderSettings() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object') return {}
    let migrated = false
    const all = {}
    for (const [id, settings] of Object.entries(parsed)) {
      if (settings && typeof settings === 'object' && !('dueAlert' in settings)) migrated = true
      all[id] = normalizeCardReminder(settings)
    }
    if (migrated) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(all)).catch(() => {})
    return all
  } catch {
    return {}
  }
}

/** One card's settings, with the defaults for what it hasn't set */
export const cardReminderOf = (all, cardId) => ({ ...DEFAULT_CARD_REMINDER, ...normalizeCardReminder(all?.[String(cardId)]) })

async function saveCardReminder(cardId, settings) {
  const all = await getCardReminderSettings()
  all[String(cardId)] = normalizeCardReminder(settings)
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(all))
}

/** How many of the card's reminders are on, counting only those its saved dates allow */
export function activeCount(card, settings) {
  if (!card?.cutoffDay) return 0
  return (settings.cutoff ? 1 : 0) + (card.dueDay && isDueAlert(settings.dueAlert) ? 1 : 0)
}

/** A reminder's { title, body } in 'es' or 'en' */
export function reminderContent(card, reminder, language) {
  const t = (language === 'en' ? en : es).cardDates
  if (reminder.kind === 'before') return { title: t.beforeTitle(card.name, reminder.due), body: t.beforeBody(Number(reminder.daysBefore)) }
  if (reminder.kind === 'onDay') return { title: t.onDayTitle(card.name), body: t.onDayBody }
  return { title: t.cutoffTitle(card.name), body: t.cutoffBody(reminder.due) }
}

/**
 * The card's reminders from now on, soonest first, each with its { date, hour, minute, title, body }.
 * `now`: a Date (tests and previews); the same list the phone has scheduled.
 */
export function upcomingReminders(card, settings, language, now = new Date()) {
  if (!card?.isCC || !card.cutoffDay) return []
  const time = `${pad(settings.hour)}:${pad(settings.minute)}`
  const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  return reminderDates(card, settings, formatLocalDate(now), { months: MONTHS_AHEAD, time, nowTime }).map((r) => ({
    ...r,
    hour: settings.hour,
    minute: settings.minute,
    ...reminderContent(card, r, language),
  }))
}

async function cancelCardReminders() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => [])
  await Promise.all(
    scheduled
      .filter((n) => n.identifier?.startsWith(ID_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
  )
}

let running = Promise.resolve()

/**
 * Schedules every card's reminders again from its saved dates and settings, replacing what was
 * scheduled. Never asks for permission: without it, it only cancels. `cards`: the accounts list.
 */
export function syncCardReminders(cards, language) {
  // One at a time: two in a row would cancel each other's half-scheduled list
  running = running.then(() => syncNow(cards, language)).catch((e) => console.log('Error scheduling card reminders:', e))
  return running
}

async function syncNow(cards, language) {
  await cancelCardReminders()
  const { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') return
  const all = await getCardReminderSettings()
  const now = new Date()
  const pending = []
  for (const card of cards ?? []) {
    if (!card?.isCC) continue
    for (const r of upcomingReminders(card, cardReminderOf(all, card.id), language, now)) pending.push({ card, r })
  }
  pending.sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : 0))
  for (const { card, r } of pending.slice(0, MAX_SCHEDULED)) {
    const [y, m, d] = r.date.split('-').map(Number)
    await Notifications.scheduleNotificationAsync({
      identifier: `${ID_PREFIX}${card.id}-${r.kind}-${r.date}`,
      content: { title: r.title, body: r.body, sound: 'default', data: { cardId: String(card.id) } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(y, m - 1, d, r.hour, r.minute), ...reminderChannel },
    })
  }
}

/**
 * Saves a card's settings and schedules them. Turning a reminder on asks for permission the first
 * time (behind the app lock's system-UI pass): resolves false when it's declined, and nothing is
 * saved then. Turning off never asks.
 */
export async function setCardReminder(card, settings, cards, language, { asking = false } = {}) {
  if (asking) {
    const current = await Notifications.getPermissionsAsync()
    if (current.status !== 'granted') {
      if (current.canAskAgain === false) return false
      const { status } = await whileSystemUI(() => Notifications.requestPermissionsAsync())
      if (status !== 'granted') return false
    }
  }
  await saveCardReminder(card.id, settings)
  await syncCardReminders(cards, language)
  return true
}

/** Whether notifications are off for the app and iOS won't ask again (only Settings can turn them on) */
export async function notificationsBlocked() {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync()
  return status !== 'granted' && canAskAgain === false
}

/** Every card reminder off and cancelled (deleting the user) */
export async function clearCardReminders() {
  await cancelCardReminders()
  await AsyncStorage.removeItem(STORAGE_KEY)
}
