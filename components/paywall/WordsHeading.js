import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import Text from '@components/Text'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { font } from '@theme/tokens'
import { ENTRANCE, rise } from './motion'

// The title's words, each with its colored parts: "respaldados" (accent) and "." (plain) are one
// word, so punctuation never wraps alone
function words(parts) {
  const out = []
  let current = []
  for (const { text, accent } of parts) {
    const pieces = text.split(' ')
    pieces.forEach((piece, i) => {
      if (i > 0 && current.length) {
        out.push(current)
        current = []
      }
      if (piece) current.push({ text: piece, accent })
    })
  }
  if (current.length) out.push(current)
  return out
}

/**
 * ProHeading's title (components/ProHeading), coming in word by word: each fades in while rising a
 * few points, 55 ms apart. VoiceOver reads it whole, as one header.
 */
export default function WordsHeading({ source, size = 34, reduce }) {
  const colors = useColors()
  const titles = useTranslation().subscription.titles
  const [before, accent, after] = titles[source] ?? titles.default
  const style = {
    ...font('600'),
    fontSize: size,
    lineHeight: Math.round(size * 1.12),
    letterSpacing: -size * 0.03,
  }
  const list = words([
    { text: before, accent: false },
    { text: accent, accent: true },
    { text: after, accent: false },
  ])
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${before}${accent}${after}`}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: Math.round(size * 0.24),
      }}
    >
      {list.map((parts, i) => (
        <Animated.View key={`${i}-${parts[0].text}`} entering={rise(reduce, ENTRANCE.title + i * ENTRANCE.word, 8, 340)}>
          <Text style={[style, { color: colors.label }]}>
            {parts.map((p, j) => (
              <Text key={j} style={[style, { color: p.accent ? colors.tint : colors.label }]}>
                {p.text}
              </Text>
            ))}
          </Text>
        </Animated.View>
      ))}
    </View>
  )
}
