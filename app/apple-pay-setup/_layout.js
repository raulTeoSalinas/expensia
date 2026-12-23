import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { largeHeaderOptions } from '@theme/navigation'

/**
 * The optional Apple Pay step that ends the onboarding, opened once right after the user is created
 * (ExpensiaContext.applePayOffer). It lives in the app, so the account already exists, but it is
 * drawn like the onboarding steps (app/(onboarding)/_layout): a header that only carries the back
 * button, which the first screen doesn't have.
 */
export default function ApplePaySetupStack() {
  useColors() // re-apply the header options when the theme changes
  return (
    <Stack screenOptions={{ ...largeHeaderOptions(), title: '' }}>
      <Stack.Screen name="index" options={{ headerLargeTitleEnabled: false }} />
      <Stack.Screen name="guide" options={{ headerLargeTitleEnabled: false }} />
    </Stack>
  )
}
