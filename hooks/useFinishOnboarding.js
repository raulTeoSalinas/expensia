import { use, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { ExpensiaContext } from '@context/expensiaContext'
import { peek } from '@utils/routeHandoff'
import haptics from '@utils/haptics'

const toAmount = (value) => {
  const n = parseFloat(String(value ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

/**
 * The onboarding's last step, wherever it falls (the reminder, or Apple Pay after it where the
 * capture works): create the user with the accounts and cards the earlier steps handed along.
 * Creating it swaps the onboarding stack for the app, so anything to ask first goes in `before`.
 * `saving` names the button that is finishing, for its spinner.
 */
export default function useFinishOnboarding() {
  const { userName = '', language = 'en', accountsKey, cardsKey } = useLocalSearchParams()
  // Read once into state, so re-renders and fast refresh keep them after the handoff is released
  const [accounts] = useState(() => peek(accountsKey) ?? [])
  const [cards] = useState(() => peek(cardsKey) ?? [])
  const { createUser, addAccount } = use(ExpensiaContext)
  const [saving, setSaving] = useState(null)

  const finish = async (tag, before) => {
    if (saving) return
    setSaving(tag)
    try {
      if (before) await before()
      await createUser(userName, language)
      for (const acc of accounts) {
        await addAccount(acc.name, acc.icon, false, toAmount(acc.amount), acc.color ?? null)
      }
      for (const card of cards) {
        await addAccount(card.name, card.icon, true, -toAmount(card.amount), card.color ?? null)
      }
      haptics.success()
    } catch (e) {
      haptics.error()
      setSaving(null)
      console.log('Error creating user:', e)
    }
  }

  return { finish, saving }
}
