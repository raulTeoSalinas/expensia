import { use } from 'react'
import Text from '@components/Text'
import formatNumberWithCommas from '@utils/formatNumberWithCommas'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'

export const MASK = '••••••'

/** "$1,234.50" / "-$1,234.50"; `signed` adds "+" to positives. */
export function formatMoney(amount, { signed = false } = {}) {
  const n = Number(amount) || 0
  const sign = n < 0 ? '-' : signed && n > 0 ? '+' : ''
  return `${sign}$${formatNumberWithCommas(Math.abs(n))}`
}

/**
 * Large amount whose cents sit smaller and dimmer, so the whole-number part carries the read.
 * @param {{ amount: number, size?: number, color?: string, centsColor?: string }} props
 */
export function MoneyHero({ amount, size = 40, color: colorProp, centsColor: centsColorProp, style }) {
  const colors = useColors()
  const color = colorProp ?? colors.label
  const centsColor = centsColorProp ?? colors.tertiaryLabel
  const { user } = use(ExpensiaContext)
  const text = user?.isPrivacyEnabled ? MASK : formatMoney(amount)
  const dot = text.lastIndexOf('.')
  const whole = dot === -1 ? text : text.slice(0, dot)
  const cents = dot === -1 ? '' : text.slice(dot)
  return (
    <Text variant="display" style={[{ fontSize: size, color }, style]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
      {whole}
      {cents ? (
        <Text variant="display" style={{ fontSize: Math.round(size * 0.5), color: centsColor, letterSpacing: 0 }}>
          {cents}
        </Text>
      ) : null}
    </Text>
  )
}

/**
 * Amount text in SF Rounded with tabular digits; respects privacy mode.
 * @param {{ amount: number, variant?: 'display'|'amountL'|'amount'|'amountS', tone?: 'auto'|'income'|'expense'|'label'|'secondary', signed?: boolean, color?: string }} props
 */
export default function Money({ amount, variant = 'amount', tone = 'label', signed = false, color, style, ...rest }) {
  const colors = useColors()
  const { user } = use(ExpensiaContext)
  const hidden = !!user?.isPrivacyEnabled
  const n = Number(amount) || 0

  const toneColor =
    color ??
    {
      auto: n < 0 ? colors.expense : colors.label,
      income: colors.income,
      expense: colors.expense,
      label: colors.label,
      secondary: colors.secondaryLabel,
    }[tone]

  return (
    <Text variant={variant} style={[{ color: toneColor }, style]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} {...rest}>
      {hidden ? MASK : formatMoney(n, { signed })}
    </Text>
  )
}
