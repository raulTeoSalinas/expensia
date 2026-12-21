import { Text as RNText, StyleSheet } from 'react-native'
import { colors } from '@theme/colors'
import { font, type } from '@theme/tokens'

// Legacy size keys still used across the app
const FONT_SIZES = {
  xs: 11,
  s: 13,
  m: 15,
  l: 17,
  xl: 28,
}

// Legacy color keys, re-mapped for the dark theme
const TEXT_COLORS = {
  black: colors.label,
  white: colors.label,
  primary: colors.label,
  light: colors.secondaryLabel,
  secondary: colors.income,
  accent: colors.expense,
  error: colors.danger,
  placeholder: colors.tertiaryLabel,
  // New semantic keys
  label: colors.label,
  secondaryLabel: colors.secondaryLabel,
  tertiaryLabel: colors.tertiaryLabel,
  quaternaryLabel: colors.quaternaryLabel,
  income: colors.income,
  expense: colors.expense,
  tint: colors.tint,
  onTint: colors.onTint,
  onTintSecondary: colors.onTintSecondary,
  danger: colors.danger,
  positive: colors.positive,
}

const FONT_WEIGHT = {
  normal: '400',
  medium: '500',
  bold: '600',
  heavy: '700',
}

/** @param {{ size?: string, color?: string, weight?: string }} p */
export const resolveTextTypography = ({ size = 'm', color = 'label', weight = 'normal' } = {}) => ({
  fontSize: FONT_SIZES[size] ?? FONT_SIZES.m,
  color: TEXT_COLORS[color] ?? colors.label,
  fontWeight: FONT_WEIGHT[weight] ?? FONT_WEIGHT.normal,
})

/**
 * Unified text in Poppins. Prefer `variant` (type scale from theme/tokens) for new code;
 * `size`/`weight` remain for older call sites.
 * @param {{ variant?: keyof typeof type, size?: 'xs'|'s'|'m'|'l'|'xl', color?: string, weight?: 'normal'|'medium'|'bold'|'heavy' }} props
 */
const Text = ({ variant, size = 'm', color = 'label', weight, children, style, ...rest }) => {
  const base = variant
    ? { ...type[variant], color: TEXT_COLORS[color] ?? color }
    : resolveTextTypography({ size, color, weight })
  if (variant && weight) base.fontWeight = FONT_WEIGHT[weight]

  // Map the final weight onto its Poppins face, unless the caller chose a family (e.g. Menlo)
  const flat = StyleSheet.flatten([base, style]) ?? {}
  const resolved = flat.fontFamily ? flat : { ...flat, ...font(flat.fontWeight), fontWeight: undefined }

  return (
    <RNText style={resolved} maxFontSizeMultiplier={1.6} {...rest}>
      {children}
    </RNText>
  )
}

export default Text
