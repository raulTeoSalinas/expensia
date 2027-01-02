import { router } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import { font } from '@theme/tokens'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { useColors } from '@context/themeContext'
import { NEW_TRANSACTION_IN_HEADER } from '@components/NewTransactionButton'

export default function TabsLayout() {
  const strings = useTranslation()
  const { isLoggedIn, guest } = useAuth()
  const { canBuy } = useSubscription()
  // Everyone sees the chat when it can lead somewhere; sending decides (ChatScreen): an email still
  // to verify goes to the code, no Pro to the paywall, Pro without an account to "Crea tu cuenta".
  // With nothing to buy (no store, or Pro not on sale), no session hides it as before.
  const canChat = isLoggedIn || !!guest || canBuy
  const colors = useColors()

  return (
    <NativeTabs
      // The selected tab takes the brand color (lime in dark, deep olive in light for contrast).
      // iOS 26 draws the bar's glass itself and ignores any background tint.
      tintColor={colors.tint}
      iconColor={{ default: colors.tertiaryLabel, selected: colors.tint }}
      minimizeBehavior="onScrollDown"
      labelStyle={{ ...font('500') }}
      screenListeners={{ tabPress: () => haptics.selection() }}
    >
      <NativeTabs.Trigger name="(summary)">
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.pie', selected: 'chart.pie.fill' }} md="donut_large" />
        <NativeTabs.Trigger.Label>{strings.appJS.summary}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="transactions">
        <NativeTabs.Trigger.Icon sf="list.bullet.rectangle.portrait" md="receipt_long" />
        <NativeTabs.Trigger.Label>{strings.appJS.transactions}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="wallet">
        <NativeTabs.Trigger.Icon sf={{ default: 'wallet.bifold', selected: 'wallet.bifold.fill' }} md="account_balance_wallet" />
        <NativeTabs.Trigger.Label>{strings.appJS.wallet}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="chat" hidden={!canChat}>
        {/* The brand's e as a template image, so it takes the same gray/white as the other tab icons. */}
        <NativeTabs.Trigger.Icon src={require('../../assets/images/tab-chat.png')} renderingMode="template" />
        <NativeTabs.Trigger.Label>{strings.appJS.chat}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* "+" on its own surface at the bottom right. Disabled so it never becomes the selected tab;
          the press still fires tabPress, which opens the new-transaction chooser. */}
      <NativeTabs.Trigger
        name="create"
        // On iPad the "+" is in each tab's header instead (components/NewTransactionButton)
        hidden={NEW_TRANSACTION_IN_HEADER}
        prominent
        disabled
        listeners={{
          tabPress: () => {
            haptics.medium()
            router.push('/new-transaction')
          },
        }}
      >
        {/* Brand plus kept in its own color ('original'), since the tab bar tints every other icon gray/white.
            Lime on the dark bar, olive on the light one, where lime washes out. */}
        <NativeTabs.Trigger.Icon
          src={colors.scheme === 'light' ? require('../../assets/images/tab-create-light.png') : require('../../assets/images/tab-create.png')}
          renderingMode="original"
        />
        <NativeTabs.Trigger.Label>{strings.mainScreen.addTransaction}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}
