import { use, useCallback, useEffect, useState } from 'react'
import { LogBox } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { BottomSheetModalProvider, useBottomSheetModalInternal } from '@gorhom/bottom-sheet'
import { useAnimatedReaction } from 'react-native-reanimated'
import { QueryClientProvider } from '@tanstack/react-query'
import { router, Stack } from 'expo-router'
import { DarkTheme, DefaultTheme, HeaderHeightContext, ThemeProvider } from 'expo-router/react-navigation'
import { StatusBar } from 'expo-status-bar'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import Toast from 'react-native-toast-message'
import { queryClient } from '@utils/queryClient'
import { AuthContextProvider, useAuth } from '@context/authContext'
import { ThemeProvider as AppThemeProvider, useColors } from '@context/themeContext'
import ExpensiaContextProvider, { ExpensiaContext } from '@context/expensiaContext'
import { SubscriptionProvider } from '@context/subscriptionContext'
import useApplePayCapture from '@hooks/useApplePayCapture'
import useLargeScreenRotation from '@hooks/useLargeScreenRotation'
import { useNetworkStatus } from '@hooks/useNetworkStatus'
import { syncAll } from '../services/syncService'
import { configureNotifications, migrateDailyReminder } from '@utils/reminders'
import { useCardReminderSync, useCardReminderTaps } from '@hooks/useCardReminders'
import { toastConfig } from '@components/ui/toastConfig'
import AnimatedSplash from '@components/AnimatedSplash'
import AppLockHost from '@components/AppLock'
import { KeyboardDoneHost, SheetTopInset } from '@components/ui'
import { useCloseKeyboardOnNavigate } from '@utils/keyboard'
import { inlineHeaderOptions } from '@theme/navigation'
import { fontFaces } from '@theme/tokens'
import { initMonitoring, wrapRoot } from '../services/monitoring'

// Crash and error reports: only in a release build with a Sentry DSN (services/monitoring)
initMonitoring()

LogBox.ignoreLogs(['Sending `onAnimatedValueUpdate` with no listeners registered.'])

// Keep the native splash up until the animated one (components/AnimatedSplash) is drawn over it
SplashScreen.preventAutoHideAsync().catch(() => {})
configureNotifications()

// React Navigation's theme, rebuilt from the live palette (it colors the containers behind native screens)
function useNavigationTheme() {
  const colors = useColors()
  const base = colors.scheme === 'light' ? DefaultTheme : DarkTheme
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.tint,
      background: colors.background,
      card: colors.backgroundElevated,
      text: colors.label,
      border: colors.separator,
      notification: colors.expenseStrong,
    },
  }
}

function useAppReady() {
  const { dbReady } = use(ExpensiaContext)
  const { loading: authLoading } = useAuth()
  return dbReady && !authLoading
}

// Native modals are drawn above the root sheet host (Shell), so a sheet opened from one would slide
// up behind it. Every screen presented natively gets a host of its own instead, so any sheet in it,
// now or later, opens on top.
// Except a formSheet (the calendar's day): wrapped in a host, its content is neither drawn nor
// touchable, only the empty sheet shows. It opens no sheets of its own; anything it opens is a
// screen (/transaction, /new-transaction) presented above it.
function sheetHostLayout({ children, options }) {
  const presentation = options?.presentation
  if (!presentation || presentation === 'card' || presentation === 'formSheet') return children
  return (
    <BottomSheetModalProvider>
      <ModalSheetHostOffset />
      {presentation === 'modal' || presentation === 'pageSheet' ? <PageSheetTopInset>{children}</PageSheetTopInset> : children}
    </BottomSheetModalProvider>
  )
}

// A page sheet starts below the status bar, so a sheet lifted by the keyboard may rise to its top
// edge, but not over the screen's own native header (transaction, batch review), which is drawn
// above the host. Settings draws its headers in a nested stack, under the host: 0 there.
// A full-screen or transparent modal covers the status bar and keeps the default.
function PageSheetTopInset({ children }) {
  const headerHeight = use(HeaderHeightContext) ?? 0
  return <SheetTopInset value={headerHeight}>{children}</SheetTopInset>
}

