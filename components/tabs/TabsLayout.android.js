import { useEffect, useState } from 'react'
import { Keyboard } from 'react-native'
import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useTranslation } from '@hooks/useTranslation'
import { useColors } from '@context/themeContext'
import FloatingTabBar from './FloatingTabBar'
import { TAB_BAR, TabBarInsetContext } from './tabBarInset'

/**
 * Android's tabs: Expo Router's JavaScript tabs with a bar of our own, a floating capsule in the
 * style of iOS's with the "+" beside it (FloatingTabBar). iOS keeps the native bar (TabsLayout.js).
 * Every tab stays mounted, so each keeps its filters, search, chat and scroll; Chat, when it can't
 * be shown, is only left out of the bar. Back goes from another tab to Resumen, and from Resumen
 * out of the app.
 */
export default function TabsLayout() {
  const strings = useTranslation()
  const { isLoggedIn, guest } = useAuth()
  const { canBuy } = useSubscription()
  // Same rule as the native bar (TabsLayout.js)
  const canChat = isLoggedIn || !!guest || canBuy
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardShown()

  const tabs = [
    { name: '(summary)', label: strings.appJS.summary, md: 'donut_large' },
    { name: 'transactions', label: strings.appJS.transactions, md: 'receipt_long' },
    { name: 'wallet', label: strings.appJS.wallet, md: 'account_balance_wallet' },
    canChat && { name: 'chat', label: strings.appJS.chat, image: require('../../assets/images/tab-chat.png') },
  ].filter(Boolean)

  // The bar hides while the keyboard is up, and the screens get their bottom back
  const inset = keyboard ? 0 : insets.bottom + TAB_BAR.lift + TAB_BAR.height + TAB_BAR.clearance

  return (
    <TabBarInsetContext value={inset}>
      <Tabs
        backBehavior="firstRoute"
        screenOptions={{ headerShown: false, animation: 'none', sceneStyle: { backgroundColor: colors.background } }}
        tabBar={(props) => <FloatingTabBar {...props} tabs={tabs} hidden={keyboard} newLabel={strings.mainScreen.addTransaction} />}
      >
        <Tabs.Screen name="(summary)" />
        <Tabs.Screen name="transactions" />
        <Tabs.Screen name="wallet" />
        <Tabs.Screen name="chat" options={{ href: canChat ? undefined : null }} />
        {/* The "+" is a button of the bar, not a tab: it opens /new-transaction */}
        <Tabs.Screen name="create" options={{ href: null }} />
      </Tabs>
    </TabBarInsetContext>
  )
}

function useKeyboardShown() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setShown(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setShown(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return shown
}
