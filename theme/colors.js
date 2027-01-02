import Category from '@utils/category'
import { bankOf } from '@utils/banks'

// Expensia identity — "Petróleo y lima":
//   Petróleo  #061B20 → the canvas and every surface
//   Lima      #C6F432 → the brand: primary actions, active states, income
//   Coral     #FF6B57 → expenses only
//   Teal      #2FA6A0 → quiet secondary accent (info, links inside content)
//   Lavanda   #A99BFF → credit cards (their tiles, and the chooser's "pay a card" panel); what you owe still shows in coral
// Anything filled with lime, coral or lavender carries dark text (`colors.onTint`), never white.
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

// ─── Themes ──────────────────────────────────────────────────────────────────
// Both themes share every key. Brand tokens are split by job:
//   tint / income / expense            → foreground (text, icons, strokes): readable on the canvas
//   tintFill / incomeFill / expenseFill → solid fills (buttons, pills, today's dot); always carry `onTint`
// In dark they're the same lime and coral; in light the foreground ones deepen (olive, brick) because
// lime and soft coral don't read as text on a pale canvas.

const dark = {
  scheme: 'dark',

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
  // A movement without a category: a solid neutral gray, off both the expense and the income ramps
  uncategorized: '#6e8480',
  // Compras a meses: the "12 MSI" tag and the plan's bars in the credit-card lavender, the
  // "12 meses" (with interest) tag in amber. All carry `onTint`.
  planFill: palette.lavenderSoft,
  planBar: palette.lavender,
  planInterestFill: palette.amber,
  separator: 'rgba(255, 255, 255, 0.08)',
  border: 'rgba(255, 255, 255, 0.10)',
  sheetTint: 'rgba(6, 27, 32, 0.6)',
  // Dimming layer behind full-screen choosers (drawn over a blur)
  scrim: 'rgba(4, 18, 22, 0.72)',

  // Brand / semantic
  tint: palette.lime,
  tintFill: palette.lime,
  tintGlow: 'rgba(198, 244, 50, 0.28)',
  tintWash: 'rgba(198, 244, 50, 0.08)',
  // Android's floating tab bar (components/tabs): the selected tab's pill, and the bar's shadow
  tabPill: 'rgba(198, 244, 50, 0.13)',
  barShadow: 'rgba(0, 0, 0, 0.4)',
  accent: palette.teal,
  income: palette.lime,
  incomeFill: palette.lime,
  incomeStrong: palette.limeDeep,
  expense: palette.coralSoft,
  expenseFill: palette.coralSoft,
  expenseStrong: palette.coral,
  // The "pay a card" panel of the new-transaction chooser: lavender, the credit-card color; carries `onTint`
  payFill: palette.lavender,
  expenseGlow: 'rgba(255, 107, 87, 0.32)',
  highlight: palette.tealSoft,
  positive: palette.green,
  warning: palette.amber,
  // Amber as text (a check-your-input note): readable on the canvas
  warningText: palette.amber,
  danger: palette.red,
  dangerWash: 'rgba(255, 69, 58, 0.18)',
  dangerGlass: 'rgba(255, 69, 58, 0.35)',

  // Hero (net worth) card
  heroText: '#ffffff',
  heroTextSecondary: 'rgba(230, 242, 240, 0.66)',
  heroChip: 'rgba(255, 255, 255, 0.06)',
  heroNegative: palette.coralSoft,

  // Bevelled "key" tiles (ExpensIA sources): coral lower lip, light upper edge, warm glow
  bevelLip: palette.coral,
  bevelHighlight: 'rgba(255, 255, 255, 0.5)',
  bevelGlow: 'rgba(255, 107, 87, 0.38)',
  bevelEdge: 'rgba(255, 107, 87, 0.28)',
  bevelEdgeTop: 'rgba(255, 138, 122, 0.55)',
  aiTagFill: 'rgba(255, 107, 87, 0.14)',
  // Whether the logo's e gets its outlined artwork (components/Wordmark). Not on dark, where lime pops.
  outlineMark: false,

  // Liquid "thinking" orb (components/ui/LiquidOrb): soft brand-colored blobs that swirl under a glassy shell
  orbBase: `linear-gradient(155deg, ${palette.tealSoft} 0%, ${palette.teal} 45%, ${palette.petrol700} 100%)`,
  // [center, edge] per blob: each fades to its own color at zero alpha, so overlaps stay vivid instead of muddy
  orbBlobs: [
    ['rgba(198, 244, 50, 1)', 'rgba(198, 244, 50, 0)'],
    ['rgba(92, 196, 190, 1)', 'rgba(92, 196, 190, 0)'],
    ['rgba(255, 107, 87, 0.95)', 'rgba(255, 107, 87, 0)'],
    ['rgba(240, 255, 200, 0.95)', 'rgba(240, 255, 200, 0)'],
  ],
  orbHighlight: 'rgba(255, 255, 255, 0.75)',
  orbShadeInner: 'rgba(4, 20, 26, 0.3)',
  orbRimLight: 'rgba(255, 255, 255, 0.45)',
  orbGlow: 'rgba(198, 244, 50, 0.45)',
  orbGlowActive: 'rgba(255, 107, 87, 0.5)',
  // Shadow under the mic/stop glyph so the white icon reads over lime and pale blobs
  orbGlyphShadow: 'rgba(4, 20, 26, 0.85)',
  orbGlyphHalo: ['rgba(4, 20, 26, 0.38)', 'rgba(4, 20, 26, 0)'],

  // Animated launch screen (components/AnimatedSplash): soft lights drifting behind the logo, [center, edge]
  splashLights: [
    ['rgba(47, 166, 160, 0.32)', 'rgba(47, 166, 160, 0)'],
    ['rgba(198, 244, 50, 0.2)', 'rgba(198, 244, 50, 0)'],
    ['rgba(255, 107, 87, 0.2)', 'rgba(255, 107, 87, 0)'],
  ],

  overlay: 'rgba(0, 0, 0, 0.6)',
  floatShadow: '0 12px 28px rgba(0, 0, 0, 0.38)',
  toastShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
  syncPending: 'rgba(235, 235, 245, 0.6)',

  // Deep petrol with a faint teal light from the top so glass has something to refract, plus the
  // splash's three lights held still and dimmer (teal top left, lime right, coral bottom), so the app
  // reads as the same space the launch screen opens into. Each light fades to its own color at zero
  // alpha, never to transparent black, so where they overlap they blend instead of going grey.
  canvas: `
    radial-gradient(circle 340px at 10% 18%, rgba(47, 166, 160, 0.14) 0%, rgba(47, 166, 160, 0) 70%),
    radial-gradient(circle 310px at 95% 50%, rgba(198, 244, 50, 0.09) 0%, rgba(198, 244, 50, 0) 70%),
    radial-gradient(circle 320px at 25% 95%, rgba(255, 107, 87, 0.12) 0%, rgba(255, 107, 87, 0) 70%),
    radial-gradient(ellipse at 50% -10%, rgba(47, 166, 160, 0.16) 0%, rgba(47, 166, 160, 0) 55%),
    linear-gradient(to bottom, #08232a 0%, #061b20 55%)
  `,
  // Pinned footers: content scrolling underneath fades into the canvas before it reaches the buttons.
  footerFade: 'linear-gradient(to bottom, rgba(6, 27, 32, 0) 0%, rgba(6, 27, 32, 0.85) 16%, #061b20 30%, #061b20 100%)',
  // Quiet surface tile for secondary feature blocks (e.g. the ExpensIA entry point)
  tileGradient: 'linear-gradient(170deg, #123139 0%, #0b252b 100%)',
}