// The sheet library measures its host from the top of the native modal, not of the screen, and
// takes the gap above the modal (62pt in a page sheet) for space below it. It then moves a sheet
// up by the keyboard's height minus that gap, which leaves the sheet's footer under the keyboard.
// A native modal always reaches the bottom of the screen, so its host has nothing below it.
function ModalSheetHostOffset() {
  const { containerLayoutState } = useBottomSheetModalInternal()
  useAnimatedReaction(
    () => containerLayoutState.get().offset.bottom,
    (bottom) => {
      if (bottom === 0) return
      containerLayoutState.modify((state) => {
        'worklet'
        state.offset = { ...state.offset, bottom: 0 }
        return state
      })
    }
  )
  return null
}

function RootStack() {
  const colors = useColors()
  const { user, applePayOffer, proOffer, proOfferNext, clearProOfferNext } = use(ExpensiaContext)
  const { isLoggedIn } = useAuth()
  const ready = useAppReady()

  // A reminder from before the weekday texts moves to them, in the user's language, once per launch
  const hasUser = !!user
  useEffect(() => {
    if (hasUser) migrateDailyReminder(user.language).catch((e) => console.log('Error migrating reminder:', e))
  }, [hasUser])

  // Card reminders follow the cards' dates; a tapped one opens its card
  useCardReminderSync(user?.language, ready && hasUser)
  useCardReminderTaps(ready && hasUser && !applePayOffer && !proOffer)

  // Back online: upload what waited and pull what changed elsewhere
  const handleReconnect = useCallback(async () => {
    if (!isLoggedIn) return
    await syncAll().catch(() => false)
    queryClient.invalidateQueries()
  }, [isLoggedIn])
  useNetworkStatus(handleReconnect)
  // No screen opens over a keyboard left up by the one below it
  useCloseKeyboardOnNavigate()
  // Apple Pay payments captured by the Shortcuts action while the app was closed
  useApplePayCapture()

  // A first action picked on the onboarding's "Ya eres Pro" opens once the tabs replaced the
  // onboarding's last steps (the offer, then the Apple Pay step where it applies)
  useEffect(() => {
    if (proOffer || applePayOffer || !proOfferNext || !user) return
    const href = proOfferNext
    clearProOfferNext()
    // Once the tabs have replaced the offer. Not cancelled when clearing re-runs this effect.
    setTimeout(() => router.push(href), 400)
  }, [proOffer, applePayOffer, proOfferNext, !!user])

  // Form sheets show iOS's own sheet material through a transparent screen; Android's sheet has
  // none, so it gets the app's background
  const sheetContent = { backgroundColor: process.env.EXPO_OS === 'android' ? colors.background : 'transparent' }

  // Wait for the stored session too, so the tab set (Chat only when logged in) is stable on first render
  if (!ready) return null

  return (
    <Stack screenLayout={sheetHostLayout} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Protected guard={!!user && !applePayOffer && !proOffer}>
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
        <Stack.Screen name="transaction" options={{ ...inlineHeaderOptions(), presentation: 'modal', title: '' }} />
        {/* Pay a card or move money between accounts (screens/PayScreen) */}
        <Stack.Screen name="pay" options={{ ...inlineHeaderOptions(), presentation: 'modal', title: '' }} />
        <Stack.Screen name="pending" options={{ ...inlineHeaderOptions(), presentation: 'modal', title: '' }} />
        <Stack.Screen
          name="day/[date]"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.65, 1],
            sheetGrabberVisible: true,
            sheetCornerRadius: 32,
            contentStyle: sheetContent,
          }}
        />
        {/* Opened from the gear at the top left of every tab; its own stack so My Categories pushes inside the sheet */}
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="ai-transactions" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="batch-review" options={{ ...inlineHeaderOptions(), presentation: 'modal', gestureEnabled: false, title: '' }} />
        {/* Expensia Pro: from Settings, from a feature's sheet, and when the server refuses something for the plan (402) */}
        <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
        {/* What a Pro feature does, with an example, before the paywall (screens/ProSheetScreen) */}
        <Stack.Screen
          name="pro"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: 32,
            contentStyle: sheetContent,
          }}
        />
        {/* Pay first, account later: what needs a saved account, asked without one (screens/AccountRequiredScreen) */}
        <Stack.Screen
          name="account-required"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: 32,
            contentStyle: sheetContent,
          }}
        />
        {/* The weekly invitation to Pro, for active people without it (hooks/useProNudges) */}
        <Stack.Screen
          name="pro-invite"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: 32,
            contentStyle: sheetContent,
          }}
        />
        {/* "Ya eres Pro", right after buying */}
        <Stack.Screen name="pro-welcome" options={{ presentation: 'modal', gestureEnabled: false }} />
      </Stack.Protected>
      {/* When the server enforces plans, Expensia Pro's paywall replaces the onboarding right after it
          creates the user, in the same render, once: nothing to swipe back to, and a relaunch skips it
          (the offer is in memory only). Its X, or "Ya eres Pro" after a purchase, goes on to the Apple
          Pay step where it applies, else to Summary. */}
      <Stack.Protected guard={!!user && proOffer} redirectTo={user ? (applePayOffer ? 'apple-pay-setup' : '(tabs)') : undefined}>
        <Stack.Screen name="pro-offer" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      {/* Where Apple Pay can be captured, its optional setup step (app/apple-pay-setup) ends the
          onboarding, after the Pro offer (or right after the reminder when there is none), the same
          way: in memory, once. Closing it turns applePayOffer off and Summary replaces it. */}
      <Stack.Protected guard={!!user && !proOffer && applePayOffer} redirectTo={user ? '(tabs)' : undefined}>
        <Stack.Screen name="apple-pay-setup" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!user} redirectTo={proOffer ? 'pro-offer' : applePayOffer ? 'apple-pay-setup' : undefined}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
      {/* Sign in / sign up, opened from Settings and from the welcome screen; and "Guarda tu cuenta"
          (auth/save) for Pro bought without an account */}
      <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
    </Stack>
  )
}

