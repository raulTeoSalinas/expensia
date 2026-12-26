import { useEffect, useRef } from 'react'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { useAccounts } from '@hooks/queries'
import { onForeground } from '@utils/foreground'
import { syncCardReminders } from '@utils/cardReminders'

/**
 * Keeps the card reminders (utils/cardReminders) in step with the cards: scheduled again when a
 * card's name or dates change, when one is added or deleted, when the language changes, and each
 * time the app opens or comes back (they're scheduled two months ahead). Mounted once, at the root.
 */
export function useCardReminderSync(language, enabled) {
  const { data: accounts = [], isSuccess } = useAccounts()
  const cards = accounts.filter((a) => a?.isCC)
  const signature = JSON.stringify(cards.map((c) => [c.id, c.name, c.cutoffDay, c.dueDay]))
  const latest = useRef({ cards, language })
  latest.current = { cards, language }

  useEffect(() => {
    if (!enabled || !isSuccess) return
    syncCardReminders(cards, language)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, language, enabled, isSuccess])

  useEffect(() => {
    if (!enabled) return
    return onForeground(() => syncCardReminders(latest.current.cards, latest.current.language))
  }, [enabled])
}

/**
 * A tapped card reminder opens its card in Cartera (the card's sheet: what's owed, its plans and
 * Pagar). Also the tap that launched the app, once the tabs are up (`ready`).
 */
export function useCardReminderTaps(ready) {
  const response = Notifications.useLastNotificationResponse()
  const handled = useRef(null)
  useEffect(() => {
    if (!ready || !response) return
    const cardId = response.notification?.request?.content?.data?.cardId
    const key = `${response.notification?.request?.identifier}-${response.notification?.date}`
    if (!cardId || handled.current === key) return
    handled.current = key
    // After the tabs replace whatever was on screen at launch
    setTimeout(() => router.navigate({ pathname: '/wallet', params: { card: String(cardId), at: String(Date.now()) } }), 300)
  }, [ready, response])
}