// Light: a cool, faintly mint paper with petrol ink. Lime and coral stay as fills; as text they deepen.
const light = {
  ...dark,
  scheme: 'light',

  background: '#eef4f2',
  backgroundElevated: '#ffffff',

  label: palette.petrol900,
  secondaryLabel: 'rgba(6, 27, 32, 0.62)',
  tertiaryLabel: 'rgba(6, 27, 32, 0.4)',
  quaternaryLabel: 'rgba(6, 27, 32, 0.18)',

  surface: 'rgba(255, 255, 255, 0.72)',
  surfaceStrong: 'rgba(6, 27, 32, 0.06)',
  surfacePressed: 'rgba(6, 27, 32, 0.1)',
  surfaceSolid: '#ffffff',
  uncategorized: '#a2b1ad',
  separator: 'rgba(6, 27, 32, 0.09)',
  border: 'rgba(6, 27, 32, 0.08)',
  sheetTint: 'rgba(255, 255, 255, 0.6)',
  scrim: 'rgba(238, 244, 242, 0.7)',

  tint: '#5a7d00',
  tintGlow: 'rgba(140, 190, 0, 0.3)',
  tintWash: 'rgba(130, 180, 0, 0.12)',
  tabPill: 'rgba(90, 125, 0, 0.11)',
  barShadow: 'rgba(6, 27, 32, 0.15)',
  accent: '#1d8a84',
  income: '#4d7a00',
  incomeStrong: '#3d6300',
  expense: '#d6402c',
  expenseStrong: '#c23d2c',
  expenseGlow: 'rgba(214, 64, 44, 0.22)',
  highlight: '#1d8a84',
  positive: '#1f9e5c',
  warning: '#e0a127',
  warningText: '#8a5a00',
  danger: '#e0362c',
  dangerWash: 'rgba(224, 54, 44, 0.12)',
  dangerGlass: 'rgba(224, 54, 44, 0.2)',

  heroText: palette.petrol900,
  heroTextSecondary: 'rgba(6, 27, 32, 0.62)',
  heroChip: 'rgba(6, 27, 32, 0.05)',
  heroNegative: '#d6402c',

  bevelGlow: 'rgba(255, 107, 87, 0.28)',
  aiTagFill: 'rgba(255, 107, 87, 0.12)',
  // Lime washes out on the pale canvas, so the e uses assets/logo-mark-outlined.png (petrol outline)
  outlineMark: true,

  orbGlow: 'rgba(150, 200, 20, 0.45)',

  splashLights: [
    ['rgba(47, 166, 160, 0.26)', 'rgba(47, 166, 160, 0)'],
    ['rgba(198, 244, 50, 0.32)', 'rgba(198, 244, 50, 0)'],
    ['rgba(255, 107, 87, 0.2)', 'rgba(255, 107, 87, 0)'],
  ],

  overlay: 'rgba(6, 27, 32, 0.35)',
  floatShadow: '0 12px 28px rgba(6, 27, 32, 0.12)',
  toastShadow: '0 10px 30px rgba(6, 27, 32, 0.14)',
  syncPending: 'rgba(6, 27, 32, 0.45)',

  canvas: `
    radial-gradient(circle 340px at 10% 18%, rgba(47, 166, 160, 0.16) 0%, rgba(47, 166, 160, 0) 70%),
    radial-gradient(circle 310px at 95% 50%, rgba(198, 244, 50, 0.22) 0%, rgba(198, 244, 50, 0) 70%),
    radial-gradient(circle 320px at 25% 95%, rgba(255, 107, 87, 0.12) 0%, rgba(255, 107, 87, 0) 70%),
    linear-gradient(to bottom, #f5f9f7 0%, #eef4f2 55%)
  `,
  footerFade: 'linear-gradient(to bottom, rgba(238, 244, 242, 0) 0%, rgba(238, 244, 242, 0.85) 16%, #eef4f2 30%, #eef4f2 100%)',
  tileGradient: 'linear-gradient(170deg, #ffffff 0%, #f3f8f6 100%)',
}

