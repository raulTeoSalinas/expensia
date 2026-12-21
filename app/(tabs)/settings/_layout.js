import { Stack } from 'expo-router'
import { inlineHeaderOptions, largeHeaderOptions } from '@theme/navigation'

export default function SettingsStack() {
  return (
    <Stack screenOptions={largeHeaderOptions}>
      <Stack.Screen name="index" />
      <Stack.Screen name="custom-categories" options={inlineHeaderOptions} />
    </Stack>
  )
}
