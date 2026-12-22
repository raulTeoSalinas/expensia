import { Stack, useGlobalSearchParams } from 'expo-router'
import { KeyboardDoneLabel } from '@components/ui'
import { useColors } from '@context/themeContext'
import { largeHeaderOptions } from '@theme/navigation'
import { es, en } from '@utils/languages'

export default function OnboardingStack() {
  useColors() // re-apply the header options when the theme changes
  // There is no user yet: the steps carry the chosen language, and the keyboard's "Done" follows it
  const { language } = useGlobalSearchParams()
  const doneLabel = language === 'en' ? en.keyboard.done : language === 'es' ? es.keyboard.done : undefined
  return (
    <KeyboardDoneLabel value={doneLabel}>
      <Stack screenOptions={{ ...largeHeaderOptions(), title: '' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        {/* Onboarding steps draw their own editorial heading, so the header only carries the back button */}
        <Stack.Screen name="accounts" options={{ headerLargeTitleEnabled: false }} />
        <Stack.Screen name="credit-cards" options={{ headerLargeTitleEnabled: false }} />
        <Stack.Screen name="apple-pay" options={{ headerLargeTitleEnabled: false }} />
        <Stack.Screen name="apple-pay-guide" options={{ headerLargeTitleEnabled: false }} />
        <Stack.Screen name="reminder" options={{ headerLargeTitleEnabled: false }} />
      </Stack>
    </KeyboardDoneLabel>
  )
}