export const themes = { dark, light }

/**
 * The live palette. Its values are swapped in place when the theme changes (context/themeContext),
 * so `colors.x` always reads the current theme at render time. Components that draw with it call
 * `useColors()` so they re-render when that happens.
 */
export const colors = { ...dark }

/** Point `colors` at a theme. Called by the theme provider before its children render. */
export function applyScheme(scheme) {
  if (colors.scheme !== scheme) Object.assign(colors, themes[scheme] ?? dark)
}

// Same-hue sheens (light → slightly deeper), never hue-shifting. Fills, so the same in both themes.
export const brandGradient = 'linear-gradient(170deg, #d4f75e 0%, #c6f432 100%)'
export const incomeGradient = brandGradient
export const expenseGradient = 'linear-gradient(170deg, #ff8070 0%, #ff6b57 100%)'

// Category charts: one hue family per type, stepping in lightness so neighbours stay distinct
export const expenseSpectrum = ['#ff6b57', '#ff8a7a', '#ffab9f', '#ffcdc6', '#e8503c', '#c23d2c', '#9a2e20', '#f0806f']
export const incomeSpectrum = ['#c6f432', '#d4f75e', '#e2fa96', '#a8d61a', '#2fa6a0', '#5cc4be', '#8a9f14', '#9fdcd8']