function Shell() {
  const insets = useSafeAreaInsets()
  // Fills an iPad's or an open Duo's screen, turning with it; a phone stays upright
  useLargeScreenRotation()
  const ready = useAppReady()
  const [splashDone, setSplashDone] = useState(false)
  const finishSplash = useCallback(() => setSplashDone(true), [])
  const colors = useColors()
  const navigationTheme = useNavigationTheme()
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <BottomSheetModalProvider>
        <ThemeProvider value={navigationTheme}>
          <StatusBar style={colors.scheme === 'light' ? 'dark' : 'light'} />
          <RootStack />
        </ThemeProvider>
        <Toast topOffset={insets.top + 4} config={toastConfig} />
        <KeyboardDoneHost />
      </BottomSheetModalProvider>
      {/* Face ID / Touch ID lock and the app switcher's cover (services/appLock) */}
      <AppLockHost ready={ready} splashDone={splashDone} />
      {splashDone ? null : <AnimatedSplash ready={ready} onDone={finishSplash} />}
    </GestureHandlerRootView>
  )
}

function RootLayout() {
  // Poppins is the app typeface; every weight is its own face (see theme/tokens)
  const [fontsLoaded, fontError] = useFonts(fontFaces)

  if (!fontsLoaded && !fontError) return null

  return (
    <AppThemeProvider>
    <QueryClientProvider client={queryClient}>
      <AuthContextProvider>
        <ExpensiaContextProvider>
          <SubscriptionProvider>
            <SafeAreaProvider>
              <Shell />
            </SafeAreaProvider>
          </SubscriptionProvider>
        </ExpensiaContextProvider>
      </AuthContextProvider>
    </QueryClientProvider>
    </AppThemeProvider>
  )
}

export default wrapRoot(RootLayout)
