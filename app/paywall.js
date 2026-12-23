import { useLocalSearchParams } from 'expo-router'
import PaywallScreen from '../screens/PaywallScreen'
import { SOURCES } from '../services/subscriptionService'

// Expensia Pro's paywall; `source` says where it was opened from (title and first benefit)
export default function Paywall() {
  const { source } = useLocalSearchParams()
  return <PaywallScreen sheet source={SOURCES.includes(source) ? source : 'settings'} />
}