// One color per onboarding account, like the welcome pie: lime/teal family for money you have,
// lavender family for credit cards. Cards stay off coral so their tiles don't read as errors or
// expenses; the amount owed carries the coral. Stable per account id so colors don't shuffle on delete.
export const accountSpectrum = [incomeSpectrum[0], incomeSpectrum[4], incomeSpectrum[2], incomeSpectrum[5], incomeSpectrum[3], incomeSpectrum[7]]
export const creditSpectrum = [palette.lavender, palette.periwinkle, palette.lavenderSoft, palette.lavenderDeep, '#bfb3ff', '#b294f5']

/**
 * The colors a user can pick, one palette per kind of item, in the hues the app already gives that
 * kind: liquid accounts lime/green/teal, credit cards lavender/violet, income categories the income
 * ramp, expense categories the expense ramp. Rows store the name, never the hex, so the hues can be
 * retuned. A name means one hex everywhere; palettes may share names (liquid accounts and income
 * categories are the same family). A name outside the item's palette (a newer app's, or one left
 * from another type) is treated as automatic, like null.
 */
export const itemColors = {
  // lime / green / teal
  lime: '#c6f432',
  limeBright: '#d4f75e',
  limeSoft: '#e2fa96',
  limeDeep: '#a8d61a',
  olive: '#8a9f14',
  green: '#34c77b',
  teal: '#2fa6a0',
  tealSoft: '#5cc4be',
  tealPale: '#9fdcd8',
  tealDeep: '#1f8580',
  // lavender / violet
  lavender: '#a99bff',
  lavenderSoft: '#d6ccff',
  lavenderDeep: '#8a7cf5',
  lilac: '#bfb3ff',
  periwinkle: '#7d8bff',
  violet: '#b294f5',
  violetDeep: '#8e63e6',
  // coral / red
  coral: '#ff6b57',
  coralSoft: '#ff8a7a',
  coralDeep: '#e8503c',
  coralLight: '#f0806f',
  salmon: '#ffab9f',
  blush: '#ffcdc6',
  brick: '#c23d2c',
  maroon: '#9a2e20',
}

export const colorPalettes = {
  liquid: ['lime', 'limeSoft', 'limeDeep', 'green', 'teal', 'tealSoft', 'tealPale', 'tealDeep'],
  credit: ['lavender', 'lavenderSoft', 'lavenderDeep', 'lilac', 'periwinkle', 'violet', 'violetDeep'],
  income: ['lime', 'limeBright', 'limeSoft', 'limeDeep', 'olive', 'teal', 'tealSoft', 'tealPale'],
  expense: ['coral', 'coralSoft', 'coralLight', 'salmon', 'blush', 'coralDeep', 'brick', 'maroon'],
}

