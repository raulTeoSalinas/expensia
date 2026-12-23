import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { useTheme } from '@context/themeContext'

// Two soft lights drifting behind the paywall. Each is a gradient drawn once; only its position
// moves, so the GPU just recomposites a layer. 18 and 23 s per sweep, out of step with each other.
const SIZE = 460
const DRIFT = { duration: 18000, easing: Easing.inOut(Easing.sin) }

function Light({ color, x, y, dx, dy, duration, running }) {
  const p = useSharedValue(0)
  useEffect(() => {
    if (!running) {
      cancelAnimation(p)
      return
    }
    p.set(withRepeat(withTiming(1, { ...DRIFT, duration }), -1, true))
    return () => cancelAnimation(p)
  }, [running])
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: p.get() * dx }, { translateY: p.get() * dy }, { scale: 1 + p.get() * 0.12 }],
  }))
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: x,
          top: y,
          width: SIZE,
          height: SIZE,
          experimental_backgroundImage: `radial-gradient(circle closest-side, ${color} 0%, rgba(0, 0, 0, 0) 100%)`,
        },
        style,
      ]}
    />
  )
}

/**
 * The aurora: a lime light top right and a teal one lower left, drifting very slowly. Still with
 * Reduce Motion or while the paywall isn't on screen.
 */
export default function Aurora({ running }) {
  const dark = useTheme().scheme === 'dark'
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Light
        color={dark ? 'rgba(198, 244, 50, 0.13)' : 'rgba(198, 244, 50, 0.32)'}
        x={-40 + 160}
        y={-SIZE / 2.4}
        dx={-90}
        dy={70}
        duration={18000}
        running={running}
      />
      <Light
        color={dark ? 'rgba(47, 166, 160, 0.16)' : 'rgba(47, 166, 160, 0.18)'}
        x={-SIZE / 2.2}
        y={260}
        dx={110}
        dy={-60}
        duration={23000}
        running={running}
      />
    </View>
  )
}
