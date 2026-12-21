import { Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import haptics from '@utils/haptics'
import { motion } from '@theme/tokens'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * Pressable with an ease-out scale (no spring overshoot) and a haptic tap.
 * @param {{ haptic?: 'light'|'medium'|'selection'|'rigid'|'none', pressScale?: number }} props
 */
export default function HapticPressable({
  haptic = 'light',
  pressScale = 0.96,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  style,
  children,
  ...rest
}) {
  const scale = useSharedValue(1)
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))

  return (
    <AnimatedPressable
      accessibilityRole="button"
      disabled={disabled}
      onPressIn={(e) => {
        scale.value = withTiming(pressScale, motion.pressIn)
        onPressIn?.(e)
      }}
      onPressOut={(e) => {
        scale.value = withTiming(1, motion.pressOut)
        onPressOut?.(e)
      }}
      onPress={(e) => {
        if (haptic !== 'none') haptics[haptic]?.()
        onPress?.(e)
      }}
      style={[{ opacity: disabled ? 0.45 : 1 }, style, animatedStyle]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  )
}
