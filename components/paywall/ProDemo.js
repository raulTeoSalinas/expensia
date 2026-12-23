import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Text from '@components/Text'
import { ColorTile, Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { palette, inkOn } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import { easeOutFn } from './motion'

// The hero: Pro shown working, in a 6 s loop. The microphone pulses, a voice wave plays, "Café 85"
// types itself, turns into an expense card and drops into a short list. One clock (0 → 1) drives
// every part on the UI thread; each part reads its own window of it. Below FULL_MIN there is no
// room for the list: one row, where the typed text turns into the card in place.
const LOOP_MS = 6000
// With Reduce Motion, or before the loop starts: the end of the story, the card already in the list
const STILL = 0.935
export const HERO_MIN = 72
// The list needs its first row whole: input row, gap, one row and a little margin
export const FULL_MIN = 116
export const HERO_MAX = 210

const PAD = space.m
const INPUT_H = 44
const ROW_H = 44
const ROW_GAP = 6
const LIST_Y = PAD + INPUT_H + space.m
const BARS = 11

// 0 before a, 1 after b, linear in between
const seg = (t, a, b) => {
  'worklet'
  return Math.min(1, Math.max(0, (t - a) / (b - a)))
}
// Everything but the frame fades in at the start of each loop and out at its end
const shown = (t) => {
  'worklet'
  return seg(t, 0, 0.04) * (1 - seg(t, 0.94, 1))
}

function Ring({ clock, delay, color }) {
  const style = useAnimatedStyle(() => {
    const t = clock.get()
    const active = seg(t, 0.04, 0.08) * (1 - seg(t, 0.36, 0.4))
    const p = ((t * LOOP_MS + delay) % 900) / 900
    return {
      opacity: (1 - p) * 0.45 * active * shown(t),
      transform: [{ scale: 1 + p * 0.9 }],
    }
  })
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          width: INPUT_H,
          height: INPUT_H,
          borderRadius: INPUT_H / 2,
          backgroundColor: color,
        },
        style,
      ]}
    />
  )
}

function Bar({ clock, i, color }) {
  const style = useAnimatedStyle(() => {
    const t = clock.get()
    const level = 0.25 + 0.75 * Math.abs(Math.sin((t * LOOP_MS) / 150 + i * 0.75)) * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7)))
    return { transform: [{ scaleY: level }] }
  })
  return <Animated.View style={[{ width: 4, height: 28, borderRadius: 2, backgroundColor: color }, style]} />
}

// One typed letter, with the blinking cursor after it while it's the last one typed
function Char({ clock, at, until, children, style, cursorColor }) {
  const animated = useAnimatedStyle(() => ({
    opacity: seg(clock.get(), at, at + 0.012),
  }))
  const cursor = useAnimatedStyle(() => {
    const t = clock.get()
    return { opacity: t >= at && t < until && (t * LOOP_MS) % 600 < 380 ? 1 : 0 }
  })
  return (
    <View>
      <Animated.Text style={[style, animated]}>{children}</Animated.Text>
      <Animated.View
        style={[{ position: 'absolute', right: -2, top: '50%', marginTop: -9, width: 2, height: 18, borderRadius: 1, backgroundColor: cursorColor }, cursor]}
      />
    </View>
  )
}

function Row({ icon, md, color, name, category, amount, colors }) {
  return (
    <View
      style={{
        height: ROW_H,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingHorizontal: space.m,
        borderRadius: radius.l,
        borderCurve: 'continuous',
        backgroundColor: colors.surface,
      }}
    >
      <ColorTile color={color} size={28}>
        <Icon name={icon} md={md} size={14} color={inkOn(color)} />
      </ColorTile>
      <View style={{ flex: 1 }}>
        <Text variant="subhead" weight="bold" numberOfLines={1}>
          {name}
        </Text>
        <Text variant="caption" color="secondaryLabel" numberOfLines={1}>
          {category}
        </Text>
      </View>
      <Text variant="subhead" weight="bold" style={{ color: colors.expense, fontVariant: ['tabular-nums'] }}>
        {amount}
      </Text>
    </View>
  )
}

/**
 * The paywall's demo of dictating an expense. `height` between HERO_MIN and HERO_MAX; `running`
 * plays the loop (paywall on screen and no Reduce Motion), otherwise it holds its last frame.
 * VoiceOver reads one short line for it.
 */
