// Spacing, radii and type scale. SF Pro (system font) for UI, SF Pro Rounded for money.
import { Easing } from 'react-native-reanimated'

export const space = {
  xxs: 2,
  xs: 4,
  s: 8,
  m: 12,
  l: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
}

// Horizontal padding for screen content
export const gutter = 20

export const radius = {
  s: 10,
  m: 14,
  l: 20,
  xl: 26,
  xxl: 32,
  capsule: 999,
}

// Expensia's typeface is Poppins (bundled in assets/fonts, OFL). RN can't synthesize weights for a
// custom family, so each weight maps to its own face; `font(weight)` gives the right fontFamily.
const POPPINS = {
  '300': 'Poppins-Light',
  '400': 'Poppins-Regular',
  '500': 'Poppins-Medium',
  '600': 'Poppins-SemiBold',
  '700': 'Poppins-Bold',
  '800': 'Poppins-Bold',
  '900': 'Poppins-Bold',
  normal: 'Poppins-Regular',
  bold: 'Poppins-Bold',
}

/** fontFamily for a numeric weight ('400', '600', …). */
export const font = (weight = '400') => ({ fontFamily: POPPINS[String(weight)] ?? POPPINS['400'] })

export const fontFaces = {
  'Poppins-Light': require('../assets/fonts/Poppins-Light.ttf'),
  'Poppins-Regular': require('../assets/fonts/Poppins-Regular.ttf'),
  'Poppins-Medium': require('../assets/fonts/Poppins-Medium.ttf'),
  'Poppins-SemiBold': require('../assets/fonts/Poppins-SemiBold.ttf'),
  'Poppins-Bold': require('../assets/fonts/Poppins-Bold.ttf'),
}

const num = { fontVariant: ['tabular-nums'] }

export const type = {
  largeTitle: { fontSize: 32, fontWeight: '600', letterSpacing: -0.6 },
  title1: { fontSize: 27, fontWeight: '600', letterSpacing: -0.5 },
  title2: { fontSize: 21, fontWeight: '600', letterSpacing: -0.3 },
  title3: { fontSize: 19, fontWeight: '600', letterSpacing: -0.2 },
  headline: { fontSize: 16, fontWeight: '600', letterSpacing: -0.1 },
  body: { fontSize: 16, fontWeight: '400', letterSpacing: -0.1 },
  callout: { fontSize: 15, fontWeight: '400', letterSpacing: -0.1 },
  subhead: { fontSize: 14, fontWeight: '400', letterSpacing: 0 },
  footnote: { fontSize: 12.5, fontWeight: '400', letterSpacing: 0 },
  caption: { fontSize: 11.5, fontWeight: '400', letterSpacing: 0.1 },
  caption2: { fontSize: 10.5, fontWeight: '500', letterSpacing: 0.2 },
  // Money
  display: { fontSize: 42, fontWeight: '600', letterSpacing: -1.2, ...num },
  amountL: { fontSize: 27, fontWeight: '600', letterSpacing: -0.6, ...num },
  amount: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2, ...num },
  amountS: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.1, ...num },
}

export const motion = {
  // Timing presets for press feedback. No springs: nothing in the app overshoots or bounces.
  pressIn: { duration: 90, easing: Easing.out(Easing.quad) },
  pressOut: { duration: 160, easing: Easing.out(Easing.cubic) },
}
