import { useLocalSearchParams } from 'expo-router'
import ProSheetScreen from '../screens/ProSheetScreen'
import { SHEET_SOURCES } from '../services/subscriptionService'

// The sheet a Pro feature opens before the paywall: what the feature does, with an example
export default function ProSheet() {
  const { source } = useLocalSearchParams()
  return <ProSheetScreen source={SHEET_SOURCES.includes(source) ? source : 'voice'} />
}
