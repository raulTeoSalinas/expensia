import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { useColors } from '@context/themeContext'

// One clock drives everything; every motion uses a whole number of turns per loop, so the loop is seamless.
// The clock is advanced per frame (not a repeating timing) so its speed can change smoothly mid-loop.
const LOOP_MS = 9000
const TAU = Math.PI * 2

// Each blob orbits the center: `turns` per loop (negative = counter-clockwise), `orbit` and `size` as a
// fraction of the orb, `phase` in turns. They overlap as soft radial gradients, which reads as liquid.
// `warm` marks the coral blob, which swells while the orb is listening.
const BLOBS = [
  { turns: 1, orbit: 0.22, size: 0.95, phase: 0 },
  { turns: -1, orbit: 0.26, size: 0.9, phase: 0.33 },
  { turns: 2, orbit: 0.2, size: 0.72, phase: 0.66, warm: true },
  { turns: -3, orbit: 0.13, size: 0.58, phase: 0.15 },
]

function Blob({ clock, level, energy, size, blob, color }) {
  const b = size * blob.size
  const style = useAnimatedStyle(() => {
    const a = (clock.value * blob.turns + blob.phase) * TAU
    // The orbit radius breathes a little so the blobs drift in and out instead of circling rigidly;
    // louder input pushes them further out, so the liquid churns with the voice
    const r = size * blob.orbit * (1 + 0.25 * Math.sin(clock.value * TAU * 2 + blob.phase * TAU)) * (1 + level.value * 0.7)
    const grow = blob.warm ? 1 + energy.value * 0.3 + level.value * 0.35 : 1
    return { transform: [{ translateX: Math.cos(a) * r }, { translateY: Math.sin(a) * r }, { scale: grow }] }
  })
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: (size - b) / 2,
          top: (size - b) / 2,
          width: b,
          height: b,
          borderRadius: b / 2,
          experimental_backgroundImage: `radial-gradient(circle at center, ${color[0]} 0%, ${color[0]} 18%, ${color[1]} 70%)`,
        },
        style,
      ]}
    />
  )
}

/**
 * Liquid orb, the face of ExpensAI: brand-colored blobs swirling inside a glassy sphere that wobbles.
 * `active` speeds the swirl up and warms it (listening); `level` (a shared value, 0..1) makes it swell
 * and churn with the voice. Children are drawn centered on top (e.g. the mic icon). `still` holds it
 * where it is: for a small orb that shouldn't move (Reduce Motion, a screen that's not in front).
 * @param {{ size?: number, glow?: boolean, active?: boolean, still?: boolean, level?: import('react-native-reanimated').SharedValue<number>, style?: any, children?: any }} props
 */
export default function LiquidOrb({ size = 132, glow = true, active = false, still = false, level: levelProp, style, children }) {
  const colors = useColors()
  const reduceMotion = useReducedMotion()
  const clock = useSharedValue(0)
  const fallbackLevel = useSharedValue(0)
  const level = levelProp ?? fallbackLevel
  const energy = useSharedValue(active ? 1 : 0)

  useEffect(() => {
    energy.value = withTiming(active ? 1 : 0, { duration: 500, easing: Easing.out(Easing.cubic) })
  }, [active, energy])

  // Reduce Motion keeps the orb alive but slow
  const base = reduceMotion ? 0.3 : 1
  const ticking = useFrameCallback((frame) => {
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 64)
    const speed = base * (1 + energy.value * 1.6)
    clock.value = (clock.value + (dt / LOOP_MS) * speed) % 1
  }, !still)
  useEffect(() => {
    ticking.setActive(!still)
  }, [still])

  // A gentle squash and stretch, so the sphere feels like it's made of liquid rather than glass
  const wobble = useAnimatedStyle(() => {
    const w = Math.sin(clock.value * TAU * 3) * 0.035
    const s = 1 + Math.sin(clock.value * TAU * 2) * 0.025 + level.value * 0.12
    return { transform: [{ scaleX: s + w }, { scaleY: s - w }] }
  })
  // Only the liquid turns; the highlight stays put like light on a real sphere
  const swirl = useAnimatedStyle(() => ({ transform: [{ rotate: `${clock.value * 360}deg` }] }))

  return (
    <Animated.View
      pointerEvents={children ? 'box-none' : 'none'}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          experimental_backgroundImage: colors.orbBase,
          boxShadow: glow ? `0 0 ${Math.round(size * 0.32)}px ${active ? colors.orbGlowActive : colors.orbGlow}` : undefined,
        },
        wobble,
        style,
      ]}
    >
      <Animated.View pointerEvents="none" style={[{ flex: 1, borderRadius: size / 2, overflow: 'hidden' }, swirl]}>
        {BLOBS.map((blob, i) => (
          <Blob key={i} clock={clock} level={level} energy={energy} size={size} blob={blob} color={colors.orbBlobs[i]} />
        ))}
      </Animated.View>
      {/* Glassy shell: a specular highlight up top, light rim along the top edge and shade at the bottom */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: size / 2,
          experimental_backgroundImage: `radial-gradient(circle at 32% 22%, ${colors.orbHighlight} 0%, rgba(255, 255, 255, 0) 30%)`,
          boxShadow: `inset 0 ${-Math.round(size * 0.08)}px ${Math.round(size * 0.2)}px ${colors.orbShadeInner}, inset 0 ${Math.max(1, Math.round(size * 0.03))}px ${Math.round(size * 0.08)}px ${colors.orbRimLight}`,
        }}
      />
      {children ? (
        <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          {children}
        </View>
      ) : null}
    </Animated.View>
  )
}
