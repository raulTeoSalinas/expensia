import { View } from 'react-native'
import HapticPressable from './HapticPressable'
import Glass from './Glass'
import Icon from './Icon'
import { colors } from '@theme/colors'

/**
 * Circular liquid-glass icon button (FAB, toolbar actions).
 * @param {{ icon: string, md?: string, size?: number, iconSize?: number, tint?: string, color?: string, haptic?: string }} props
 */
export default function GlassIconButton({
  icon,
  md,
  size = 44,
  iconSize,
  tint,
  color = colors.label,
  haptic = 'light',
  onPress,
  accessibilityLabel,
  style,
  disabled,
}) {
  return (
    <HapticPressable
      onPress={onPress}
      haptic={haptic}
      pressScale={0.9}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      style={style}
      hitSlop={8}
    >
      <Glass interactive radius={size / 2} tint={tint} style={{ width: size, height: size }}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} md={md} size={iconSize ?? Math.round(size * 0.42)} color={color} weight="semibold" />
        </View>
      </Glass>
    </HapticPressable>
  )
}
