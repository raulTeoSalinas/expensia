import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { router } from 'expo-router'
import bold from 'expo-symbols/androidWeights/bold'
import Text from '@components/Text'
import { Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import { font } from '@theme/tokens'
import haptics from '@utils/haptics'
import { TAB_BAR } from './tabBarInset'

const PAD = 4 // between the capsule's edge and the tabs
const BORDER = 1
const RADIUS = TAB_BAR.height / 2
const TAB_RADIUS = RADIUS - PAD
const MAX_WIDTH = 560 // a tablet or an open foldable: the bar stays phone-sized, centered
const PILL_EASING = Easing.bezier(0.23, 1, 0.32, 1)

/**
 * Android's tab bar (TabsLayout.android.js): a floating capsule with each tab's icon and name, the
 * selected one on a soft pill in the brand color, and the "+" in its own circle beside it. Tabs are
 * as wide as their names need plus an equal share of what's left, so "Transacciones" fits whole on
 * a 360 dp phone. `tabs`: the visible tabs in order ({ name, label, md | image }).
 */
export default function FloatingTabBar({ state, emitter, navigateToTab, insets, tabs, hidden, newLabel }) {
  const colors = useColors()
  const focusedName = state.routes[state.index]?.name
  const [frames, setFrames] = useState({})
  const pill = usePill(frames[focusedName])

  if (hidden) return null

  const press = (route, focused) => {
    haptics.selection()
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
    // Tapping the selected tab: its stack goes back to its first screen and that screen scrolls
    // to the top (both listen for the event)
    if (!focused && !event.defaultPrevented) navigateToTab(route.key)
  }

  const shadow = `0 6px 22px ${colors.barShadow}`

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: insets.bottom + TAB_BAR.lift,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
        alignItems: 'center',
      }}
    >
      <View style={{ flexDirection: 'row', gap: TAB_BAR.gap, height: TAB_BAR.height, width: '100%', maxWidth: MAX_WIDTH }}>
        <View
          accessibilityRole="tablist"
          style={{
            flex: 1,
            flexDirection: 'row',
            padding: PAD,
            borderRadius: RADIUS,
            backgroundColor: colors.surfaceSolid,
            borderWidth: BORDER,
            borderColor: colors.border,
            boxShadow: shadow,
          }}
        >
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', top: PAD, bottom: PAD, borderRadius: TAB_RADIUS, backgroundColor: colors.tabPill }, pill]}
          />
          {tabs.map((tab) => {
            const route = state.routes.find((r) => r.name === tab.name)
            if (!route) return null
            const focused = tab.name === focusedName
            const color = focused ? colors.tint : colors.secondaryLabel
            return (
              <View
                key={tab.name}
                onLayout={(e) => {
                  // x counts the capsule's border, which the absolutely placed pill starts inside
                  const { x: outer, width } = e.nativeEvent.layout
                  const x = outer - BORDER
                  setFrames((f) => (f[tab.name]?.x === x && f[tab.name]?.width === width ? f : { ...f, [tab.name]: { x, width } }))
                }}
                // Shrinks too (with large system text), and the name then scales down to fit
                style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, borderRadius: TAB_RADIUS, overflow: 'hidden' }}
              >
                <Pressable
                  onPress={() => press(route, focused)}
                  onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
                  android_ripple={{ color: colors.tabPill }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={tab.label}
                  style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 6 }}
                >
                  {tab.image ? (
                    <Image source={tab.image} style={{ width: 24, height: 24, tintColor: color }} />
                  ) : (
                    // Android's symbols come outlined only: the selected one is drawn bolder instead of filled
                    <Icon name={tab.md} md={tab.md} size={24} color={color} weight={focused ? { ios: 'bold', android: bold } : undefined} />
                  )}
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    // Large system text grows the names only this far, so the bar keeps its shape
                    maxFontSizeMultiplier={1.2}
                    style={{ ...font(focused ? '600' : '500'), fontSize: 10, lineHeight: 14, letterSpacing: -0.1, color }}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              </View>
            )
          })}
        </View>

        <View style={{ width: TAB_BAR.height, height: TAB_BAR.height, borderRadius: RADIUS, overflow: 'hidden', boxShadow: shadow }}>
          <Pressable
            onPress={() => {
              haptics.medium()
              router.push('/new-transaction')
            }}
            android_ripple={{ color: colors.tabPill }}
            accessibilityRole="button"
            accessibilityLabel={newLabel}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tintFill }}
          >
            <Icon name="plus" md="add" size={30} color={colors.onTint} />
          </Pressable>
        </View>
      </View>
    </View>
  )
}

/** The selected tab's pill: slides and resizes to the tab, at once the first time. */
function usePill(frame) {
  const left = useSharedValue(0)
  const width = useSharedValue(0)
  const placed = useRef(false)
  useEffect(() => {
    if (!frame) {
      width.set(0)
      placed.current = false
      return
    }
    if (!placed.current) {
      left.set(frame.x)
      width.set(frame.width)
      placed.current = true
      return
    }
    const config = { duration: 200, easing: PILL_EASING, reduceMotion: ReduceMotion.System }
    left.set(withTiming(frame.x, config))
    width.set(withTiming(frame.width, config))
  }, [frame?.x, frame?.width]) // eslint-disable-line react-hooks/exhaustive-deps
  return useAnimatedStyle(() => ({ left: left.get(), width: width.get(), opacity: width.get() > 0 ? 1 : 0 }))
}
