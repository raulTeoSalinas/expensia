import { Stack } from 'expo-router'

/**
 * Expensia Pro's paywall right after the onboarding creates the user (ExpensiaContext.proOffer),
 * shown once when the server enforces plans: the paywall, then "Ya eres Pro" if they buy. Closing
 * either goes on to the Apple Pay step where it applies, else to Summary.
 */
export default function ProOfferStack() {
  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="welcome" />
    </Stack>
  )
}
