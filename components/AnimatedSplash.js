import { useEffect, useRef, useState } from 'react'
import { Image, Text as RNText, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
    withTiming,
} from 'react-native-reanimated'
import * as SplashScreen from 'expo-splash-screen'
import { useColors } from '@context/themeContext'
import { font } from '@theme/tokens'

// Must match the native splash (app.json → expo-splash-screen): the same image, 200pt, centered on
// the canvas color. The overlay's first frame is pixel-identical, so the hand-off can't be seen.
const NATIVE_LOGO = 200
const splashLogo = require('../assets/splash-icon.png')

// The big "e" spins down into the first letter of the wordmark; these mirror components/Wordmark.
const WORD = 52
const MARK = Math.round(WORD * 0.62)
const BASELINE = 0.315
const GAP = 0.03

const ENTER_MS = 800
const SETTLE_MS = 150 // let the first screen finish mounting under the overlay
const HOLD_MS = ENTER_MS + 380 // spin + wordmark reveal + a beat to read it
const EXIT_MS = 380

/** Soft colored light drifting slowly behind the logo. */
function Blob({ color, size, x, y, dx, dy, period, appear }) {
  const drift = useSharedValue(0)
  useEffect(() => {
    drift.value = withRepeat(withTiming(1, { duration: period, easing: Easing.inOut(Easing.sin) }), -1, true)
  }, [drift, period])
  const style = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [{ translateX: drift.value * dx }, { translateY: drift.value * dy }, { scale: 0.85 + appear.value * 0.15 }],
  }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          experimental_backgroundImage: `radial-gradient(circle at center, ${color[0]} 0%, ${color[1]} 70%)`,
        },
        style,
      ]}
    />
  )
}

/**
 * Animated launch screen drawn over the app. It starts as an exact copy of the static native splash,
 * hides the native one, then plays: colored light fades in behind, the logo spins down into the "e"
 * of the wordmark and "xpensia" slides out from behind it. Once the app is `ready` (and the entrance
 * has played) it fades away and calls `onDone`.
 * @param {{ ready: boolean, onDone: () => void }} props
 */
