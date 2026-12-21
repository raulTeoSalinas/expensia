import { MaterialCommunityIcons } from '@expo/vector-icons'
import Icon from './Icon'
import { symbolFor } from '@utils/symbols'
import { colors } from '@theme/colors'

/** Renders a stored MaterialCommunityIcons name as an SF Symbol when a mapping exists. */
export default function MappedIcon({ name, size = 20, color = colors.label, weight = 'semibold' }) {
  const symbol = symbolFor(name)
  if (symbol) return <Icon name={symbol.sf} md={symbol.md} size={size} color={color} weight={weight} />
  return <MaterialCommunityIcons name={name || 'shape-outline'} size={size} color={color} />
}
