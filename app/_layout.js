import { use, useCallback, useEffect } from 'react'
import { LogBox } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { DarkTheme, ThemeProvider } from 'expo-router/react-navigation'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import Toast from 'react-native-toast-message'
import { queryClient } from '@utils/queryClient'
import { AuthContextProvider, useAuth } from '@context/authContext'
import ExpensiaContextProvider, { ExpensiaContext } from '@context/expensiaContext'
import { useNetworkStatus } from '@hooks/useNetworkStatus'
import { processQueue } from '../services/syncService'
import { configureNotifications } from '@utils/reminders'
import { toastConfig } from '@components/ui/toastConfig'
import { colors } from '@theme/colors'
import { inlineHeaderOptions } from '@theme/navigation'
import { fontFaces } from '@theme/tokens'

LogBox.ignoreLogs(['Sending `onAnimatedValueUpdate` with no listeners registered.'])

// Keep the native splash up until fonts and the local database are ready
SplashScreen.preventAutoHideAsync().catch(() => {})
configureNotifications()

const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.tint,
    background: colors.background,
    card: colors.backgroundElevated,
    text: colors.label,
    border: colors.separator,
    notification: colors.expenseStrong,
  },
}

function RootStack() {
  const { user, dbReady } = use(ExpensiaContext)
  const { isLoggedIn, loading: authLoading } = useAuth()
  const ready = dbReady && !authLoading

  const handleReconnect = useCallback(() => {
    if (isLoggedIn) processQueue()
  }, [isLoggedIn])
  useNetworkStatus(handleReconnect)

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {})
  }, [ready])

  // Wait for the stored session too, so the tab set (Chat only when logged in) is stable on first render
  if (!ready) return null

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="new-transaction"
          options={{
            // Full-screen chooser over a blurred view of the app (drawn by the screen itself)
            presentation: 'transparentModal',
            animation: 'fade',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen name="transaction" options={{ ...inlineHeaderOptions, presentation: 'modal', title: '' }} />
        <Stack.Screen
          name="day/[date]"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.65, 1],
            sheetGrabberVisible: true,
            sheetCornerRadius: 32,
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen name="ai-transactions" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="batch-review" options={{ ...inlineHeaderOptions, presentation: 'modal', gestureEnabled: false, title: '' }} />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
    </Stack>
  )
}

function Shell() {
  const insets = useSafeAreaInsets()
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <BottomSheetModalProvider>
        <ThemeProvider value={navigationTheme}>
          <StatusBar style="light" />
          <RootStack />
        </ThemeProvider>
        <Toast topOffset={insets.top + 4} config={toastConfig} />
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  )
}

export default function RootLayout() {
  // Poppins is the app typeface; every weight is its own face (see theme/tokens)
  const [fontsLoaded, fontError] = useFonts(fontFaces)

  if (!fontsLoaded && !fontError) return null

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContextProvider>
        <ExpensiaContextProvider>
          <SafeAreaProvider>
            <Shell />
          </SafeAreaProvider>
        </ExpensiaContextProvider>
      </AuthContextProvider>
    </QueryClientProvider>
  )
}