export default function AnimatedSplash({ ready, onDone }) {
  const { width: W, height: H } = useWindowDimensions()
  const colors = useColors()
  const reduceMotion = useReducedMotion()

  const appear = useSharedValue(0) // background light + gradient
  const travel = useSharedValue(0) // logo: big centered → wordmark "e"
  const reveal = useSharedValue(0) // "xpensia" sliding out
  const exit = useSharedValue(0)

  const [imageReady, setImageReady] = useState(false)
  const [target, setTarget] = useState(null) // where the wordmark's "e" sits, relative to screen center
  const [wordWidth, setWordWidth] = useState(0)
  const [entered, setEntered] = useState(false)
  const started = useRef(false)

  // Hand off from the native splash only once our copy is actually on screen
  useEffect(() => {
    if (imageReady) SplashScreen.hideAsync().catch(() => {})
  }, [imageReady])
  // Never leave the native splash stuck if the image load event goes missing
  useEffect(() => {
    const id = setTimeout(() => setImageReady(true), 1500)
    return () => clearTimeout(id)
  }, [])

  // The lights can start right away; the logo waits until the app is ready and the first screen has
  // mounted underneath, because mounting it blocks the UI thread and would freeze the spin mid-way.
  useEffect(() => {
    if (imageReady) appear.value = withTiming(1, { duration: 700, easing: Easing.out(Easing.quad) })
  }, [imageReady, appear])

  // The entrance plays once. Its timers live in a ref and are cleared only on unmount, not when a value
  // the effect reads changes while they wait (a resize during launch, the Duo opening or closing, used
  // to do that): cancelling them then left the splash up forever, since the entrance never starts twice.
  const timers = useRef({ raf: 0, id: 0 })
  const canStart = imageReady && ready && !!target && wordWidth > 0
  useEffect(() => {
    if (!canStart || started.current) return
    started.current = true
    const t = timers.current
    t.raf = requestAnimationFrame(() => {
      t.id = setTimeout(() => {
        if (reduceMotion) {
          // No travel: the big logo fades out while the wordmark fades in
          travel.value = 1
          reveal.value = withTiming(1, { duration: 300 })
        } else {
          travel.value = withTiming(1, { duration: ENTER_MS, easing: Easing.inOut(Easing.cubic) })
          reveal.value = withDelay(ENTER_MS * 0.7, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }))
        }
        t.id = setTimeout(() => setEntered(true), HOLD_MS)
      }, SETTLE_MS)
    })
  }, [canStart, reduceMotion, travel, reveal])
  useEffect(() => {
    const t = timers.current
    return () => {
      cancelAnimationFrame(t.raf)
      clearTimeout(t.id)
    }
  }, [])

  // Fade out once; a later change of `ready` or `onDone` must not start the exit (or call onDone) again
  const exiting = useRef(false)
  useEffect(() => {
    if (!entered || exiting.current) return
    exiting.current = true
    exit.value = withTiming(1, { duration: EXIT_MS, easing: Easing.in(Easing.quad) }, (finished) => {
      if (finished) runOnJS(onDone)()
    })
  }, [entered, exit, onDone])

  const scaleTo = MARK / NATIVE_LOGO
  const logoStyle = useAnimatedStyle(() => {
    const t = travel.value
    // A small anticipation dip before the spin, so it feels thrown rather than slid
    const dip = 1 - 0.08 * Math.sin(Math.min(t * 4, 1) * Math.PI)
    const scale = (1 + (scaleTo - 1) * t) * dip
    if (reduceMotion) return { opacity: 1 - reveal.value, transform: [] }
    return {
      transform: [
        { translateX: (target?.x ?? 0) * t },
        { translateY: (target?.y ?? 0) * t },
        { rotate: `${-360 * t}deg` },
        { scale },
      ],
    }
  })
  const wordStyle = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [{ translateX: -wordWidth * (1 - reveal.value) * 0.6 }],
  }))
  const layerStyle = useAnimatedStyle(() => ({ opacity: appear.value }))
  const rootStyle = useAnimatedStyle(() => ({ opacity: 1 - exit.value }))
  const contentStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + exit.value * 0.08 }] }))

  const text = { ...font('600'), fontSize: WORD, lineHeight: WORD * 1.25, letterSpacing: -0.03 * WORD, color: colors.label }
  const size = Math.max(W, H) * 0.8

  return (
    <Animated.View pointerEvents={entered ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, zIndex: 1000 }, rootStyle]}>
      {/* Background: the app's own canvas gradient plus three slow lights in the brand colors */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, layerStyle]}>
        <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: colors.canvas }]} />
      </Animated.View>
      <Blob appear={appear} color={colors.splashLights[0]} size={size} x={W * 0.1} y={H * 0.18} dx={W * 0.12} dy={H * 0.05} period={5200} />
      <Blob appear={appear} color={colors.splashLights[1]} size={size * 0.9} x={W * 0.95} y={H * 0.5} dx={-W * 0.1} dy={H * 0.08} period={6100} />
      <Blob appear={appear} color={colors.splashLights[2]} size={size * 0.75} x={W * 0.3} y={H * 0.92} dx={W * 0.14} dy={-H * 0.06} period={4700} />

      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, contentStyle]}>
        {/* The wordmark's final layout; the "e" slot is empty because the flying logo lands in it */}
        <View
          style={{ flexDirection: 'row', alignItems: 'flex-end' }}
          onLayout={(e) => {
            // The row is centered on the screen, so where the "e" slot sits relative to the center depends
            // only on the row's own size. Reading the window size here instead could pair a new layout with
            // the old size while the window is resizing, and the logo would land beside the wordmark.
            const { width, height } = e.nativeEvent.layout
            const x = MARK / 2 - width / 2
            const y = height / 2 - WORD * BASELINE - MARK / 2
            setTarget((t) => (t && t.x === x && t.y === y ? t : { x, y }))
          }}
        >
          <View style={{ width: MARK, height: MARK, marginBottom: WORD * BASELINE, marginRight: WORD * GAP }} />
          <View style={{ overflow: 'hidden' }}>
            <Animated.View style={wordStyle} onLayout={(e) => setWordWidth(e.nativeEvent.layout.width)}>
              <RNText style={text} allowFontScaling={false}>
                xpensia
              </RNText>
            </Animated.View>
          </View>
        </View>

        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: W / 2 - NATIVE_LOGO / 2, top: H / 2 - NATIVE_LOGO / 2 }, logoStyle]}>
          <Image source={splashLogo} onLoad={() => setImageReady(true)} style={{ width: NATIVE_LOGO, height: NATIVE_LOGO }} resizeMode="contain" />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  )
}
