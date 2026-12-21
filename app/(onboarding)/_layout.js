import { Stack } from 'expo-router'
import { largeHeaderOptions } from '@theme/navigation'

export default function OnboardingStack() {
  return (
    <Stack screenOptions={{ ...largeHeaderOptions, title: '' }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* Onboarding steps draw their own editorial heading, so the header only carries the back button */}
      <Stack.Screen name="accounts" options={{ headerLargeTitleEnabled: false }} />
      <Stack.Screen name="credit-cards" options={{ headerLargeTitleEnabled: false }} />
      <Stack.Screen name="reminder" options={{ headerLargeTitleEnabled: false }} />
    </Stack>
  )
}
