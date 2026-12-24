import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import Text from '@components/Text'
import { HapticPressable, Icon, IconBadge, Panel } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { guestNoticeHidden, hideGuestNotice } from '@utils/saveAccount'
import { hasPro } from '../../services/subscriptionService'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

/**
 * Pay first, account later: Home's quiet note while Pro is on an invisible account. Its data is
 * only on this iPhone; "Crear cuenta" opens "Guarda tu cuenta". The X hides it for a week.
 */
export default function GuestNotice() {
  const colors = useColors()
  const t = useTranslation().guest.notice
  const { isGuest, subscription } = useSubscription()
  // null while reading: a hidden note never flashes
  const [hidden, setHidden] = useState(null)
  useEffect(() => {
    if (!isGuest) return
    let live = true
    void guestNoticeHidden().then((v) => live && setHidden(v))
    return () => {
      live = false
    }
  }, [isGuest])

  if (!isGuest || !hasPro(subscription) || hidden !== false) return null
  const hide = () => {
    setHidden(true)
    void hideGuestNotice()
  }
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.l}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
          <IconBadge icon="iphone" md="smartphone" color={colors.highlight} size={36} />
          <View style={{ flex: 1, gap: space.m, alignItems: 'flex-start' }}>
            <Text variant="footnote" color="secondaryLabel">
              {t.body}
            </Text>
            <HapticPressable
              haptic="light"
              pressScale={0.95}
              onPress={() => router.push({ pathname: '/auth/save', params: { from: 'home' } })}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${t.action}. ${t.body}`}
              style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
            >
              <Text variant="footnote" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
                {t.action}
              </Text>
            </HapticPressable>
          </View>
          <HapticPressable haptic="light" onPress={hide} hitSlop={12} accessibilityRole="button" accessibilityLabel={t.hide}>
            <Icon name="xmark" md="close" size={14} color={colors.tertiaryLabel} />
          </HapticPressable>
        </View>
      </Panel>
    </Animated.View>
  )
}
