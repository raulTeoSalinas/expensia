import { router, Stack, useNavigation } from 'expo-router'
import { useColors } from '@context/themeContext'
import { largeHeaderOptions } from '@theme/navigation'
import { AuthFlowContext } from '../../screens/auth/flow'
import { ProviderSignIn } from '../../screens/auth/providers'

// Sign in, sign up, email code and password reset, as one modal that Settings and the welcome
// screen open. Steps push inside it; finishing any of them closes the whole modal.
// Like the onboarding, each step draws its own editorial heading, so the header only carries
// the back and close buttons.
export default function AuthStack() {
  useColors() // re-apply the header options when the theme changes
  const navigation = useNavigation()
  // Signing in from the welcome screen creates the local user, which swaps the onboarding for
  // the tabs underneath this modal; then there may be nothing to go back to, so go home instead.
  const close = () => (navigation.canGoBack() ? navigation.goBack() : router.replace('/(tabs)/(summary)'))
  return (
    <AuthFlowContext value={close}>
      {/* Apple and Google, shared by the steps: a link started on sign-up goes on at sign-in */}
      <ProviderSignIn>
        <Stack screenOptions={{ ...largeHeaderOptions(), title: '', headerLargeTitleEnabled: false }}>
          {/* Android would inherit the back arrow from the stack under this modal, next to its own close button */}
          {process.env.EXPO_OS === 'android' ? <Stack.Screen name="index" options={{ headerBackVisible: false }} /> : null}
        </Stack>
      </ProviderSignIn>
    </AuthFlowContext>
  )
}
