import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import Text from '@components/Text'
import { HapticPressable, IconBadge, Panel } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { formatPlanDate, openProSheet } from '@utils/plan'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

/**
 * Home's note while the account has no backup (signed in, plans enforced, no Pro). Fixed and
 * quiet: it says where the data is and leads to Pro, nothing more.
 *   - 'paused': its data is in the cloud with no Pro to sync it (had Pro and lost it, or synced
 *     before plans were charged). "Your backup is paused", to Pro's backup sheet. With the date
 *     the server deletes it, when the server says one.
 *   - 'billing': Apple keeps retrying the payment. To the paywall, which shows the plan with
 *     "Manage subscription" instead of selling it again.
 *   - 'local': nothing in the cloud. No "paused": its data has only ever been on this iPhone.
 * The button shows only where it leads somewhere useful: "See Pro" when Pro can be bought here,
 * "Review" when the store can manage the subscription. Otherwise the note stays, without it.
 */
export default function BackupNotice() {
  const colors = useColors()
  const t = useTranslation().subscription.backup
  const lang = useLanguage()
  const { backup, backupDeleteAt, canBuy, canManage } = useSubscription()
  if (!backup) return null
  const actionable = backup === 'billing' ? canManage : canBuy
  const copy = t[backup]
  const keptUntil = backupDeleteAt ? formatPlanDate(backupDeleteAt, lang) : ''
  const body = keptUntil ? `${copy.body} ${t.keptUntil(keptUntil)}` : copy.body
  const open = () => (backup === 'billing' ? router.push({ pathname: '/paywall', params: { source: 'sync' } }) : openProSheet('sync'))
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.l}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <IconBadge
            icon={backup === 'local' ? 'iphone' : 'pause.circle.fill'}
            md={backup === 'local' ? 'smartphone' : 'pause_circle'}
            color={backup === 'local' ? colors.highlight : colors.warning}
            size={36}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="subhead" weight="bold">
              {copy.title}
            </Text>
            <Text variant="footnote" color="secondaryLabel">
              {body}
            </Text>
          </View>
          {actionable ? (
            <HapticPressable
              haptic="light"
              pressScale={0.95}
              onPress={open}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${copy.action}. ${copy.title}`}
              style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
            >
              <Text variant="footnote" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
                {copy.action}
              </Text>
            </HapticPressable>
          ) : null}
        </View>
      </Panel>
    </Animated.View>
  )
}
