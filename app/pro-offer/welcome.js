import { use } from 'react'
import { ExpensiaContext } from '@context/expensiaContext'
import ProWelcomeScreen from '../../screens/ProWelcomeScreen'

// "Ya eres Pro" at the end of the onboarding: Summary takes its place, with the action picked on top
export default function ProOfferWelcome() {
  const { closeProOffer } = use(ExpensiaContext)
  return <ProWelcomeScreen onDone={() => closeProOffer()} onGo={(href) => closeProOffer(href)} />
}
