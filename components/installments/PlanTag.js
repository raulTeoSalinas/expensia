import { View } from 'react-native'
import Text from '@components/Text'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { baseInstallment, interestOf } from '@utils/installments'

/**
 * The "12 MSI" / "12 meses" capsule of a purchase a meses: lavender without interest, amber with it.
 * `size` 'm' for the form and the detail, 's' for list rows.
 */
export default function PlanTag({ months, withInterest, size = 's', style }) {
  const colors = useColors()
  const t = useTranslation().installments
  const small = size === 's'
  return (
    <View
      style={[
        {
          alignSelf: 'center',
          paddingHorizontal: small ? 6 : 9,
          paddingVertical: small ? 1 : 3,
          borderRadius: 999,
          backgroundColor: withInterest ? colors.planInterestFill : colors.planFill,
        },
        style,
      ]}
    >
      <Text variant={small ? 'caption2' : 'footnote'} weight="bold" style={{ color: colors.onTint }} numberOfLines={1}>
        {t.tag(months, withInterest)}
      </Text>
    </View>
  )
}

// A row's plan as its tag and the subtitle's "$1,000/mes" show it: { months, monthly, withInterest },
// or null without a plan. No cutoff day needed: the monthly payment doesn't depend on it.
export function rowPlan({ amount, installments, installmentAmount }) {
  const months = installments != null ? Number(installments) : 0
  if (months < 2) return null
  const price = Math.abs(Number(amount))
  const typed = installmentAmount != null ? Number(installmentAmount) : null
  const withInterest = interestOf(price, months, typed) > 0
  return { months, monthly: withInterest ? typed : baseInstallment(price, months), withInterest }
}
