import { View } from 'react-native'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import MappedIcon from './MappedIcon'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'

/**
 * Selectable capsule. `icon` is a stored MaterialCommunityIcons name (mapped to SF Symbols).
 */
export default function Chip({ label, selected = false, onPress, icon, leading, color: colorProp, style }) {
  const colors = useColors()
  const color = colorProp ?? colors.tintFill
  return (
    <HapticPressable
      haptic="selection"
      pressScale={0.94}
      onPress={onPress}
      accessibilityState={{ selected }}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: space.m + 2,
          height: 36,
          borderRadius: radius.capsule,
          backgroundColor: selected ? color : colors.surface,
          borderWidth: 1,
          borderColor: selected ? 'transparent' : colors.border,
          boxShadow: selected ? `0 4px 14px ${color}66` : undefined,
        },
        style,
      ]}
    >
      {leading}
      {icon ? <MappedIcon name={icon} size={14} color={selected ? colors.onTint : colors.secondaryLabel} /> : null}
      <Text variant="subhead" weight={selected ? 'bold' : 'medium'} style={{ color: selected ? colors.onTint : colors.secondaryLabel }} numberOfLines={1}>
        {label}
      </Text>
    </HapticPressable>
  )
}

export function ChipGroup({ children, style }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }, style]}>{children}</View>
}
