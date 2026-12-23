import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Text from '@components/Text'
import { ColorTile, Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import Category from '@utils/category'
import { symbolFor } from '@utils/symbols'
import { categoryColor, categoryInk } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import { easeOutFn } from './motion'

// The hero: Pro shown working, two 6 s scenes in a 12 s loop. First the voice: the microphone
// pulses, a voice wave plays, "Café 85" types itself. Then a photo: a receipt slides in, gets
// framed and photographed, and a scan line reads it. Each ends the same way: the expense becomes a
// card that drops into a short list. One clock (0 → 1) drives every part on the UI thread; each
// scene reads its own half of it, and each part its own window of that half. Below FULL_MIN there
// is no room for the list: one row, where the card appears in place.
const LOOP_MS = 12000
const SCENE_MS = LOOP_MS / 2
const VOICE = 0
const PHOTO = 1
// With Reduce Motion, or before the loop starts: the end of the voice scene, its card in the list
const STILL = 0.4675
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
const TICKET_W = 172
// A receipt is paper whatever the theme
const PAPER = '#fbfaf5'
const PAPER_INK = '#1d2a2e'
const PAPER_FAINT = 'rgba(29, 42, 46, 0.18)'

// 0 before a, 1 after b, linear in between
const seg = (t, a, b) => {
  'worklet'
  return Math.min(1, Math.max(0, (t - a) / (b - a)))
}
// A scene's own time, 0 → 1 over its half of the loop: 0 before it, 1 after it
const local = (t, scene) => {
  'worklet'
  return seg(t, scene * 0.5, scene * 0.5 + 0.5)
}
// A scene fades in at its start and out at its end, so it's hidden during the other one
const shown = (s) => {
  'worklet'
  return seg(s, 0, 0.04) * (1 - seg(s, 0.94, 1))
}

function Ring({ clock, delay, color }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    const active = seg(s, 0.04, 0.08) * (1 - seg(s, 0.36, 0.4))
    const p = ((s * SCENE_MS + delay) % 900) / 900
    return {
      opacity: (1 - p) * 0.45 * active,
      transform: [{ scale: 1 + p * 0.9 }],
    }
  })
  return <Animated.View style={[{ position: 'absolute', width: INPUT_H, height: INPUT_H, borderRadius: INPUT_H / 2, backgroundColor: color }, style]} />
}

function Bar({ clock, i, color }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    const level = 0.25 + 0.75 * Math.abs(Math.sin((s * SCENE_MS) / 150 + i * 0.75)) * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7)))
    return { transform: [{ scaleY: level }] }
  })
  return <Animated.View style={[{ width: 4, height: 28, borderRadius: 2, backgroundColor: color }, style]} />
}

// One typed letter, with the blinking cursor after it while it's the last one typed
function Char({ clock, at, until, children, style, cursorColor }) {
  const animated = useAnimatedStyle(() => ({
    opacity: seg(local(clock.get(), VOICE), at, at + 0.012),
  }))
  const cursor = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    return { opacity: s >= at && s < until && (s * SCENE_MS) % 600 < 380 ? 1 : 0 }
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

// An expense as the app lists it, with the category's own icon and color
function Row({ entry: [name, categoryId, amount], colors, lang }) {
  const category = Category.find((c) => c.id === categoryId)
  const symbol = symbolFor(category?.icon)
  const fill = categoryColor({ id: categoryId, type: 'e' })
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
      <ColorTile color={fill} size={28}>
        <Icon name={symbol?.sf} md={symbol?.md} size={14} color={categoryInk({ id: categoryId, type: 'e' })} />
      </ColorTile>
      <View style={{ flex: 1 }}>
        <Text variant="subhead" weight="bold" numberOfLines={1}>
          {name}
        </Text>
        <Text variant="caption" color="secondaryLabel" numberOfLines={1}>
          {lang === 'en' ? category?.nameEN : category?.nameES}
        </Text>
      </View>
      <Text variant="subhead" weight="bold" style={{ color: colors.expense, fontVariant: ['tabular-nums'] }}>
        {amount}
      </Text>
    </View>
  )
}

// The round button a scene starts from (microphone, camera). It makes way for the card, and in the
// full hero comes back once the card has dropped.
function Lead({ clock, scene, full, icon, md, colors, children }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    const away = seg(s, 0.57, 0.61) - (full ? seg(s, 0.8, 0.86) : 0)
    // The voice: pulses while listening. The photo: a press when the picture is taken.
    const pulse =
      scene === VOICE ? 0.06 * seg(s, 0.04, 0.08) * (1 - seg(s, 0.36, 0.4)) * Math.sin((s * SCENE_MS) / 140) : -0.12 * Math.sin(seg(s, 0.3, 0.36) * Math.PI)
    return { opacity: 1 - away, transform: [{ scale: 1 + pulse }] }
  })
  return (
    <View style={{ width: INPUT_H, height: INPUT_H, alignItems: 'center', justifyContent: 'center' }}>
      {children}
      <Animated.View
        style={[
          { width: INPUT_H, height: INPUT_H, borderRadius: INPUT_H / 2, backgroundColor: colors.tintFill, alignItems: 'center', justifyContent: 'center' },
          style,
        ]}
      >
        <Icon name={icon} md={md} size={20} color={colors.onTint} />
      </Animated.View>
    </View>
  )
}

