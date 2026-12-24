import { useEffect, useRef } from 'react'
import { router, useIsFocused } from 'expo-router'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { onForeground } from '@utils/foreground'
import { takeDueReminder } from '@utils/saveAccount'

// Set when the app opens (launch, back from the background) and spent the first moment Summary
// can decide: buying or anything else during a visit never brings it up
let armed = true

/**
 * Pay first, account later: "Guarda tu cuenta" opens by itself on Summary 1, 3, 7 and 14 days
 * after buying without an account, then never again. Only while Pro is on an invisible account,
 * and never over another screen.
 */
export default function useSaveAccountReminder() {
  const { guest } = useAuth()
  const { isGuest, planReady } = useSubscription()
  const focused = useIsFocused()
  const state = useRef({})
  state.current = { focused, isGuest, planReady, id: guest?.id ?? null }

  const evaluate = async () => {
    if (!armed || !state.current.planReady) return
    armed = false
    const { focused: onSummary, isGuest: invisible, id } = state.current
    if (!onSummary || !invisible || !id) return
    if (await takeDueReminder(id)) router.push({ pathname: '/auth/save', params: { from: 'reminder' } })
  }

  useEffect(() => {
    void evaluate()
  }, [planReady])

  useEffect(
    () =>
      onForeground(() => {
        armed = true
        void evaluate()
      }),
    []
  )
}
