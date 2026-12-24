import { use } from 'react'
import { ExpensiaContext } from '@context/expensiaContext'
import ProWelcomeScreen from '../../screens/ProWelcomeScreen'

// "Ya eres Pro" after the onboarding's paywall: the Apple Pay step (where it applies) or Summary takes
// its place, and the action picked opens on top of Summary
export default function ProOfferWelcome() {
  const { closeProOffer } = use(ExpensiaContext)
  return <ProWelcomeScreen onDone={() => closeProOffer()} onGo={(href) => closeProOffer(href)} />
}