// The list the scene's expense lands in. Its rows move down to make room before the card lands, so
// the card never passes over a row's text.
function List({ clock, scene, entries, colors, lang }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: easeOutFn(seg(local(clock.get(), scene), 0.64, 0.74)) * (ROW_H + ROW_GAP) }],
  }))
  return (
    <Animated.View style={[{ position: 'absolute', left: PAD, right: PAD, top: LIST_Y, gap: ROW_GAP }, style]}>
      {entries.map((entry) => (
        <Row key={entry[0]} entry={entry} colors={colors} lang={lang} />
      ))}
    </Animated.View>
  )
}

// The expense the scene ends with: appears where the input was, drops into the list's first slot
// and glows once it's there. Opaque, and drawn over the list.
function Drop({ clock, scene, top, dropBy, tilt, entry, colors, lang }) {
  const card = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    const appear = seg(s, 0.62, 0.67)
    const drop = easeOutFn(seg(s, 0.68, 0.8))
    return {
      opacity: appear,
      transform: [{ translateY: drop * dropBy }, { scale: 0.96 + 0.04 * appear }, { rotate: `${Math.sin(drop * Math.PI) * tilt}deg` }],
    }
  })
  const glow = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    return { opacity: seg(s, 0.78, 0.82) * (1 - seg(s, 0.84, 0.93)) }
  })
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: PAD, right: PAD, top, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.background },
        card,
      ]}
    >
      <Row entry={entry} colors={colors} lang={lang} />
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
  )
}

// One corner of the camera's frame around the receipt
function Corner({ at }) {
  return <View style={[{ position: 'absolute', width: 12, height: 12 }, at]} />
}

// The receipt being photographed: it slides in, the camera frames it, a flash takes the picture,
// a scan line reads it and the total lights up.
function Ticket({ clock, colors, t, amount }) {
  const paper = useAnimatedStyle(() => {
    const s = local(clock.get(), PHOTO)
    const enter = easeOutFn(seg(s, 0.04, 0.14))
    const out = seg(s, 0.57, 0.61)
    return { opacity: enter * (1 - out), transform: [{ translateX: (1 - enter) * 28 }, { scale: 1 - 0.04 * out }] }
  })
  const frame = useAnimatedStyle(() => {
    const s = local(clock.get(), PHOTO)
    const on = seg(s, 0.16, 0.24)
    return { opacity: on * (1 - seg(s, 0.34, 0.38)), transform: [{ scale: 1.14 - 0.14 * easeOutFn(on) }] }
  })
  const flash = useAnimatedStyle(() => {
    const s = local(clock.get(), PHOTO)
    return { opacity: 0.9 * seg(s, 0.3, 0.32) * (1 - seg(s, 0.32, 0.4)) }
  })
  const scan = useAnimatedStyle(() => {
    const s = local(clock.get(), PHOTO)
    const p = seg(s, 0.4, 0.54)
    return { opacity: seg(s, 0.4, 0.42) * (1 - seg(s, 0.52, 0.55)), transform: [{ translateY: p * (INPUT_H - 4) }] }
  })
  const total = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), PHOTO), 0.5, 0.56) }))
  const corner = { borderColor: colors.tint }
  return (
    <Animated.View style={[{ width: TICKET_W, height: INPUT_H }, paper]}>
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.s + 2,
          borderRadius: 6,
          backgroundColor: PAPER,
          overflow: 'hidden',
          boxShadow: '0 1px 4px rgba(0, 0, 0, 0.18)',
        }}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" weight="bold" numberOfLines={1} style={{ color: PAPER_INK, letterSpacing: 0.6, fontSize: 10, lineHeight: 12 }}>
            {t.store}
          </Text>
          <View style={{ width: '80%', height: 3, borderRadius: 1.5, backgroundColor: PAPER_FAINT }} />
          <View style={{ width: '55%', height: 3, borderRadius: 1.5, backgroundColor: PAPER_FAINT }} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Animated.View
            style={[{ position: 'absolute', inset: -3, borderRadius: 4, backgroundColor: colors.tintWash, borderWidth: 1, borderColor: colors.tint }, total]}
          />
          <Text variant="caption" weight="bold" style={{ color: PAPER_INK, fontSize: 9, lineHeight: 11, letterSpacing: 0.6 }}>
            {t.total}
          </Text>
          <Text weight="bold" style={{ color: PAPER_INK, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] }}>
            {amount}
          </Text>
        </View>
        <Animated.View
          style={[{ position: 'absolute', left: 0, right: 0, top: 2, height: 2, backgroundColor: colors.tint, boxShadow: `0 0 8px ${colors.tint}` }, scan]}
        />
        <Animated.View style={[{ position: 'absolute', inset: 0, backgroundColor: '#ffffff' }, flash]} />
      </View>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', inset: -5 }, frame]}>
        <Corner at={[corner, { left: 0, top: 0, borderLeftWidth: 2, borderTopWidth: 2, borderTopLeftRadius: 4 }]} />
        <Corner at={[corner, { right: 0, top: 0, borderRightWidth: 2, borderTopWidth: 2, borderTopRightRadius: 4 }]} />
        <Corner at={[corner, { left: 0, bottom: 0, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 4 }]} />
        <Corner at={[corner, { right: 0, bottom: 0, borderRightWidth: 2, borderBottomWidth: 2, borderBottomRightRadius: 4 }]} />
      </Animated.View>
    </Animated.View>
  )
}

