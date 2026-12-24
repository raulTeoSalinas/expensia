import { View } from 'react-native'
import Animated, { Easing, FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated'
import Text from '@components/Text'
import { Glass, HapticPressable, Icon } from '@components/ui'
import { formatMoney } from '@components/ui/Money'
import { useColors } from '@context/themeContext'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'
import { savable } from '../../services/chatBatch'

const rise = FadeInDown.delay(120).duration(240).easing(Easing.out(Easing.cubic))

/**
 * A batch of drafts under its message: "Encontré 12 movimientos · $8,430" and Revisar, which opens
 * the review sheet. Once saved: "Guardados 11 de 12". `status`: pending, confirmed, cancelled or
 * replaced (as a single draft's). `savedCount`: rows saved so far, also from the sheet's forms.
 */
export default function BatchCard({ drafts, status, savedCount, busy, t, td, onReview, onCancel }) {
  const colors = useColors()
  const rows = savable(drafts)
  // What was spent (a ticket, a statement); only incomes, what came in. A net of both reads as
  // neither, so a mix shows its expenses and the sheet shows the rest.
  const sum = (type) => rows.filter((d) => (d.transaction?.type === 'i') === (type === 'i')).reduce((s, d) => s + (Number(d.transaction?.amount) || 0), 0)
  const spent = sum('e')
  const money = formatMoney(spent > 0 ? spent : sum('i'))
  const pending = status === 'pending'
  const done = status === 'confirmed'
  const fill = colors.tintFill

  return (
    <Animated.View entering={rise} layout={LinearTransition.duration(200)}>
      <Glass radius={radius.l} style={{ paddingVertical: space.m, paddingHorizontal: 14, gap: space.m }}>
        <View accessible style={{ gap: 4, opacity: pending ? 1 : 0.6 }}>
          <Text variant="headline">{t.summary(rows.length, money)}</Text>
          {pending && savedCount ? (
            <Text variant="footnote" color="secondaryLabel">
              {t.savedSoFar(savedCount)}
            </Text>
          ) : null}
        </View>
        {pending ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <HapticPressable
              haptic="light"
              pressScale={0.95}
              disabled={busy}
              onPress={onReview}
              hitSlop={6}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, borderCurve: 'continuous', backgroundColor: fill }}
            >
              <Text variant="footnote" weight="bold" style={{ color: inkOn(fill) }}>
                {t.review}
              </Text>
              <Icon name="chevron.right" md="chevron_right" size={10} color={inkOn(fill)} weight="bold" />
            </HapticPressable>
            <HapticPressable haptic="none" disabled={busy} onPress={onCancel} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 8 }}>
              <Text variant="footnote" weight="bold" color="secondaryLabel">
                {td.cancel}
              </Text>
            </HapticPressable>
          </View>
        ) : (
          <Animated.View entering={FadeIn.duration(200)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon
              name={done ? 'checkmark.circle.fill' : 'xmark.circle'}
              md={done ? 'check_circle' : 'cancel'}
              size={14}
              color={done ? colors.positive : colors.tertiaryLabel}
            />
            <Text variant="footnote" weight={done ? 'bold' : undefined} color={done ? undefined : 'secondaryLabel'} style={done ? { color: colors.positive } : undefined}>
              {done ? t.savedOf(savedCount, rows.length) : status === 'replaced' ? td.replaced : td.cancelled}
            </Text>
          </Animated.View>
        )}
      </Glass>
    </Animated.View>
  )
}
