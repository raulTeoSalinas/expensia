import { View } from 'react-native'
import { Image } from 'expo-image'
import Text from '@components/Text'
import { colors } from '@theme/colors'
import { font } from '@theme/tokens'

// Proportions tuned against Poppins SemiBold so the mark reads as the word's first letter:
// it sits on the baseline and is a touch taller than the x-height, like a round letter's overshoot.
const MARK = 0.62
const BASELINE = 0.315
const GAP = 0.03

const logoMark = require('../assets/logo-mark.png')

/**
 * Brand wordmark: the logo's e followed by the rest of the name.
 * `ai` spells "ExpensIA" with the IA in the accent color; otherwise "expensia".
 * @param {{ size?: number, color?: string, ai?: boolean, weight?: string, role?: string, style?: any }} props
 */
export default function Wordmark({ size = 24, color = colors.label, ai = false, weight = '600', role = 'header', style }) {
  const mark = Math.round(size * MARK)
  const text = { ...font(weight), fontSize: size, lineHeight: size * 1.25, letterSpacing: -0.03 * size, color }
  return (
    <View
      style={[{ flexDirection: 'row', alignItems: 'flex-end' }, style]}
      accessible
      accessibilityRole={role}
      accessibilityLabel={ai ? 'ExpensIA' : 'Expensia'}
    >
      <Image source={logoMark} style={{ width: mark, height: mark, marginBottom: size * BASELINE, marginRight: size * GAP }} contentFit="contain" />
      {ai ? (
        <Text style={text}>
          xpens<Text style={{ ...text, color: colors.tint }}>IA</Text>
        </Text>
      ) : (
        <Text style={text}>xpensia</Text>
      )}
    </View>
  )
}

/** Logo mark alone, for avatars and badges. */
export function LogoMark({ size = 32, style }) {
  return <Image source={logoMark} style={[{ width: size, height: size }, style]} contentFit="contain" accessibilityIgnoresInvertColors />
}
