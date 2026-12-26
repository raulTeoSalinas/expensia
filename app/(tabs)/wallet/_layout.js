import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { inlineHeaderOptions, largeHeaderOptions } from '@theme/navigation'

export default function TabStack() {
  useColors() // re-apply the header options when the theme changes
  return (
    <Stack screenOptions={largeHeaderOptions}>
      <Stack.Screen name="index" />
      <Stack.Screen name="calendar" options={inlineHeaderOptions} />
      <Stack.Screen name="reminders/[id]" options={inlineHeaderOptions} />
    </Stack>
  )
}
