import { View } from 'react-native'
import { Image } from 'expo-image'
import Text from '@components/Text'
import { font } from '@theme/tokens'
import { useLanguage } from '@hooks/useTranslation'
import { useColors } from '@context/themeContext'

// Proportions tuned against Poppins SemiBold so the mark reads as the word's first letter:
// it sits on the baseline and is a touch taller than the x-height, like a round letter's overshoot.
const MARK = 0.62
const BASELINE = 0.315
const GAP = 0.03
// The word's line height, in ems
const WORDMARK_LINE = 1.25
// How much lower Android draws the word in that line than iOS, in ems (measured on a 420 dpi screen).
// The e and the tag's frame, placed by iOS, go down with it: the e passes the x-height's top and the
// baseline by the same.
const DROP = process.env.EXPO_OS === 'android' ? 0.05 : 0

/**
 * Android: the line height that puts text of `fontSize` on the baseline of a `size` wordmark when a
 * row lines up their bottoms (alignItems 'flex-end'). Android trims a set line height off the bottom
 * as well as the top (iOS only off the top), so the word, set at 1.25, sat lower than text on the
 * font's own line. Poppins' line is 1.4 em with 0.35 em under the baseline: a line of L leaves
 * 0.35 fs + (L - 1.4 fs) / 2 there, the wordmark 0.275 size. Undefined on iOS.
 */
export function baselineWithWordmark(size, fontSize) {
  if (process.env.EXPO_OS !== 'android') return undefined
  return { lineHeight: 0.55 * size + 0.7 * fontSize }
}

const logoMark = require('../assets/logo-mark.png')

/**
 * Brand wordmark: the logo's e followed by the rest of the name.
 * `ai` adds the assistant's tag after "xpens": "IA" in Spanish, "AI" in English, framed in an
 * accent-colored box (the production app's Expens[IA] mark). Otherwise it spells "expensia".
 * @param {{ size?: number, color?: string, ai?: boolean, weight?: string, role?: string, style?: any }} props
 */
export default function Wordmark({ size = 24, color: colorProp, ai = false, weight = '600', role = 'header', style }) {
  const colors = useColors()
  const color = colorProp ?? colors.label
  const lang = useLanguage()
  const tag = lang === 'en' ? 'AI' : 'IA'
  const mark = Math.round(size * MARK)
  const text = { ...font(weight), fontSize: size, lineHeight: size * WORDMARK_LINE, letterSpacing: -0.03 * size, color }
  return (
    <View
      style={[{ flexDirection: 'row', alignItems: 'flex-end' }, style]}
      accessible
      accessibilityRole={role}
      accessibilityLabel={ai ? `Expens${tag}` : 'Expensia'}
    >
      <MarkImage size={mark} style={{ marginBottom: size * (BASELINE - DROP), marginRight: size * GAP }} />
      {ai ? (
        <>
          <Text style={text}>xpens</Text>
          <AiTag tag={tag} size={size} weight={weight} />
        </>
      ) : (
        <Text style={text}>xpensia</Text>
      )}
    </View>
  )
}

// The tag uses the word's own line box, so "IA" shares the baseline with "xpens"; the frame is drawn
// behind it, inset to hug the capitals (Poppins caps sit well below the top of the line box).
function AiTag({ tag, size, weight }) {
  const colors = useColors()
  const border = Math.max(1, Math.round(size * 0.04))
  return (
    <View style={{ marginLeft: size * 0.1, paddingHorizontal: size * 0.14 }}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: size * (0.11 + DROP),
          bottom: size * (0.18 - DROP),
          borderWidth: border,
          borderColor: colors.tint,
          borderRadius: Math.max(3, size * 0.14),
          borderCurve: 'continuous',
          // Coral lip under the frame and a faint coral wash inside, like the bevelled source keys.
          backgroundColor: colors.aiTagFill,
          boxShadow: `0 ${border * 2}px 0 ${colors.bevelLip}`,
        }}
      />
      <Text style={{ ...font(weight), fontSize: size, lineHeight: size * WORDMARK_LINE, letterSpacing: -0.02 * size, color: colors.tint }}>{tag}</Text>
    </View>
  )
}

// The same e with a thin petrol outline (about 3% of its size) baked in, on a canvas padded so the
// outline fits: 544px around the 512px mark. Drawn a little larger with a matching negative margin,
// so the mark itself lands exactly where the plain one would.
const logoMarkOutlined = require('../assets/logo-mark-outlined.png')
const OUTLINED_SCALE = 544 / 512

/**
 * The logo's e. Where the theme asks for an outline (`outlineMark`, light mode), the outlined artwork
 * is used, so the lime strokes keep an edge on a pale background.
 */
function MarkImage({ size, style }) {
  const colors = useColors()
  if (!colors.outlineMark) {
    return <Image source={logoMark} style={[{ width: size, height: size }, style]} contentFit="contain" accessibilityIgnoresInvertColors />
  }
  const outer = size * OUTLINED_SCALE
  const inset = (size - outer) / 2
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Image
        source={logoMarkOutlined}
        style={{ position: 'absolute', left: inset, top: inset, width: outer, height: outer }}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  )
}

/** Logo mark alone, for avatars and badges. */
export function LogoMark({ size = 32, style }) {
  return <MarkImage size={size} style={style} />
}
