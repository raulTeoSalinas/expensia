import { View } from 'react-native'
import Text from '@components/Text'
import Glass from './Glass'
import HapticPressable from './HapticPressable'
import Icon from './Icon'
import MappedIcon from './MappedIcon'
import { useColors } from '@context/themeContext'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'

/** Section title row with an optional trailing action. */
export function SectionHeader({ title, actionLabel, onAction, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space.xs }, style]}>
      <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>{title}</Text>
      {actionLabel ? (
        <HapticPressable onPress={onAction} haptic="selection" hitSlop={10}>
          <Text variant="caption2" color="tint" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>{actionLabel}</Text>
        </HapticPressable>
      ) : null}
    </View>
  )
}

/** Glass card that groups rows; rows are separated by hairlines. */
export function Card({ children, style, padding = space.l, radius: r = radius.xl, ...rest }) {
  return (
    <Glass radius={r} style={[{ padding }, style]} {...rest}>
      {children}
    </Glass>
  )
}

export function Separator({ inset = 0 }) {
  const colors = useColors()
  return <View style={{ height: 0.5, backgroundColor: colors.separator, marginLeft: inset }} />
}

/**
 * Solid tile in an account's or category's own color, glyph inked dark or white for contrast.
 * `icon` is a mapped (MaterialCommunity-style) name; pass `children` for anything else.
 */
export function ColorTile({ color: colorProp, size = 40, icon, iconSize, ink, children }) {
  const colors = useColors()
  const color = colorProp ?? colors.tintFill
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
      {children ?? <MappedIcon name={icon} size={iconSize ?? Math.round(size * 0.48)} color={ink ?? inkOn(color)} />}
    </View>
  )
}

/**
 * Tinted rounded square holding an SF Symbol (category / account badges).
 */
export function IconBadge({ icon, md, color: colorProp, size = 36, children }) {
  const colors = useColors()
  const color = colorProp ?? colors.tint
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: `${color}2e`,
      }}
    >
      {children ?? <Icon name={icon} md={md} size={size * 0.5} color={color} weight="semibold" />}
    </View>
  )
}

/**
 * Standard list row: leading badge, title/subtitle, trailing value and chevron. The subtitle keeps
 * to one line unless `subtitleLines` allows more.
 */
export function ListRow({ leading, title, subtitle, subtitleLines = 1, trailing, chevron = false, onPress, haptic = 'light', destructive = false, selected, style }) {
  const colors = useColors()
  const body = (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, minHeight: 52 }, style]}>
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" color={destructive ? 'danger' : 'label'} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="footnote" color="secondaryLabel" numberOfLines={subtitleLines}>{subtitle}</Text> : null}
      </View>
      {trailing}
      {chevron ? <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="bold" /> : null}
    </View>
  )
  if (!onPress) return body
  return (
    <HapticPressable
      onPress={onPress}
      haptic={haptic}
      pressScale={0.98}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
    >
      {body}
    </HapticPressable>
  )
}
