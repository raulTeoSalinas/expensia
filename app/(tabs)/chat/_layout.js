import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { inlineHeaderOptions } from '@theme/navigation'

// Chat keeps an inline title so the conversation gets the full height
export default function TabStack() {
  useColors() // re-apply the header options when the theme changes
  return <Stack screenOptions={inlineHeaderOptions} />
}
