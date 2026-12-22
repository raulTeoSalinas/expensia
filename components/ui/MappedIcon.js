import { MaterialCommunityIcons } from '@expo/vector-icons'
import Icon from './Icon'
import { GENERIC_SYMBOL, symbolFor } from '@utils/symbols'
import { useColors } from '@context/themeContext'

/**
 * Renders a stored MaterialCommunityIcons name as an SF Symbol when a mapping exists, as the
 * MaterialCommunityIcons glyph when it has one, and otherwise as a generic icon: a name this build
 * doesn't know (one added by a newer version, say) never shows up as a "?".
 */
export default function MappedIcon({ name, size = 20, color: colorProp, weight = 'semibold' }) {
  const colors = useColors()
  const color = colorProp ?? colors.label
  const symbol = symbolFor(name)
  if (symbol) return <Icon name={symbol.sf} md={symbol.md} size={size} color={color} weight={weight} />
  if (name && Object.prototype.hasOwnProperty.call(MaterialCommunityIcons.glyphMap ?? {}, name)) {
    return <MaterialCommunityIcons name={name} size={size} color={color} />
  }
  return <Icon name={GENERIC_SYMBOL.sf} md={GENERIC_SYMBOL.md} size={size} color={color} weight={weight} />
}
