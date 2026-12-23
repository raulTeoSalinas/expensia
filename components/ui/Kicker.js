import { View } from 'react-native'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import Icon from './Icon'
import { Card } from './Section'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'

/**
 * Editorial section label: a running number and a small tracked uppercase title, with an
 * optional trailing link ("Ver todo ›"). Same treatment as the transaction form's fields.
 */
export default function Kicker({ index, label, color: colorProp, action, onAction, style }) {
  const colors = useColors()
  const color = colorProp ?? colors.secondaryLabel
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.s }, style]}>
      {index != null ? (
        <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 1.4, fontVariant: ['tabular-nums'] }}>
          {String(index).padStart(2, '0')}
        </Text>
      ) : null}
      <Text variant="caption2" numberOfLines={1} style={{ flex: 1, color, letterSpacing: 1.6, textTransform: 'uppercase' }} accessibilityRole="header">
        {label}
      </Text>
      {action ? (
        <HapticPressable haptic="light" onPress={onAction} hitSlop={10} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Text variant="caption2" color="tint" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>
            {action}
          </Text>
          <Icon name="chevron.right" md="chevron_right" size={9} color={colors.tint} weight="bold" />
        </HapticPressable>
      ) : null}
    </View>
  )
}

/**
 * Small tracked label over a figure (amounts under a hero, income vs. expenses). `dot` is the
 * color of a key before the label, 6x6 by default; `dotSize` ({ width, height }) reshapes it, e.g.
 * into the thick or thin dash of the liquidity bar.
 */
export function Figure({ label, dot, dotSize, children, style }) {
  const width = dotSize?.width ?? 6
  const height = dotSize?.height ?? 6
  return (
    <View style={[{ flex: 1, gap: space.xs }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {dot ? <View style={{ width, height, borderRadius: Math.min(width, height) / 4, backgroundColor: dot }} /> : null}
        <Text variant="caption2" color="secondaryLabel" numberOfLines={1} style={{ letterSpacing: 1.4, textTransform: 'uppercase' }}>
          {label}
        </Text>
      </View>
      {children}
    </View>
  )
}

/** One container per section: a glass panel with the section's kicker inside, at the top. */
export function Panel({ label, action, onAction, children, gap = space.l, padding = space.xl, style }) {
  return (
    <Card padding={padding} radius={radius.xxl} style={[{ gap }, style]}>
      {label ? <Kicker label={label} action={action} onAction={onAction} /> : null}
      {children}
    </Card>
  )
}
