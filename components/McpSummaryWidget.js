import { View } from 'react-native'
import Animated, { Easing, FadeInDown, useReducedMotion } from 'react-native-reanimated'
import Text from './Text'
import Wordmark from './Wordmark'
import { Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'

// Each category's bar a little lighter than the one before, as the widget draws them
const SHADES = [1, 0.8, 0.65, 0.5, 0.35]
const grow = (reduce, i) => (reduce ? undefined : FadeInDown.delay(300 + i * 80).duration(260).easing(Easing.out(Easing.cubic)))

/**
 * The month's spending as Claude and ChatGPT show it with Expensia (the MCP's summary widget,
 * drawn here for the Pro sheet): the brand, the total, the change against last month and the top
 * categories. Example data from languages.js (`w`), never the user's.
 */
export default function McpSummaryWidget({ w }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  return (
    <View
      accessible
      accessibilityLabel={w.a11y}
      style={{
        borderRadius: radius.xl,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: colors.separator,
        backgroundColor: colors.surface,
        padding: space.l,
        gap: space.m,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Wordmark size={15} role="none" />
        <Text variant="caption" color="secondaryLabel">
          {`· ${w.kind}`}
        </Text>
        <Text variant="caption" color="tertiaryLabel" style={{ marginLeft: 'auto' }}>
          {w.range}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.s }}>
        <View style={{ flexShrink: 1 }}>
          <Text variant="title2" weight="bold" style={{ fontVariant: ['tabular-nums'], letterSpacing: -0.4 }}>
            {w.total}
          </Text>
          <Text variant="caption" color="secondaryLabel">
            {w.sub}
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 3,
            paddingHorizontal: space.s,
            paddingVertical: 3,
            borderRadius: radius.capsule,
            backgroundColor: `${colors.positive}22`,
          }}
        >
          <Icon name="arrow.down" md="arrow_downward" size={10} color={colors.positive} weight="bold" />
          <Text variant="caption2" weight="bold" style={{ color: colors.positive, fontVariant: ['tabular-nums'] }}>
            {w.change}
          </Text>
        </View>
      </View>

      <View style={{ gap: space.s }}>
        {w.bars.map(([name, value, share], i) => (
          <View key={name} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.tintFill, opacity: SHADES[i] }} />
              <Text variant="caption" style={{ flex: 1 }} numberOfLines={1}>
                {name}
              </Text>
              <Text variant="caption" color="secondaryLabel" style={{ fontVariant: ['tabular-nums'] }}>
                {`${value} · ${Math.round(share * 100)}%`}
              </Text>
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceStrong, overflow: 'hidden' }}>
              <Animated.View
                entering={grow(reduce, i)}
                style={{ width: `${Math.round(share * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: colors.tintFill, opacity: SHADES[i] }}
              />
            </View>
          </View>
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: space.s }}>
        {w.actions.map((label) => (
          <View key={label} style={{ paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.capsule, borderWidth: 1, borderColor: colors.separator }}>
            <Text variant="caption" weight="medium">
              {label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}
