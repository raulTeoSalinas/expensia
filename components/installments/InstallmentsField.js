import { useRef } from 'react'
import { TextInput, View } from 'react-native'
import Text from '@components/Text'
import { HapticPressable, Toggle, formatAmountInput, formatMoney, parseAmountInput } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { INSTALLMENT_CHOICES, baseInstallment, firstStatement, interestOf } from '@utils/installments'
import { font, space } from '@theme/tokens'
import PlanTag from './PlanTag'

// The months a draft plan has: a chip's, or what "Otro" holds (0 while it's empty or not a number)
export const draftMonths = ({ months, other, otherText }) => (other ? parseInt(otherText, 10) || 0 : months)

// The monthly payment of a draft: the one typed, else the automatic one
export function draftMonthly(price, n, monthlyText) {
  const typed = monthlyText ? parseAmountInput(monthlyText) : null
  return typed || (n >= 2 && price > 0 ? baseInstallment(price, n) : 0)
}

function MonthChip({ label, selected, onPress, a11y }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="selection"
      pressScale={0.94}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ selected }}
      style={{
        flexGrow: 1,
        minWidth: 44,
        height: 40,
        paddingHorizontal: space.s,
        borderRadius: 12,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: selected ? colors.tintFill : colors.surfaceStrong,
      }}
    >
      <Text variant="callout" weight={selected ? 'bold' : 'semibold'} style={{ color: selected ? colors.onTint : colors.label }}>{label}</Text>
    </HapticPressable>
  )
}

/**
 * The form's "A meses" field, for an expense on a credit card. The purchase still counts for its
 * full price; this sets how many months it's paid in and the monthly payment. The payment starts
 * as price ÷ months (interest-free, "12 MSI"); typing a higher one makes it a plan with interest
 * ("12 meses") and says how much more it costs.
 * draft: { on, months, other, otherText, monthlyText }; onChange(patch).
 * price: the amount typed; date: the purchase's day; cutoffDay: the card's (null: asked on save).
 * keptWithoutCutoff: the row's own plan, unchanged, on a card without a cutoff day: saved as it
 * is, so nothing is said about statements or asking for the day.
 */
export default function InstallmentsField({ index, draft, onChange, price, date, cutoffDay, keptWithoutCutoff = false, error }) {
  const colors = useColors()
  const t = useTranslation().installments
  const otherRef = useRef(null)
  const n = draftMonths(draft)
  const valid = n >= 2 && price > 0
  const base = valid ? baseInstallment(price, n) : 0
  const typed = draft.monthlyText ? parseAmountInput(draft.monthlyText) : null
  const interest = valid && typed ? interestOf(price, n, typed) : 0
  const withInterest = interest > 0

  const info = !valid
    ? null
    : withInterest
      ? t.infoInterest(formatMoney(typed * n), formatMoney(interest))
      : cutoffDay
        ? t.infoNoInterest(firstStatement(date, cutoffDay))
        : keptWithoutCutoff
          ? null
          : t.infoNoCutoff

  return (
    <View style={{ gap: space.m, paddingVertical: space.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 1.4, fontVariant: ['tabular-nums'] }}>
          {String(index).padStart(2, '0')}
        </Text>
        <Text variant="caption2" color="secondaryLabel" style={{ flex: 1, letterSpacing: 1.6, textTransform: 'uppercase' }}>
          {t.toggle}
        </Text>
        <Toggle value={draft.on} onValueChange={(on) => onChange({ on })} accessibilityLabel={t.toggle} />
      </View>

      {draft.on ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
            {INSTALLMENT_CHOICES.map((m) => (
              <MonthChip key={m} label={String(m)} a11y={`${m} ${t.monthsUnit}`} selected={!draft.other && draft.months === m} onPress={() => onChange({ months: m, other: false })} />
            ))}
            {draft.other ? (
              <View style={{ flexGrow: 1, minWidth: 64, height: 40, borderRadius: 12, borderCurve: 'continuous', backgroundColor: colors.tintFill, justifyContent: 'center' }}>
                <TextInput
                  ref={otherRef}
                  value={draft.otherText}
                  onChangeText={(v) => onChange({ otherText: v.replace(/\D/g, '').slice(0, 2) })}
                  placeholder={t.otherPlaceholder}
                  placeholderTextColor={colors.onTint}
                  keyboardType="number-pad"
                  autoFocus
                  selectionColor={colors.onTint}
                  accessibilityLabel={`${t.other}, ${t.monthsUnit}`}
                  style={{ color: colors.onTint, fontSize: 16, textAlign: 'center', padding: 0, ...font('700') }}
                />
              </View>
            ) : (
              <MonthChip label={t.other} selected={false} onPress={() => onChange({ other: true })} />
            )}
          </View>

          {valid ? (
            <View style={{ gap: space.xs }}>
              <Text variant="footnote" color="secondaryLabel">{t.monthlyLabel}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <Text variant="title2" weight="medium">$</Text>
                <TextInput
                  value={draft.monthlyText}
                  onChangeText={(v) => {
                    const next = formatAmountInput(v)
                    if (next !== null) onChange({ monthlyText: next })
                  }}
                  placeholder={formatAmountInput(base.toFixed(2).replace(/\.00$/, '')) ?? ''}
                  placeholderTextColor={colors.label}
                  keyboardType="decimal-pad"
                  selectionColor={colors.tint}
                  accessibilityLabel={t.monthlyA11y}
                  style={{ color: colors.label, fontSize: 22, padding: 0, minWidth: 60, ...font('500') }}
                />
                <Text variant="title3" color="secondaryLabel" style={{ flex: 1 }}>× {n}</Text>
                <PlanTag months={n} withInterest={withInterest} size="m" />
              </View>
            </View>
          ) : null}

          {error ? (
            <Text variant="footnote" color="danger">{error}</Text>
          ) : info ? (
            // With interest it reads in the text color (amber text would be too faint on the light theme): the amber tag marks it
            <Text variant="footnote" weight={withInterest ? 'medium' : undefined} color={withInterest ? 'label' : 'secondaryLabel'}>{info}</Text>
          ) : null}
        </>
      ) : null}
    </View>
  )
}
