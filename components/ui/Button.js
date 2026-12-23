import { ActivityIndicator, View } from 'react-native'
import HapticPressable from './HapticPressable'
import Glass from './Glass'
import Icon from './Icon'
import Text from '@components/Text'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'

const HEIGHTS = { s: 36, m: 48, l: 56 }

/**
 * @param {{
 *   title: string,
 *   variant?: 'primary'|'glass'|'destructive'|'plain',
 *   size?: 's'|'m'|'l',
 *   icon?: string, iconMd?: string,
 *   loading?: boolean, disabled?: boolean, fullWidth?: boolean,
 *   haptic?: 'light'|'medium'|'selection'|'none',
 *   overlay?: React.ReactNode
 * }} props
 * `overlay`: drawn over a primary button's fill and clipped to it (the paywall's sheen)
 */
export default function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'l',
  icon,
  iconMd,
  loading = false,
  disabled = false,
  fullWidth = true,
  haptic,
  style,
  accessibilityLabel,
  overlay,
}) {
  const colors = useColors()
  const height = HEIGHTS[size]
  const textColor = variant === 'destructive' ? colors.danger : variant === 'primary' ? colors.onTint : colors.label
  const fontSize = size === 's' ? 15 : 17

  const content = (
    <View style={{ height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, paddingHorizontal: space.xl }}>
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <>
          {icon ? <Icon name={icon} md={iconMd} size={fontSize + 1} color={textColor} weight="semibold" /> : null}
          <Text style={{ fontSize, fontWeight: '600', color: textColor }} numberOfLines={1}>
            {title}
          </Text>
        </>
      )}
    </View>
  )

  const shape = { borderRadius: radius.capsule, borderCurve: 'continuous' }
  const common = {
    onPress,
    disabled: disabled || loading,
    haptic: haptic ?? (variant === 'primary' ? 'medium' : 'light'),
    accessibilityLabel: accessibilityLabel ?? title,
    style: [fullWidth ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' }, style],
  }

  if (variant === 'primary') {
    return (
      <HapticPressable {...common}>
        <View
          style={[
            shape,
            {
              backgroundColor: colors.tintFill,
            },
            overlay ? { overflow: 'hidden' } : null,
          ]}
        >
          {content}
          {overlay}
        </View>
      </HapticPressable>
    )
  }

  if (variant === 'plain') {
    return <HapticPressable {...common}>{content}</HapticPressable>
  }

  return (
    <HapticPressable {...common} pressScale={0.97}>
      <Glass interactive radius={radius.capsule} tint={variant === 'destructive' ? colors.dangerWash : undefined}>
        {content}
      </Glass>
    </HapticPressable>
  )
}