export default function ProDemo({ height, running }) {
  const colors = useColors()
  const d = useTranslation().subscription.demo
  const clock = useSharedValue(STILL)
  const full = height >= FULL_MIN
  const inputY = full ? PAD : (height - INPUT_H) / 2
  const dropBy = full ? LIST_Y - inputY : 0

  useEffect(() => {
    if (!running) {
      cancelAnimation(clock)
      clock.set(STILL)
      return
    }
    clock.set(0)
    clock.set(withRepeat(withTiming(1, { duration: LOOP_MS, easing: Easing.linear }), -1, false))
    return () => cancelAnimation(clock)
  }, [running])

  const said = d.said
  const typeFrom = 0.43
  const typeStep = 0.15 / said.length
  const textStyle = { ...font('600'), fontSize: 17, color: colors.label }

  const content = useAnimatedStyle(() => ({ opacity: shown(clock.get()) }))
  const mic = useAnimatedStyle(() => {
    const t = clock.get()
    const active = seg(t, 0.04, 0.08) * (1 - seg(t, 0.36, 0.4))
    // Makes way for the card; in the full hero it comes back once the card has dropped
    const away = seg(t, 0.62, 0.66) - (full ? seg(t, 0.8, 0.86) : 0)
    return {
      opacity: 1 - away,
      transform: [{ scale: 1 + 0.06 * active * Math.sin((t * LOOP_MS) / 140) }],
    }
  })
  const wave = useAnimatedStyle(() => {
    const t = clock.get()
    return { opacity: seg(t, 0.08, 0.12) * (1 - seg(t, 0.38, 0.42)) }
  })
  const bubble = useAnimatedStyle(() => {
    const t = clock.get()
    const out = seg(t, 0.62, 0.67)
    return {
      opacity: seg(t, 0.4, 0.43) * (1 - out),
      transform: [{ scale: 0.96 + 0.04 * seg(t, 0.4, 0.43) - 0.04 * out }],
    }
  })
  const card = useAnimatedStyle(() => {
    const t = clock.get()
    const appear = seg(t, 0.62, 0.67)
    const drop = easeOutFn(seg(t, 0.68, 0.8))
    return {
      opacity: appear,
      transform: [{ translateY: drop * dropBy }, { scale: 0.96 + 0.04 * appear }, { rotate: `${Math.sin(drop * Math.PI) * (full ? 2 : 0)}deg` }],
    }
  })
  const glow = useAnimatedStyle(() => {
    const t = clock.get()
    return { opacity: seg(t, 0.78, 0.82) * (1 - seg(t, 0.84, 0.93)) }
  })
  const rows = useAnimatedStyle(() => ({
    transform: [{ translateY: easeOutFn(seg(clock.get(), 0.7, 0.8)) * (ROW_H + ROW_GAP) }],
  }))

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={d.a11y}
      style={{
        height,
        borderRadius: radius.xl,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.separator,
      }}
    >
      {full ? (
        <Text
          variant="caption"
          weight="bold"
          color="tertiaryLabel"
          style={{
            position: 'absolute',
            right: PAD + 2,
            top: PAD - 2,
            letterSpacing: 1,
          }}
        >
          {d.label}
        </Text>
      ) : null}
      <Animated.View style={[{ flex: 1 }, content]}>
        {/* The list the new expense lands in */}
        {full ? (
          <Animated.View
            style={[
              {
                position: 'absolute',
                left: PAD,
                right: PAD,
                top: LIST_Y,
                gap: ROW_GAP,
              },
              rows,
            ]}
          >
            {d.rows.map(([name, category, amount], i) => (
              <Row key={name} name={name} category={category} amount={amount} colors={colors} {...ROW_STYLE[i]} />
            ))}
          </Animated.View>
        ) : null}

        {/* Listening, then typing */}
        <View
          style={{
            position: 'absolute',
            left: PAD,
            right: PAD,
            top: inputY,
            height: INPUT_H,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
          }}
        >
          <View
            style={{
              width: INPUT_H,
              height: INPUT_H,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ring clock={clock} delay={0} color={colors.tintFill} />
            <Ring clock={clock} delay={450} color={colors.tintFill} />
            <Animated.View
              style={[
                {
                  width: INPUT_H,
                  height: INPUT_H,
                  borderRadius: INPUT_H / 2,
                  backgroundColor: colors.tintFill,
                  alignItems: 'center',
                  justifyContent: 'center',
                },
                mic,
              ]}
            >
              <Icon name="mic.fill" md="mic" size={20} color={colors.onTint} />
            </Animated.View>
          </View>
          <View style={{ flex: 1, height: INPUT_H, justifyContent: 'center' }}>
            <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4 }, wave]}>
              {Array.from({ length: BARS }, (_, i) => (
                <Bar key={i} clock={clock} i={i} color={colors.tint} />
              ))}
            </Animated.View>
            <Animated.View
              style={[
                {
                  position: 'absolute',
                  left: 0,
                  flexDirection: 'row',
                  alignItems: 'center',
                  height: 36,
                  paddingHorizontal: space.m,
                  borderRadius: radius.capsule,
                  backgroundColor: colors.tintWash,
                  borderWidth: 1,
                  borderColor: colors.separator,
                },
                bubble,
              ]}
            >
              {said.split('').map((ch, i) => (
                <Char
                  key={i}
                  clock={clock}
                  at={typeFrom + i * typeStep}
                  until={i === said.length - 1 ? 0.62 : typeFrom + (i + 1) * typeStep}
                  style={textStyle}
                  cursorColor={colors.tint}
                >
                  {ch}
                </Char>
              ))}
            </Animated.View>
          </View>
        </View>

        {/* The expense it becomes */}
        {/* On the screen's own color: it passes over the list's rows, which mustn't show through */}
        <Animated.View
          style={[
            { position: 'absolute', left: PAD, right: PAD, top: inputY, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.background },
            card,
          ]}
        >
          <Row name={d.name} category={d.category} amount={d.amount} colors={colors} icon="cup.and.saucer.fill" md="local_cafe" color={palette.coralSoft} />
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                inset: 0,
                borderRadius: radius.l,
                borderCurve: 'continuous',
                borderWidth: 1.5,
                borderColor: colors.tint,
                boxShadow: `0 0 14px ${colors.tintWash}`,
              },
              glow,
            ]}
          />
        </Animated.View>
      </Animated.View>
    </View>
  )
}

const ROW_STYLE = [
  { icon: 'cart.fill', md: 'shopping_cart', color: palette.tealSoft },
  { icon: 'fuelpump.fill', md: 'local_gas_station', color: palette.lavender },
]
