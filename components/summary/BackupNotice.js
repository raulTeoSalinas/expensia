import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import Text from '@components/Text'
import { HapticPressable, IconBadge, Panel } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { openProSheet } from '@utils/plan'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

/**
 * Home's note while the account has no backup (signed in, plans enforced, no Pro). Fixed and
 * quiet: it says where the data is and leads to Pro, nothing more.
 *   - 'paused': had Pro and lost it. "Your backup is paused", to Pro's backup sheet.
 *   - 'billing': Apple keeps retrying the payment. To the paywall, which shows the plan with
 *     "Manage subscription" instead of selling it again.
 *   - 'local': never had Pro. No "paused": its data has only ever been on this iPhone.
 */
export default function BackupNotice() {
  const colors = useColors()
  const t = useTranslation().subscription.backup
  const { backup } = useSubscription()
  if (!backup) return null
  const copy = t[backup]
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
              {copy.body}
            </Text>
          </View>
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
        </View>
      </Panel>
    </Animated.View>
  )
}
