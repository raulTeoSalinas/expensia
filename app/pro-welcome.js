import { router } from 'expo-router'
import ProWelcomeScreen from '../screens/ProWelcomeScreen'

// "Ya eres Pro", right after buying from the paywall: its actions open their screen in its place
export default function ProWelcome() {
  return <ProWelcomeScreen sheet onDone={() => router.back()} onGo={(href) => router.replace(href)} />
}
