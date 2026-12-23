import { Stack } from 'expo-router'

/**
 * Expensia Pro's paywall as the onboarding's last step (ExpensiaContext.proOffer), shown once when
 * the server enforces plans: the paywall, then "Ya eres Pro" if they buy. Closing either goes on to
 * Summary.
 */
export default function ProOfferStack() {
  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="welcome" />
    </Stack>
  )
}
