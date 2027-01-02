import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { inlineHeaderOptions, largeHeaderOptions } from '@theme/navigation'

export default function SettingsStack() {
  useColors() // re-apply the header options when the theme changes
  return (
    <Stack screenOptions={largeHeaderOptions}>
      {/* Android would inherit the back arrow from the stack under this modal, next to its own close button */}
      <Stack.Screen name="index" options={process.env.EXPO_OS === 'android' ? { headerBackVisible: false } : undefined} />
      <Stack.Screen name="custom-categories" options={inlineHeaderOptions} />
      <Stack.Screen name="apple-pay" options={inlineHeaderOptions} />
      <Stack.Screen name="export" options={inlineHeaderOptions} />
      <Stack.Screen name="connections" options={inlineHeaderOptions} />
    </Stack>
  )
}
