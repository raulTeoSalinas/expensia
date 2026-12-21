import Category from '@utils/category'

// Expensia identity — "Petróleo y lima":
//   Petróleo  #061B20 → the canvas and every surface
//   Lima      #C6F432 → the brand: primary actions, active states, income
//   Coral     #FF6B57 → expenses only
//   Teal      #2FA6A0 → quiet secondary accent (info, links inside content)
//   Lavanda   #A99BFF → credit cards only (their tiles); what you owe still shows in coral
// Anything filled with lime or coral carries dark text (`colors.onTint`), never white.
// Screens must read from these tokens — no hex/rgba literals elsewhere — so a palette swap is one file.

export const palette = {
  petrol950: '#04141a',
  petrol900: '#061b20',
  petrol800: '#0b252b',
  petrol700: '#123139',
  lime: '#c6f432',
  limeBright: '#d4f75e',
  limeDeep: '#a8d61a',
  limeSoft: '#dcf98a',
  teal: '#2fa6a0',
  tealSoft: '#5cc4be',
  coral: '#ff6b57',
  coralSoft: '#ff8a7a',
  coralDeep: '#e8503c',
  lavender: '#a99bff',
  lavenderSoft: '#d6ccff',
  lavenderDeep: '#8a7cf5',
  periwinkle: '#7d8bff',
  green: '#34c77b',
  amber: '#f5b842',
  red: '#ff453a',
  white: '#ffffff',
  black: '#000000',
}

export const colors = {
  // Canvas
  background: palette.petrol900,
  backgroundElevated: palette.petrol800,

  // Text
  label: '#ffffff',
  secondaryLabel: 'rgba(230, 242, 240, 0.62)',
  tertiaryLabel: 'rgba(230, 242, 240, 0.36)',
  quaternaryLabel: 'rgba(230, 242, 240, 0.18)',

  // Text/icons drawn on top of a lime or coral fill
  onTint: '#0f1a00',
  onTintSecondary: 'rgba(15, 26, 0, 0.62)',

  // Surfaces used when liquid glass is unavailable (and for inputs/rows on glass)
  surface: 'rgba(255, 255, 255, 0.055)',
  surfaceStrong: 'rgba(255, 255, 255, 0.09)',
  surfacePressed: 'rgba(255, 255, 255, 0.13)',
  surfaceSolid: palette.petrol800,
  separator: 'rgba(255, 255, 255, 0.08)',
  border: 'rgba(255, 255, 255, 0.10)',
  sheetTint: 'rgba(6, 27, 32, 0.6)',

  // Brand / semantic
  tint: palette.lime,
  tintGlow: 'rgba(198, 244, 50, 0.28)',
  tintWash: 'rgba(198, 244, 50, 0.08)',
  accent: palette.teal,
  income: palette.lime,
  incomeStrong: palette.limeDeep,
  expense: palette.coralSoft,
  expenseStrong: palette.coral,
  expenseGlow: 'rgba(255, 107, 87, 0.32)',
  highlight: palette.tealSoft,
  positive: palette.green,
  warning: palette.amber,
  danger: palette.red,

  // Hero (net worth) card
  heroText: '#ffffff',
  heroTextSecondary: 'rgba(230, 242, 240, 0.66)',
  heroChip: 'rgba(255, 255, 255, 0.06)',
  heroNegative: palette.coralSoft,

  overlay: 'rgba(0, 0, 0, 0.6)',
  floatShadow: '0 12px 28px rgba(0, 0, 0, 0.38)',
}

// Deep petrol with a faint teal light from the top so glass has something to refract.
export const backgroundGradient = `
  radial-gradient(ellipse at 50% -10%, rgba(47, 166, 160, 0.16) 0%, rgba(47, 166, 160, 0) 55%),
  linear-gradient(to bottom, #08232a 0%, #061b20 55%)
`

// Pinned footers: content scrolling underneath fades into the canvas before it reaches the buttons.
export const footerFade = 'linear-gradient(to bottom, rgba(6, 27, 32, 0) 0%, rgba(6, 27, 32, 0.85) 16%, #061b20 30%, #061b20 100%)'

