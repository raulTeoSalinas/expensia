import Text from './Text'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { font } from '@theme/tokens'

/**
 * Expensia Pro's title for where it was opened from, with its one accent word in the app's tint:
 * "Tus finanzas, *sin teclear*." Shared by the paywall and the features' sheets.
 * `source`: voice | photo | pdf | chat | sync | export | mcp; anything else gets the default title.
 */
export default function ProHeading({ source, size = 34 }) {
  const colors = useColors()
  const titles = useTranslation().subscription.titles
  const [before, accent, after] = titles[source] ?? titles.default
  const style = { ...font('600'), fontSize: size, lineHeight: Math.round(size * 1.12), letterSpacing: -size * 0.03 }
  return (
    <Text style={[style, { color: colors.label }]} accessibilityRole="header">
      {before}
      <Text style={[style, { color: colors.tint }]}>{accent}</Text>
      {after}
    </Text>
  )
}
