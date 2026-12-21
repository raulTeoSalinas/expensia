import { View } from 'react-native'
import Text from '@components/Text'
import Glass from './Glass'
import HapticPressable from './HapticPressable'
import Icon from './Icon'
import MappedIcon from './MappedIcon'
import { colors, inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'

/** Section title row with an optional trailing action. */
export function SectionHeader({ title, actionLabel, onAction, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space.xs }, style]}>
      <Text variant="title3">{title}</Text>
      {actionLabel ? (
        <HapticPressable onPress={onAction} haptic="selection" hitSlop={10}>
          <Text variant="subhead" color="tint" weight="bold">{actionLabel}</Text>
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
  return <View style={{ height: 0.5, backgroundColor: colors.separator, marginLeft: inset }} />
}

/**
 * Tinted rounded square holding an SF Symbol (category / account badges).
 */
/**
 * Solid tile in an account's or category's own color, glyph inked dark or white for contrast.
 * `icon` is a mapped (MaterialCommunity-style) name; pass `children` for anything else.
 */
export function ColorTile({ color = colors.tint, size = 40, icon, iconSize, children }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
      {children ?? <MappedIcon name={icon} size={iconSize ?? Math.round(size * 0.48)} color={inkOn(color)} />}
    </View>
  )
}

export function IconBadge({ icon, md, color = colors.tint, size = 36, children }) {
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
 * Standard list row: leading badge, title/subtitle, trailing value and chevron.
 */
export function ListRow({ leading, title, subtitle, trailing, chevron = false, onPress, haptic = 'light', style }) {
  const body = (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, minHeight: 52 }, style]}>
      {leading}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {trailing}
      {chevron ? <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="bold" /> : null}
    </View>
  )
  if (!onPress) return body
  return (
    <HapticPressable onPress={onPress} haptic={haptic} pressScale={0.98}>
      {body}
    </HapticPressable>
  )
}
