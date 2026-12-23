import { View } from 'react-native'
import { router } from 'expo-router'
import Text from '@components/Text'
import { Button, HapticPressable, Icon } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { openProSheet } from '@utils/plan'
import { space } from '@theme/tokens'

/**
 * What shows where accounts would be when this iPhone has none: a first sign-in without Pro
 * (the cloud is locked, so nothing comes down) or a fresh start. Everything still works on the
 * device, so it says so and lets the first account be added.
 *   - `onCreate`: a "Create account" button (the picker has no add rows of its own).
 *   - With the backup paused, a quiet note says the cloud's accounts come back with Pro, so the
 *     person knows they were not lost, and that one made here stays apart from them (sync does
 *     not merge accounts by name: a new "Banco" would sit next to the cloud's "Banco").
 */
export default function NoAccounts({ onCreate }) {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.walletScreen
  const { backup } = useSubscription()
  const cloudLocked = backup === 'paused' || backup === 'billing'
  const openPro = () => (backup === 'billing' ? router.push({ pathname: '/paywall', params: { source: 'sync' } }) : openProSheet('sync'))

  return (
    <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.xl }}>
      <Icon name="wallet.bifold" md="account_balance_wallet" size={44} color={colors.tertiaryLabel} weight="light" />
      <View style={{ alignItems: 'center', gap: space.xs }}>
        <Text variant="headline" style={{ textAlign: 'center' }}>{t.emptyAccounts}</Text>
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{t.emptyAccountsHint}</Text>
      </View>
      {onCreate ? <Button title={t.emptyAccountsCreate} icon="plus" iconMd="add" size="m" fullWidth={false} style={{ alignSelf: 'center' }} onPress={onCreate} /> : null}
      {cloudLocked ? (
        <View style={{ alignItems: 'center', gap: space.xs, paddingHorizontal: space.m }}>
          <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center' }}>
            {t.emptyAccountsCloud} {t.emptyAccountsSeparate}
          </Text>
          <HapticPressable haptic="light" hitSlop={10} onPress={openPro} accessibilityRole="button" accessibilityLabel={`${t.emptyAccountsPro}. ${t.emptyAccountsCloud}`}>
            <Text variant="footnote" weight="bold" style={{ color: colors.tint }}>{t.emptyAccountsPro}</Text>
          </HapticPressable>
        </View>
      ) : null}
    </View>
  )
}