/** Which palette an item picks from: 'liquid' | 'credit' for accounts, 'income' | 'expense' for categories. */
export const accountPalette = (account) => (account?.isCC ? 'credit' : 'liquid')
export const categoryPalette = (category) => (category?.type === 'i' ? 'income' : 'expense')

/** The color name if it belongs to that palette, else null (automatic). */
export const colorInPalette = (name, kind) => (typeof name === 'string' && colorPalettes[kind]?.includes(name) ? name : null)

/** The hex of a picked color name in the given palette; null when it is automatic, unknown or another palette's. */
export const pickedColor = (name, kind) => {
  const n = colorInPalette(name, kind)
  return n ? itemColors[n] : null
}

const relLuminance = (hex) => {
  const h = String(hex).replace('#', '')
  const lin = (i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4)
}

/**
 * `top` (#RRGGBB or rgba()) painted over the opaque `bottom` (#RRGGBB), as one #RRGGBB color: the
 * solid look-alike of a translucent surface, for things that must cover what is under them.
 */
export function flattenOver(top, bottom) {
  const base = [0, 2, 4].map((i) => parseInt(String(bottom).replace('#', '').slice(i, i + 2), 16))
  const m = String(top).match(/rgba?\(([^)]+)\)/)
  const [r, g, b, a = 1] = m ? m[1].split(',').map(Number) : [...[0, 2, 4].map((i) => parseInt(String(top).replace('#', '').slice(i, i + 2), 16)), 1]
  const mix = [r, g, b].map((c, i) => Math.round(c * a + base[i] * (1 - a)))
  return `#${mix.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

/** WCAG contrast ratio between two #RRGGBB colors (1 to 21). */
export const contrastRatio = (a, b) => {
  const x = relLuminance(a)
  const y = relLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const toHsl = (hex) => {
  const h = String(hex).replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [hue / 6, s, l]
}

const fromHsl = ([h, s, l]) => {
  const k = (n) => (n + h * 12) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return `#${[0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, '0')).join('')}`
}

/**
 * The nearest color to `hex` that reaches `min` contrast on `background`: unchanged when it already
 * does, otherwise lifted (on dark) or deepened (on light) in lightness only, keeping hue and
 * saturation. Used for the edge drawn around a brand color, never to replace the brand color.
 */
export function legibleOn(hex, background, min) {
  if (contrastRatio(hex, background) >= min) return hex
  const [h, s, l] = toHsl(hex)
  const lighter = relLuminance(background) < 0.5
  for (let step = 1; step <= 40; step++) {
    const next = fromHsl([h, s, lighter ? Math.min(1, l + step * 0.025) : Math.max(0, l - step * 0.025)])
    if (contrastRatio(next, background) >= min) return next
  }
  return lighter ? '#ffffff' : '#000000'
}

// When a brand color nearly disappears on the card behind it, whatever is painted with it gets a
// thin edge. Below `below` contrast it needs one; the edge is the same hue moved just far enough to
// reach `edge`. On dark that's the near-black and navy brands (Revolut, Hey, Klar, GBM, BBVA, PayPal);
// on white cards the pale yellows and pastels (Banfeliz, Robinhood, Wise...).
const BRAND_EDGE = { dark: { below: 2, edge: 3 }, light: { below: 1.6, edge: 2.2 } }

/**
 * The edge color for something filled with `hex`, or null if it reads on its own. Measured against
 * `background`, what is actually behind it: the theme's cards unless told otherwise.
 */
export function brandEdge(hex, background = colors.surfaceSolid) {
  const t = BRAND_EDGE[colors.scheme] ?? BRAND_EDGE.dark
  if (!hex || contrastRatio(hex, background) >= t.below) return null
  return legibleOn(hex, background, t.edge)
}

