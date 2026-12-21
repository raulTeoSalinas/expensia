import { NativeTabs } from 'expo-router/native-tabs'
import { font } from '@theme/tokens'
import { useAuth } from '@context/authContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { colors } from '@theme/colors'

export default function TabsLayout() {
  const strings = useTranslation()
  const { isLoggedIn } = useAuth()

  return (
    <NativeTabs
      tintColor={colors.label}
      iconColor={{ default: colors.tertiaryLabel, selected: colors.label }}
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
      <NativeTabs.Trigger name="chat" hidden={!isLoggedIn}>
        <NativeTabs.Trigger.Icon sf={{ default: 'sparkles', selected: 'sparkles' }} md="auto_awesome" />
        <NativeTabs.Trigger.Label>{strings.appJS.chat}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
        <NativeTabs.Trigger.Label>{strings.appJS.settings}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}
