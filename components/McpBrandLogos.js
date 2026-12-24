import { Image, View } from 'react-native'
import { useTheme } from '@context/themeContext'

// The Claude and ChatGPT logos, used with permission from Anthropic and OpenAI (Raúl, 2026-12-24).
// Files: Anthropic's press kit ("Claude logo", Slate and Ivory) and OpenAI's ChatGPT logos
// (lockup, Black and White), only resized; their sources are in the MCP NOTAS.md. Rules: never
// recolored, cropped or stretched; the light theme gets the dark logo and the dark theme the light
// one; space around them; never next to words like "official" or "partner".
const FILES = {
  claude: {
    light: require('../assets/brands/claude-logo-slate.png'),
    dark: require('../assets/brands/claude-logo-ivory.png'),
    ratio: 2289 / 500,
    // The mark fills the file's height
    ink: 1,
    lead: 0,
  },
  chatgpt: {
    light: require('../assets/brands/chatgpt-lockup-black.png'),
    dark: require('../assets/brands/chatgpt-lockup-white.png'),
    ratio: 1994 / 611,
    // OpenAI builds the clear space into the file (it must not be cropped): the mark is 400 of 611
    ink: 400 / 611,
    // ...and starts 106 of 611 in from the left
    lead: 106 / 611,
  },
}

export const BRAND_NAMES = { claude: 'Claude', chatgpt: 'ChatGPT' }

/** Whether there is a logo for this client ('claude' | 'chatgpt'; others get the generic icon). */
export const hasBrandLogo = (client) => !!FILES[client]

/**
 * One client's logo. `size`: the height the mark is drawn at, so both brands look the same size
 * (ChatGPT's file is taller because its clear space comes inside it). `flush`: the mark lines up
 * with text on the left; the built-in clear space then sits over the empty padding before it.
 */
export function BrandLogo({ client, size = 16, flush = false, style }) {
  const { scheme } = useTheme()
  const f = FILES[client]
  if (!f) return null
  const height = size / f.ink
  return (
    <Image
      source={scheme === 'dark' ? f.dark : f.light}
      accessible
      accessibilityRole="image"
      accessibilityLabel={BRAND_NAMES[client]}
      resizeMode="contain"
      style={[{ height, width: height * f.ratio, marginLeft: flush ? -height * f.lead : 0 }, style]}
    />
  )
}

/** Both logos side by side, Claude first (its mark already starts at the left edge), with room between them. */
export function BrandLogos({ size = 14, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: Math.round(size * 1.1) }, style]}>
      <BrandLogo client="claude" size={size} />
      <BrandLogo client="chatgpt" size={size} />
    </View>
  )
}