/**
 * The color an account with a bank logo paints with (split bars, chart slices): its brand color
 * from the catalog, always exactly as it is; `accountEdge` gives its bars an outline. Null for
 * accounts without a bank logo.
 */
export const bankColor = (account) => bankOf(account?.icon)?.brandColor ?? null

// A logo's accent (the color that shows most besides its brand color: white for BBVA or Santander,
// yellow for Wells Fargo) outlines the account's bars when it can be seen against what is behind them.
const ACCENT_EDGE = 1.5

/**
 * The outline for an account's bars, measured against `background` (the cards by default):
 * its logo's accent if that reads there, else a shade of its brand color if the bar would sink in
 * (`brandEdge`), else null. Accounts without a bank logo get null.
 */
export const accountEdge = (account, background = colors.surfaceSolid) => {
  const bank = bankOf(account?.icon)
  if (!bank) return null
  if (bank.accent && contrastRatio(bank.accent, background) >= ACCENT_EDGE) return bank.accent
  return brandEdge(bank.brandColor, background)
}

/** Each account keeps one color everywhere: its icon tile, its slice of split bars. */
export const accountColor = (account) => {
  const brand = bankColor(account)
  if (brand) return brand
  const picked = pickedColor(account?.color, accountPalette(account))
  if (picked) return picked
  const ramp = account.isCC ? creditSpectrum : accountSpectrum
  return ramp[(Math.max(Number(account.id) || 1, 1) - 1) % ramp.length]
}

/**
 * Colors for a whole list of saved accounts (ids are UUIDs there): an account with a picked color
 * keeps it; the rest (automatic) walk their ramp in list order, liquid accounts and cards each their
 * own, so neighbours never share a color until a ramp runs out. A picked account still takes its
 * place on the ramp, so picking a color for one never changes the others'.
 */
export const accountColorMap = (accounts) => {
  const map = new Map()
  let liquid = 0
  let cards = 0
  for (const a of accounts) {
    const auto = a.isCC ? creditSpectrum[cards++ % creditSpectrum.length] : accountSpectrum[liquid++ % accountSpectrum.length]
    map.set(a.id, bankColor(a) ?? pickedColor(a.color, accountPalette(a)) ?? auto)
  }
  return map
}

/**
 * Glyph color for a solid tile. Mid-tone and darker fills get white. Light fills (lime, pastels,
 * light teal, lavender) get a deep shade of their own hue (maroon on pink, olive on lime, indigo on
 * lavender) instead of one shared near-black, which read muddy on the corals and pinks.
 */
const LIGHT_FILL = 0.36
export function inkOn(hex) {
  const h = String(hex).replace('#', '')
  if (relLuminance(h) <= LIGHT_FILL) return palette.white
  const shade = (i) => Math.round(parseInt(h.slice(i, i + 2), 16) * 0.22).toString(16).padStart(2, '0')
  return `#${shade(0)}${shade(2)}${shade(4)}`
}

/**
 * A category keeps one fill wherever it's shown: built-in categories walk their type's ramp in
 * list order (so neighbours differ); custom ones are hashed from their id.
 */
export const categoryColor = (category) => {
  const picked = category?.isCustom ? pickedColor(category.color, categoryPalette(category)) : null
  if (picked) return picked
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

/**
 * Category glyphs: always white on expense tiles, always the dark ink on income tiles. A custom
 * category with a picked color gets the ink that reads on that color.
 */
export const categoryInk = (category) => {
  const picked = category?.isCustom ? pickedColor(category.color, categoryPalette(category)) : null
  if (picked) return inkOn(picked)
  return category?.type === 'i' ? colors.onTint : palette.white
}

/** Account glyphs: the dark ink, for liquid accounts and credit cards alike; on a picked color, the ink that reads on it. */
export const accountInk = (account) => {
  const brand = bankColor(account)
  if (brand) return inkOn(brand)
  const picked = pickedColor(account?.color, accountPalette(account))
  return picked ? inkOn(picked) : colors.onTint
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
