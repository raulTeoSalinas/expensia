import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg'
import Animated, {
  Easing,
  FadeIn,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Text from '@components/Text'
import { useColors } from '@context/themeContext'
import { incomeSpectrum } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'

const bob = Easing.inOut(Easing.sin)
const enter = (delay) => FadeIn.delay(delay).duration(520).easing(Easing.out(Easing.quad))

// Endless gentle bob. Off when the user prefers reduced motion.
function useFloat({ distance = 4, duration = 4000, delay = 0 }) {
  const reduce = useReducedMotion()
  const t = useSharedValue(0)
  useEffect(() => {
    if (reduce) return
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: bob }), -1, true))
  }, [reduce, delay, duration, t])
  return useAnimatedStyle(() => ({ transform: [{ translateY: (t.value - 0.5) * 2 * distance }] }))
}

function Floating({ style, float, enterDelay, children }) {
  const floatStyle = useFloat(float)
  return (
    <Animated.View entering={enter(enterDelay)} style={[{ position: 'absolute' }, style]}>
      <Animated.View style={floatStyle}>{children}</Animated.View>
    </Animated.View>
  )
}

// --- Pie --------------------------------------------------------------------

const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]

function wedge(cx, cy, r, a0, a1) {
  const [x0, y0] = polar(cx, cy, r, a0)
  const [x1, y1] = polar(cx, cy, r, a1)
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`
}

function Pie({ size, slices, pulled = 0, pull = 8 }) {
  const colors = useColors()
  const c = size / 2
  const r = c - pull
  const total = slices.reduce((s, x) => s + x.value, 0)
  let a = -Math.PI / 2
  return (
    <Svg width={size} height={size}>
      {slices.map((s, i) => {
        const a0 = a
        const a1 = a + (s.value / total) * Math.PI * 2
        a = a1
        const mid = (a0 + a1) / 2
        const dx = i === pulled ? Math.cos(mid) * pull : 0
        const dy = i === pulled ? Math.sin(mid) * pull : 0
        return (
          <G key={i} x={dx} y={dy}>
            <Path d={wedge(c, c, r, a0, a1)} fill={s.color} stroke={colors.background} strokeWidth={3} strokeLinejoin="round" />
          </G>
        )
      })}
    </Svg>
  )
}

// --- Rising line ------------------------------------------------------------

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const LINE = [[0, 0.86], [0.17, 0.7], [0.33, 0.77], [0.5, 0.5], [0.67, 0.57], [0.84, 0.27], [1, 0.08]]

function RisingLine({ width, height, delay }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  const pad = 8
  const pts = LINE.map(([x, y]) => [pad + x * (width - pad * 2), pad + y * (height - pad * 2)])
  let d = `M ${pts[0][0]} ${pts[0][1]}`
  let length = 0
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    const mx = (x1 - x0) / 2
    d += ` C ${x0 + mx} ${y0} ${x1 - mx} ${y1} ${x1} ${y1}`
    length += Math.hypot(x1 - x0, y1 - y0)
  }
  length *= 1.15 // curves run a little longer than their chords
  const [ex, ey] = pts[pts.length - 1]
  const area = `${d} L ${ex} ${height} L ${pts[0][0]} ${height} Z`

  const p = useSharedValue(reduce ? 1 : 0)
  useEffect(() => {
    if (reduce) return
    p.value = withDelay(delay, withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.cubic) }))
  }, [reduce, delay, p])
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - p.value) }))
  const dotProps = useAnimatedProps(() => ({ r: p.value > 0.96 ? 6 : 0 }))

  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id="rise" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.tintFill} stopOpacity={0.22} />
          <Stop offset="1" stopColor={colors.tintFill} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={area} fill="url(#rise)" />
      <AnimatedPath
        d={d}
        stroke={colors.tint}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        strokeDasharray={`${length} ${length}`}
        animatedProps={lineProps}
      />
      <AnimatedCircle cx={ex} cy={ey} fill={colors.tintFill} stroke={colors.background} strokeWidth={3} animatedProps={dotProps} />
    </Svg>
  )
}

// --- Bars -------------------------------------------------------------------

function Bar({ height, color, delay }) {
  const reduce = useReducedMotion()
  const p = useSharedValue(reduce ? 1 : 0)
  useEffect(() => {
    if (reduce) return
    p.value = withDelay(delay, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }))
  }, [reduce, delay, p])
  const style = useAnimatedStyle(() => ({ height: height * p.value }))
  return <Animated.View style={[{ width: 16, borderRadius: 6, borderCurve: 'continuous', backgroundColor: color }, style]} />
}

function Bars({ maxHeight, values, delay }) {
  const colors = useColors()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: maxHeight }}>
      {values.map((v, i) => (
        <Bar key={i} height={maxHeight * v} color={i === values.length - 1 ? colors.tintFill : colors.accent} delay={delay + i * 70} />
      ))}
    </View>
  )
}

// --- Chip -------------------------------------------------------------------

function Chip({ label, amount, kind, style, float, enterDelay }) {
  const colors = useColors()
  const tone = kind === 'income' ? colors.income : colors.expenseStrong
  const dotFill = kind === 'income' ? colors.incomeFill : colors.expenseStrong
  return (
    <Floating style={style} float={float} enterDelay={enterDelay}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingVertical: space.s + 2,
          paddingLeft: space.m,
          paddingRight: space.l,
          borderRadius: radius.capsule,
          borderCurve: 'continuous',
          backgroundColor: colors.backgroundElevated,
          borderWidth: 1,
          borderColor: colors.border,
          boxShadow: colors.floatShadow,
        }}
      >
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotFill }} />
        <Text variant="subhead" color="secondaryLabel">{label}</Text>
        <Text style={{ ...font('600'), fontSize: 15, letterSpacing: -0.2, color: tone, fontVariant: ['tabular-nums'] }}>{amount}</Text>
      </View>
    </Floating>
  )
}

/**
 * Decorative welcome composition: chart shapes (pie, rising line, bars) in the brand colors
 * with a few money "chips" drifting over them. Purely visual — hidden from screen readers.
 * @param {{ chips: { label: string, amount: string, kind: 'income'|'expense' }[], style?: any }} props
 */
export default function WelcomeArt({ chips = [], style }) {
  const colors = useColors()
  const [box, setBox] = useState(null)
  const W = box?.width ?? 0
  const H = box?.height ?? 0
  // As wide as the art allows, but never taller than its box (a short phone's art is short)
  const pieSize = Math.min(W * 0.6, H * 1.05)

  return (
    <View
      style={style}
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {box ? (
        <>
          <Floating enterDelay={0} float={{ distance: 4, duration: 5200 }} style={{ right: -W * 0.16, top: H * 0.02 }}>
            <Pie
              size={pieSize}
              pulled={1}
              slices={[
                { value: 46, color: colors.tintFill },
                { value: 24, color: colors.expenseStrong },
                { value: 17, color: colors.accent },
                { value: 13, color: incomeSpectrum[2] },
              ]}
            />
          </Floating>

          <Animated.View entering={enter(80)} style={{ position: 'absolute', left: W * 0.05, top: -H * 0.02 }}>
            <RisingLine width={W * 0.46} height={H * 0.3} delay={150} />
          </Animated.View>

          <Animated.View entering={enter(120)} style={{ position: 'absolute', left: W * 0.07, bottom: H * 0.04 }}>
            <Bars maxHeight={H * 0.42} values={[0.38, 0.56, 0.44, 0.72, 1]} delay={200} />
          </Animated.View>

          {chips[0] ? (
            <Chip {...chips[0]} enterDelay={200} float={{ distance: 3, duration: 4000 }} style={{ left: W * 0.07, top: H * 0.3 }} />
          ) : null}
          {chips[1] ? (
            <Chip {...chips[1]} enterDelay={260} float={{ distance: 4, duration: 4600, delay: 300 }} style={{ right: W * 0.06, top: H * 0.58 }} />
          ) : null}
          {chips[2] ? (
            <Chip {...chips[2]} enterDelay={320} float={{ distance: 3, duration: 3600, delay: 700 }} style={{ left: W * 0.3, top: H * 0.8 }} />
          ) : null}
        </>
      ) : null}
    </View>
  )
}