/**
 * The paywall's demo of recording an expense by voice and by photo. `height` between HERO_MIN and
 * HERO_MAX; `running` plays the loop (paywall on screen and no Reduce Motion), otherwise it holds
 * the voice scene's last frame. VoiceOver reads one short line for both scenes.
 */
export default function ProDemo({ height, running }) {
  const colors = useColors()
  const lang = useLanguage()
  const d = useTranslation().subscription.demo
  const clock = useSharedValue(STILL)
  const full = height >= FULL_MIN
  const inputY = full ? PAD : (height - INPUT_H) / 2
  const dropBy = full ? LIST_Y - inputY : 0
  const tilt = full ? 2 : 0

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

  const voiceScene = useAnimatedStyle(() => ({ opacity: shown(local(clock.get(), VOICE)) }))
  const photoScene = useAnimatedStyle(() => ({ opacity: shown(local(clock.get(), PHOTO)) }))
  const wave = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    return { opacity: seg(s, 0.08, 0.12) * (1 - seg(s, 0.38, 0.42)) }
  })
  // The "example" badge steps aside while a card sits in the top row, under it
  const badge = useAnimatedStyle(() => {
    const t = clock.get()
    const under = (s) => seg(s, 0.58, 0.62) * (1 - seg(s, 0.74, 0.8))
    return { opacity: 1 - Math.max(under(local(t, VOICE)), under(local(t, PHOTO))) }
  })
  const bubble = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    const out = seg(s, 0.57, 0.61)
    return {
      opacity: seg(s, 0.4, 0.43) * (1 - out),
      transform: [{ scale: 0.96 + 0.04 * seg(s, 0.4, 0.43) - 0.04 * out }],
    }
  })

  const row = { position: 'absolute', left: PAD, right: PAD, top: inputY, height: INPUT_H, flexDirection: 'row', alignItems: 'center', gap: space.m }
  const scene = { position: 'absolute', inset: 0 }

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
        <Animated.View style={[{ position: 'absolute', right: PAD + 2, top: PAD - 2 }, badge]}>
          <Text variant="caption" weight="bold" color="tertiaryLabel" style={{ letterSpacing: 1 }}>
            {d.label}
          </Text>
        </Animated.View>
      ) : null}

      {/* Said: listening, then typing */}
      <Animated.View style={[scene, voiceScene]}>
        {full ? <List clock={clock} scene={VOICE} entries={d.rows} colors={colors} lang={lang} /> : null}
        <View style={row}>
          <Lead clock={clock} scene={VOICE} full={full} icon="mic.fill" md="mic" colors={colors}>
            <Ring clock={clock} delay={0} color={colors.tintFill} />
            <Ring clock={clock} delay={450} color={colors.tintFill} />
          </Lead>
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
                  until={i === said.length - 1 ? 0.57 : typeFrom + (i + 1) * typeStep}
                  style={textStyle}
                  cursorColor={colors.tint}
                >
                  {ch}
                </Char>
              ))}
            </Animated.View>
          </View>
        </View>
        <Drop clock={clock} scene={VOICE} top={inputY} dropBy={dropBy} tilt={tilt} entry={d.voice} colors={colors} lang={lang} />
      </Animated.View>

      {/* Photographed: a receipt framed, taken and read */}
      <Animated.View style={[scene, photoScene]}>
        {full ? <List clock={clock} scene={PHOTO} entries={[d.voice, d.rows[0]]} colors={colors} lang={lang} /> : null}
        <View style={row}>
          <Lead clock={clock} scene={PHOTO} full={full} icon="camera.fill" md="photo_camera" colors={colors} />
          <Ticket clock={clock} colors={colors} t={d.ticket} amount={d.photo[2]} />
        </View>
        <Drop clock={clock} scene={PHOTO} top={inputY} dropBy={dropBy} tilt={tilt} entry={d.photo} colors={colors} lang={lang} />
      </Animated.View>
    </View>
  )
}
