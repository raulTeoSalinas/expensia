import { use } from 'react'
import { router } from 'expo-router'
import { ExpensiaContext } from '@context/expensiaContext'
import PaywallScreen from '../../screens/PaywallScreen'

// The onboarding's paywall: the X goes on (Apple Pay step or Summary), a purchase to "Ya eres Pro"
export default function ProOffer() {
  const { closeProOffer } = use(ExpensiaContext)
  return <PaywallScreen source="onboarding" onClose={() => closeProOffer()} onPurchased={() => router.replace('/pro-offer/welcome')} />
}
