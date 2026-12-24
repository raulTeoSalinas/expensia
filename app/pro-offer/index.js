import { use } from 'react'
import { router } from 'expo-router'
import { ExpensiaContext } from '@context/expensiaContext'
import PaywallScreen from '../../screens/PaywallScreen'

// The onboarding's paywall: the X goes on (Apple Pay step or Summary), a purchase to "Ya eres Pro".
// Bought without an account (pay first, account later), "Guarda tu cuenta" opens over it.
export default function ProOffer() {
  const { closeProOffer } = use(ExpensiaContext)
  const onPurchased = (outcome) => {
    router.replace('/pro-offer/welcome')
    if (outcome?.claimed) setTimeout(() => router.push({ pathname: '/auth/save', params: { from: 'purchase' } }), 450)
  }
  return <PaywallScreen source="onboarding" onClose={() => closeProOffer()} onPurchased={onPurchased} />
}
