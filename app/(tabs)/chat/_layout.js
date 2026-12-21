import { Stack } from 'expo-router'
import { inlineHeaderOptions } from '@theme/navigation'

// Chat keeps an inline title so the conversation gets the full height
export default function TabStack() {
  return <Stack screenOptions={inlineHeaderOptions} />
}
