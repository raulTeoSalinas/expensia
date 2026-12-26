import { use } from 'react'
import { View } from 'react-native'
import Text from '@components/Text'
import { HapticPressable, MASK, formatMoney } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { radius, space } from '@theme/tokens'

/** Money in a sentence, hidden like every amount while privacy is on */
export function useMoneyText() {
  const { user } = use(ExpensiaContext)
  return (n) => (user?.isPrivacyEnabled ? MASK : formatMoney(n))
}

/**
 * The plan's progress: one bar per payment, paid ones in lavender. Past 24 payments the bars would
 * be slivers, so it's one continuous bar.
 */
export function PlanBars({ paid, months, height = 8 }) {
  const colors = useColors()
  if (months > 24) {
    return (
      <View style={{ height, borderRadius: height / 2, backgroundColor: colors.surfaceStrong, overflow: 'hidden' }}>
        <View style={{ width: `${(paid / months) * 100}%`, height, backgroundColor: colors.planBar }} />
      </View>
    )
  }
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: months }, (_, i) => (
        <View key={i} style={{ flex: 1, height, borderRadius: height / 2, backgroundColor: i < paid ? colors.planBar : colors.surfaceStrong }} />
      ))}
    </View>
  )
}

/**
 * The detail of a purchase a meses: its plan, how many are paid and what's left, the next
 * statement, "Liquidar antes de tiempo" (or its undo) and the card's cutoff day, which opens the
 * cutoff sheet. summary: utils/installments planSummary of the saved row.
 */
export default function PlanCard({ summary, cardName, cutoffDay, onSettle, onUndoSettle, onEditCutoff }) {
  const colors = useColors()
  const t = useTranslation().installments
  const money = useMoneyText()
  const { months, monthly, paid, remaining, withInterest, interest, settled, settledAt, next, last } = summary

  return (
    <View
      style={{
        gap: space.m,
        padding: space.l,
        borderRadius: radius.xl,
        borderCurve: 'continuous',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <Text variant="headline" style={{ flex: 1 }}>{t.planTitle(months, withInterest)}</Text>
        <Text variant="headline">{money(monthly)}</Text>
        <Text variant="footnote" color="secondaryLabel">{t.perMonthUnit}</Text>
      </View>
      <PlanBars paid={paid} months={months} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.m }}>
        <Text variant="subhead" weight="medium">{t.progress(paid, months)}</Text>
        <Text variant="subhead" weight="medium">{settled ? t.settledOn(settledAt) : remaining > 0 ? t.left(money(remaining)) : t.allPaid}</Text>
      </View>
      {next ? <Text variant="footnote" color="secondaryLabel">{t.next(next, last)}</Text> : null}
      {withInterest ? <Text variant="footnote" color="secondaryLabel">{t.interestPaid(money(interest))}</Text> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m, flexWrap: 'wrap' }}>
        {settled || remaining > 0 ? (
          <HapticPressable
            haptic="light"
            pressScale={0.96}
            onPress={settled ? onUndoSettle : onSettle}
            accessibilityRole="button"
            style={{ paddingHorizontal: space.l, height: 36, justifyContent: 'center', borderRadius: 18, borderCurve: 'continuous', backgroundColor: settled ? colors.surfaceStrong : colors.planFill }}
          >
            <Text variant="subhead" weight="bold" style={{ color: settled ? colors.label : colors.onTint }}>{settled ? t.undoSettle : t.settle}</Text>
          </HapticPressable>
        ) : <View />}
        <HapticPressable haptic="light" onPress={onEditCutoff} accessibilityRole="button" hitSlop={8}>
          <Text variant="footnote" color="secondaryLabel" style={{ textDecorationLine: 'underline' }}>{t.cutoffOf(cardName, cutoffDay)}</Text>
        </HapticPressable>
      </View>
    </View>
  )
}
