import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { inlineHeaderOptions, largeHeaderOptions } from '@theme/navigation'

export default function SettingsStack() {
  useColors() // re-apply the header options when the theme changes
  return (
    <Stack screenOptions={largeHeaderOptions}>
      <Stack.Screen name="index" />
      <Stack.Screen name="custom-categories" options={inlineHeaderOptions} />
      <Stack.Screen name="apple-pay" options={inlineHeaderOptions} />
      <Stack.Screen name="export" options={inlineHeaderOptions} />
      <Stack.Screen name="connections" options={inlineHeaderOptions} />
    </Stack>
  )
}
