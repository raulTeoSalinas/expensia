import { use, useRef, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { ExpensiaContext } from '@context/expensiaContext'
import { useSubscription } from '@context/subscriptionContext'
import { peek } from '@utils/routeHandoff'
import haptics from '@utils/haptics'
import { captureSupported } from '../services/applePayCapture'

const toAmount = (value) => {
  const n = parseFloat(String(value ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

/**
 * The onboarding's last step (the reminder): create the user with the accounts and cards the
 * earlier steps handed along. Creating it swaps the onboarding stack for the app, so anything to ask
 * first goes in `before`. Where Apple Pay payments can be captured, the app then opens on its
 * optional setup step (app/apple-pay-setup) before Summary; and when the server enforces plans,
 * Expensia Pro's paywall comes last (app/pro-offer). `saving` names the button that is finishing,
 * for its spinner.
 */
export default function useFinishOnboarding() {
  const { userName = '', language = 'en', accountsKey, cardsKey } = useLocalSearchParams()
  // Read once into state, so re-renders and fast refresh keep them after the handoff is released
  const [accounts] = useState(() => peek(accountsKey) ?? [])
  const [cards] = useState(() => peek(cardsKey) ?? [])
  const { createUser, addAccount } = use(ExpensiaContext)
  // Only when the server says plans are enforced: otherwise the app sells nothing by itself
  const { configEnforced, canBuy } = useSubscription()
  const [saving, setSaving] = useState(null)
  // Set synchronously: a second tap before the re-render must not create the user twice
  const busy = useRef(false)

  const finish = async (tag, before) => {
    if (busy.current) return
    busy.current = true
    setSaving(tag)
    try {
      if (before) await before()
      await createUser(userName, language, { offerApplePay: captureSupported(), offerPro: configEnforced && canBuy })
      for (const acc of accounts) {
        await addAccount(acc.name, acc.icon, false, toAmount(acc.amount), acc.color ?? null)
      }
      for (const card of cards) {
        await addAccount(card.name, card.icon, true, -toAmount(card.amount), card.color ?? null)
      }
      haptics.success()
    } catch (e) {
      haptics.error()
      busy.current = false
      setSaving(null)
      console.log('Error creating user:', e)
    }
  }

  return { finish, saving }
}