// Same-hue sheens (light → slightly deeper), never hue-shifting.
export const brandGradient = 'linear-gradient(170deg, #d4f75e 0%, #c6f432 100%)'
export const incomeGradient = brandGradient
export const expenseGradient = 'linear-gradient(170deg, #ff8070 0%, #ff6b57 100%)'
// Quiet surface tile for secondary feature blocks (e.g. the ExpensIA entry point)
export const tileGradient = 'linear-gradient(170deg, #123139 0%, #0b252b 100%)'

// Category charts: one hue family per type, stepping in lightness so neighbours stay distinct
export const expenseSpectrum = ['#ff6b57', '#ff8a7a', '#ffab9f', '#ffcdc6', '#e8503c', '#c23d2c', '#9a2e20', '#f0806f']
export const incomeSpectrum = ['#c6f432', '#d4f75e', '#e2fa96', '#a8d61a', '#2fa6a0', '#5cc4be', '#8a9f14', '#9fdcd8']

// One color per onboarding account, like the welcome pie: lime/teal family for money you have,
// lavender family for credit cards. Cards stay off coral so their tiles don't read as errors or
// expenses; the amount owed carries the coral. Stable per account id so colors don't shuffle on delete.
export const accountSpectrum = [incomeSpectrum[0], incomeSpectrum[4], incomeSpectrum[2], incomeSpectrum[5], incomeSpectrum[3], incomeSpectrum[7]]
export const creditSpectrum = [palette.lavender, palette.periwinkle, palette.lavenderSoft, palette.lavenderDeep, '#bfb3ff', '#b294f5']

/** Each account keeps one color everywhere: its icon tile, its slice of split bars. */
export const accountColor = (account) => {
  const ramp = account.isCC ? creditSpectrum : accountSpectrum
  return ramp[(Math.max(Number(account.id) || 1, 1) - 1) % ramp.length]
}

/**
 * Colors for a whole list of saved accounts (ids are UUIDs there): liquid accounts and cards each
 * walk their own ramp in list order, so neighbours never share a color until a ramp runs out.
 */
export const accountColorMap = (accounts) => {
  const map = new Map()
  let liquid = 0
  let cards = 0
  for (const a of accounts) {
    map.set(a.id, a.isCC ? creditSpectrum[cards++ % creditSpectrum.length] : accountSpectrum[liquid++ % accountSpectrum.length])
  }
  return map
}

/** Dark ink on light fills, white on dark ones: whichever contrasts more with the fill. */
export function inkOn(hex) {
  const lin = (c) => {
    const v = parseInt(c, 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const h = String(hex).replace('#', '')
  const l = 0.2126 * lin(h.slice(0, 2)) + 0.7152 * lin(h.slice(2, 4)) + 0.0722 * lin(h.slice(4, 6))
  return (l + 0.05) / 0.058 >= 1.05 / (l + 0.05) ? colors.onTint : colors.label
}

/**
 * A category keeps one fill wherever it's shown: built-in categories walk their type's ramp in
 * list order (so neighbours differ); custom ones are hashed from their id.
 */
export const categoryColor = (category) => {
  const ramp = category?.type === 'i' ? incomeSpectrum : expenseSpectrum
  const id = category?.id
  if (!category?.isCustom) {
    const builtIn = Category.filter((c) => c.type === (category?.type === 'i' ? 'i' : 'e'))
    const i = builtIn.findIndex((c) => c.id === id)
    if (i >= 0) return ramp[i % ramp.length]
    if (Number.isFinite(Number(id))) return ramp[(Math.max(Number(id), 1) - 1) % ramp.length]
  }
  let hash = 0
  for (const ch of String(id ?? '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return ramp[hash % ramp.length]
}

// National flag colors (language picker)
export const flagColors = {
  mxGreen: '#006847',
  mxWhite: '#ffffff',
  mxRed: '#ce1126',
  mxEmblem: '#8c6a3f',
  usRed: '#b22234',
  usWhite: '#ffffff',
  usBlue: '#3c3b6e',
}

export default colors
