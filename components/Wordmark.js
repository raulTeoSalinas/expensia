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
  const text = { ...font(weight), fontSize: size, lineHeight: size * 1.25, letterSpacing: -0.03 * size, color }
  return (
    <View
      style={[{ flexDirection: 'row', alignItems: 'flex-end' }, style]}
      accessible
      accessibilityRole={role}
      accessibilityLabel={ai ? `Expens${tag}` : 'Expensia'}
    >
      <MarkImage size={mark} style={{ marginBottom: size * BASELINE, marginRight: size * GAP }} />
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
          top: size * 0.11,
          bottom: size * 0.18,
          borderWidth: border,
          borderColor: colors.tint,
          borderRadius: Math.max(3, size * 0.14),
          borderCurve: 'continuous',
          // Coral lip under the frame and a faint coral wash inside, like the bevelled source keys.
          backgroundColor: colors.aiTagFill,
          boxShadow: `0 ${border * 2}px 0 ${colors.bevelLip}`,
        }}
      />
      <Text style={{ ...font(weight), fontSize: size, lineHeight: size * 1.25, letterSpacing: -0.02 * size, color: colors.tint }}>{tag}</Text>
    </View>
  )
}

// Eight directions around the shape; a solid copy of the silhouette pushed out in each draws an outline
const RING = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)])

/**
 * The logo's e. When the theme sets `markStroke` (light mode), a silhouette tinted that color is drawn
 * offset all around behind it, so the lime strokes keep an edge on a pale background.
 */
function MarkImage({ size, style }) {
  const colors = useColors()
  const stroke = colors.markStroke
  const box = { width: size, height: size }
  if (!stroke) return <Image source={logoMark} style={[box, style]} contentFit="contain" accessibilityIgnoresInvertColors />
  const w = Math.max(0.5, size * 0.03)
  return (
    <View style={[box, style]}>
      {RING.map(([x, y], i) => (
        <Image
          key={i}
          source={logoMark}
          tintColor={stroke}
          contentFit="contain"
          style={[box, { position: 'absolute', transform: [{ translateX: x * w }, { translateY: y * w }] }]}
        />
      ))}
      <Image source={logoMark} style={box} contentFit="contain" accessibilityIgnoresInvertColors />
    </View>
  )
}

/** Logo mark alone, for avatars and badges. */
export function LogoMark({ size = 32, style }) {
  return <MarkImage size={size} style={style} />
}
