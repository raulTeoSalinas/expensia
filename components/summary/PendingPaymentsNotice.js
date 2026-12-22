import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import Text from '@components/Text'
import { HapticPressable, Icon, IconBadge, Panel } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { usePendingPayments } from '@hooks/queries'
import { openPendingPayment } from '../../services/applePayCapture'
import { space } from '@theme/tokens'

/** "1 pago por completar": Apple Pay payments that came in without an account or a category. */
export default function PendingPaymentsNotice() {
  const colors = useColors()
  const t = useTranslation().applePay
  const { data: pending = [] } = usePendingPayments()
  if (!pending.length) return null
  const one = pending.length === 1
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.l}>
        <HapticPressable
          haptic="light"
          pressScale={0.98}
          onPress={() => (one ? openPendingPayment(pending[0]) : router.push('/pending'))}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
        >
          <IconBadge icon="creditcard.fill" md="credit_card" color={colors.tint} size={36} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="headline">{one ? t.noticeOne : t.noticeMany.replace('{n}', pending.length)}</Text>
            <Text variant="footnote" color="secondaryLabel" numberOfLines={2}>
              {one ? t.noticeSub : t.noticeSubMany}
            </Text>
          </View>
          <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="bold" />
        </HapticPressable>
      </Panel>
    </Animated.View>
  )
}
