import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import { EASE_IN_OUT, ENTRANCE } from './motion'

const BAND = 90
// One sweep of 1.1 s every 4 s, the first one once the button has come in
const SWEEP = 1100
const EVERY = 4000

/**
 * A soft light crossing the paywall's button now and then (Button's `overlay`). Only while
 * `running`; never with Reduce Motion.
 */
export default function Sheen({ running }) {
  const width = useSharedValue(0)
  const p = useSharedValue(0)
  useEffect(() => {
    if (!running) {
      cancelAnimation(p)
      p.set(0)
      return
    }
    p.set(
      withDelay(
        ENTRANCE.cta + 500,
        withRepeat(
          withSequence(withTiming(1, { duration: SWEEP, easing: EASE_IN_OUT }), withTiming(0, { duration: 0 }), withTiming(0, { duration: EVERY - SWEEP })),
          -1,
        ),
      ),
    )
    return () => cancelAnimation(p)
  }, [running])
  const style = useAnimatedStyle(() => ({
    opacity: p.get() > 0 && p.get() < 1 ? 1 : 0,
    transform: [{ translateX: -BAND + p.get() * (width.get() + BAND * 2) }],
  }))
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => width.set(e.nativeEvent.layout.width)}>
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: BAND,
            experimental_backgroundImage: 'linear-gradient(105deg, rgba(255, 255, 255, 0) 15%, rgba(255, 255, 255, 0.42) 50%, rgba(255, 255, 255, 0) 85%)',
          },
          style,
        ]}
      />
    </View>
  )
}
