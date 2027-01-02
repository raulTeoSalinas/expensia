import { Text as RNText, StyleSheet } from 'react-native'
import { colors } from '@theme/colors'
import { useColors } from '@context/themeContext'
import { font, type } from '@theme/tokens'

// Legacy size keys still used across the app
const FONT_SIZES = {
  xs: 11,
  s: 13,
  m: 15,
  l: 17,
  xl: 28,
}

// Color keys → palette entries, looked up at render time so they follow the current theme
const COLOR_KEYS = {
  black: 'label',
  white: 'label',
  primary: 'label',
  light: 'secondaryLabel',
  secondary: 'income',
  accent: 'expense',
  error: 'danger',
  placeholder: 'tertiaryLabel',
  label: 'label',
  secondaryLabel: 'secondaryLabel',
  tertiaryLabel: 'tertiaryLabel',
  quaternaryLabel: 'quaternaryLabel',
  income: 'income',
  expense: 'expense',
  tint: 'tint',
  onTint: 'onTint',
  onTintSecondary: 'onTintSecondary',
  danger: 'danger',
  positive: 'positive',
}
const textColor = (key) => (key in COLOR_KEYS ? colors[COLOR_KEYS[key]] : undefined)

const FONT_WEIGHT = {
  normal: '400',
  medium: '500',
  bold: '600',
  heavy: '700',
}

/** @param {{ size?: string, color?: string, weight?: string }} p */
export const resolveTextTypography = ({ size = 'm', color = 'label', weight = 'normal' } = {}) => ({
  fontSize: FONT_SIZES[size] ?? FONT_SIZES.m,
  color: textColor(color) ?? colors.label,
  fontWeight: FONT_WEIGHT[weight] ?? FONT_WEIGHT.normal,
})

// A title set tighter than about 1.2 em: Android takes the missing room out of each line's descent
// as well, and a TextView clips its drawing to its lines (padding doesn't help), so the tail of a
// "g" or "y" on the last line gets cut ("goes."). There the line gets just enough height for it.
const MIN_ANDROID_LINE = 1.2
function androidDescender(style) {
  if (process.env.EXPO_OS !== 'android') return style
  const { fontSize, lineHeight } = style
  if (!fontSize || !lineHeight || lineHeight >= fontSize * MIN_ANDROID_LINE) return style
  return { ...style, lineHeight: Math.ceil(fontSize * MIN_ANDROID_LINE) }
}

/**
 * Unified text in Poppins. Prefer `variant` (type scale from theme/tokens) for new code;
 * `size`/`weight` remain for older call sites.
 * @param {{ variant?: keyof typeof type, size?: 'xs'|'s'|'m'|'l'|'xl', color?: string, weight?: 'normal'|'medium'|'bold'|'heavy' }} props
 */
const Text = ({ variant, size = 'm', color = 'label', weight, children, style, ...rest }) => {
  useColors()
  const base = variant
    ? { ...type[variant], color: textColor(color) ?? color }
    : resolveTextTypography({ size, color, weight })
  if (variant && weight) base.fontWeight = FONT_WEIGHT[weight]

  // Map the final weight onto its Poppins face, unless the caller chose a family (e.g. Menlo)
  const flat = StyleSheet.flatten([base, style]) ?? {}
  const resolved = androidDescender(flat.fontFamily ? flat : { ...flat, ...font(flat.fontWeight), fontWeight: undefined })

  return (
    <RNText style={resolved} maxFontSizeMultiplier={1.6} {...rest}>
      {children}
    </RNText>
  )
}

export default Text
