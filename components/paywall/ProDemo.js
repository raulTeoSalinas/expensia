import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Text from '@components/Text'
import { McpRecorded } from '@components/McpSummaryWidget'
import Wordmark from '@components/Wordmark'
import { MCP_ENABLED } from '@constants/features'
import { ColorTile, Icon, LiquidOrb } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import Category from '@utils/category'
import { symbolFor } from '@utils/symbols'
import { categoryColor, categoryInk, palette } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import { easeOutFn } from './motion'

// The demo: Pro shown working, four short scenes in a loop, each ending with the result.
//   1. Said: the microphone pulses, a voice wave plays, "Café 85" types itself.
//   2. Photographed: a receipt is framed, a flash takes it and a scan line reads it.
//   3. Imported: a bank statement is read and several expenses land in the list at once.
//   4. Elsewhere (only with the MCP switch on): in a neutral chat frame labeled "In ChatGPT,
//      Claude and more", a question gets Expensia's summary card as the answer; every other loop, a
//      request to record an expense gets Expensia's "Registrado" line instead.
//   5. Asked (4th with the switch off): a question types itself, the orb thinks and answers with
//      an amount. Last, like its line ("300 créditos de IA al mes") at the bottom of the list.
// The scenes go in the order of the paywall's benefits, so the lit line walks down the list.
// One clock (0 → 1) drives every part on the UI thread; each scene reads its own share of it,
// and each part its own window of that share. The paywall shares the clock to light the
// benefit the scene shows. Below FULL_MIN there is no room for the list: one row, where each
// scene plays in place.
const VOICE = 0
const PHOTO = 1
const STATEMENT = 2
// The MCP's scene plays only with the switch on, before the chat; off, the loop is the four of
// today (its index then points past the loop, where nothing plays)
const MCP = MCP_ENABLED ? 3 : 99
const CHAT = MCP_ENABLED ? 4 : 3
const SCENES = MCP_ENABLED ? 5 : 4
const SCENE_MS = 4500
const LOOP_MS = SCENE_MS * SCENES
// With Reduce Motion, or before the loop starts: the end of the voice scene, its card in the list
const STILL = 0.9 / SCENES
// Clock time two scenes overlap: the next one comes in while the last one leaves, so the box is
// never empty
const FADE = 0.02
export const HERO_MIN = 72
// The list needs its first row whole: input row, gap, one row and a little margin
export const FULL_MIN = 116
export const HERO_MAX = 210

const PAD = space.m
const INPUT_H = 44
const ROW_H = 44
const ROW_GAP = 6
const SLOT = ROW_H + ROW_GAP
const LIST_Y = PAD + INPUT_H + space.m
const BARS = 11
const PAPER_W = 172
// Room the "Example" badge keeps in the top right corner
const BADGE_ROOM = 76
// A receipt or a statement is paper whatever the theme
const PAPER = '#fbfaf5'
const PAPER_INK = '#1d2a2e'
const PAPER_FAINT = 'rgba(29, 42, 46, 0.18)'
// When each expense of a scene lands in the list (scene time)
const LANDS = { [VOICE]: [0.68], [PHOTO]: [0.68], [STATEMENT]: [0.5, 0.6, 0.7] }

// 0 before a, 1 after b, linear in between
const seg = (t, a, b) => {
  'worklet'
  return Math.min(1, Math.max(0, (t - a) / (b - a)))
}
// A scene's own time, 0 → 1 over its share of the loop: 0 before it, 1 after it. The first
// scene is already at its start while it fades in at the end of the loop.
const local = (t, scene) => {
  'worklet'
  if (scene === 0 && t > 1 - FADE) return 0
  return seg(t, scene / SCENES, (scene + 1) / SCENES)
}
// How much of a scene shows: it fades in during the last moment of the scene before it, and out
// during its own last moment while the next one comes in
const visible = (t, scene) => {
  'worklet'
  const end = (scene + 1) / SCENES
  if (scene === 0 && t > 1 - FADE) return seg(t, 1 - FADE, 1)
  return seg(t, scene / SCENES - FADE, scene / SCENES) * (1 - seg(t, end - FADE, end))
}
// How far the list has moved down by scene time s, in slots: one per expense landed
const landed = (s, lands) => {
  'worklet'
  let slots = 0
  for (let i = 0; i < lands.length; i++) slots += easeOutFn(seg(s, lands[i] - 0.04, lands[i] + 0.06))
  return slots
}

/** The demo's clock: plays its loop while `running`, else holds the still frame. */
export function useDemoClock(running) {
  const clock = useSharedValue(STILL)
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
  return clock
}

// The benefit each scene shows: the paywall lights it while its scene plays
const SCENES_OF = { voice: [VOICE], photo: [PHOTO], capture: [VOICE, PHOTO], pdf: [STATEMENT], credits: [CHAT], mcp: MCP_ENABLED ? [MCP] : [] }
export const scenesOf = (benefit) => SCENES_OF[benefit] ?? []
/** 0..1: how much one of `scenes` is playing at clock time t */
export const sceneLight = (t, scenes) => {
  'worklet'
  let v = 0
  for (let i = 0; i < scenes.length; i++) {
    const s = local(t, scenes[i])
    v = Math.max(v, seg(s, 0.02, 0.1) * (1 - seg(s, 0.88, 0.96)))
  }
  return v
}

function Ring({ clock, delay, color }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    const active = seg(s, 0.04, 0.08) * (1 - seg(s, 0.36, 0.4))
    const p = ((s * SCENE_MS + delay) % 900) / 900
    return { opacity: (1 - p) * 0.45 * active, transform: [{ scale: 1 + p * 0.9 }] }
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
function Char({ clock, scene, at, until, children, style, cursorColor }) {
  const animated = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), scene), at, at + 0.012) }))
  const cursor = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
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

// Text that types itself, letter by letter, from scene time `from` to `to`; the cursor stays
// after the last letter until `end`
function Typed({ clock, scene, text, from, to, end, style, cursorColor }) {
  const step = (to - from) / text.length
  return text.split('').map((ch, i) => (
    <Char
      key={i}
      clock={clock}
      scene={scene}
      at={from + i * step}
      until={i === text.length - 1 ? end : from + (i + 1) * step}
      style={style}
      cursorColor={cursorColor}
    >
      {ch}
    </Char>
  ))
}

// An expense as the app lists it, with the category's own icon and color
function Row({ entry: [name, categoryId, amount], colors, lang }) {
  const category = Category.find((c) => c.id === categoryId)
  const symbol = symbolFor(category?.icon)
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
      <ColorTile color={categoryColor({ id: categoryId, type: 'e' })} size={28}>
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

// The round button a scene starts from (microphone, camera, document). It stays: the expenses
// are opaque and pass over it, and the row is never left empty between them.
function Lead({ clock, scene, icon, md, colors, children }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    // The voice pulses while listening; the camera gives a press when the picture is taken
    let pulse = 0
    if (scene === VOICE) pulse = 0.06 * seg(s, 0.04, 0.08) * (1 - seg(s, 0.36, 0.4)) * Math.sin((s * SCENE_MS) / 140)
    if (scene === PHOTO) pulse = -0.12 * Math.sin(seg(s, 0.3, 0.36) * Math.PI)
    return { transform: [{ scale: 1 + pulse }] }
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

// The list a scene's expenses land in. Its rows move down to make room before each lands, so a
// card never passes over a row's text.
function List({ clock, scene, entries, colors, lang }) {
  const lands = LANDS[scene]
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: landed(local(clock.get(), scene), lands) * SLOT }] }))
  return (
    <Animated.View style={[{ position: 'absolute', left: PAD, right: PAD, top: LIST_Y, gap: ROW_GAP }, style]}>
      {entries.map((entry) => (
        <Row key={entry[0]} entry={entry} colors={colors} lang={lang} />
      ))}
    </Animated.View>
  )
}

// One expense a scene ends with: appears where the input was, drops into the list's first slot
// at `land` and moves down as the `later` ones land. Opaque, and drawn over the list. With
// `glow` its border lights once it's there.
function Drop({ clock, scene, land, later, follows, top, dropBy, glow, entry, colors, lang }) {
  const card = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    // In one row a card that `follows` another waits until that one has slid out of the row
    const appear = follows && !dropBy ? seg(s, land + 0.02, land + 0.06) : seg(s, land - 0.06, land - 0.01)
    const drop = easeOutFn(seg(s, land, land + 0.12))
    return {
      opacity: appear,
      transform: [{ translateY: drop * dropBy + landed(s, later) * SLOT }, { scale: 0.96 + 0.04 * appear }],
    }
  })
  const ring = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    return { opacity: glow ? seg(s, land + 0.08, land + 0.12) * (1 - seg(s, land + 0.14, land + 0.2)) : 0 }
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
          ring,
        ]}
      />
    </Animated.View>
  )
}

// One corner of the camera's frame around the receipt
function Corner({ at }) {
  return <View style={[{ position: 'absolute', width: 12, height: 12 }, at]} />
}

// A sheet of paper in the input row: slides in, and makes way at `out`
function Paper({ clock, scene, out, children }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    const enter = easeOutFn(seg(s, 0.04, 0.14))
    const gone = seg(s, out, out + 0.04)
    return { opacity: enter * (1 - gone), transform: [{ translateX: (1 - enter) * 28 }, { scale: 1 - 0.04 * gone }] }
  })
  return <Animated.View style={[{ width: PAPER_W, height: INPUT_H }, style]}>{children}</Animated.View>
}

const SHEET = {
  flex: 1,
  flexDirection: 'row',
  alignItems: 'center',
  gap: space.s,
  paddingHorizontal: space.s + 2,
  borderRadius: 6,
  backgroundColor: PAPER,
  overflow: 'hidden',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.18)',
}

// The receipt being photographed: the camera frames it, a flash takes the picture, a scan line
// reads it and the total lights up
function Ticket({ clock, colors, t, amount }) {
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
    return { opacity: seg(s, 0.4, 0.42) * (1 - seg(s, 0.52, 0.55)), transform: [{ translateY: seg(s, 0.4, 0.54) * (INPUT_H - 4) }] }
  })
  const total = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), PHOTO), 0.5, 0.56) }))
  const corner = { borderColor: colors.tint }
  return (
    <Paper clock={clock} scene={PHOTO} out={0.57}>
      <View style={SHEET}>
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
    </Paper>
  )
}

// One line of the statement: lights up as the scan passes over it
function StatementLine({ clock, at, width, color }) {
  const style = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), STATEMENT), at, at + 0.04) }))
  return (
    <View style={{ width, height: 3, borderRadius: 1.5, backgroundColor: PAPER_FAINT }}>
      <Animated.View style={[{ position: 'absolute', inset: 0, borderRadius: 1.5, backgroundColor: color }, style]} />
    </View>
  )
}

// The bank statement being imported: a scan line runs down it twice and its lines light up as
// they're read
function Statement({ clock, colors, t }) {
  const scan = useAnimatedStyle(() => {
    const s = local(clock.get(), STATEMENT)
    const p = (seg(s, 0.12, 0.36) * 2) % 1
    return { opacity: seg(s, 0.12, 0.14) * (1 - seg(s, 0.34, 0.37)), transform: [{ translateY: p * (INPUT_H - 4) }] }
  })
  return (
    <Paper clock={clock} scene={STATEMENT} out={0.38}>
      <View style={SHEET}>
        <View style={{ paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3, backgroundColor: palette.coralSoft }}>
          <Text weight="bold" style={{ color: '#ffffff', fontSize: 9, lineHeight: 11, letterSpacing: 0.4 }}>
            {t.tag}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" weight="bold" numberOfLines={1} style={{ color: PAPER_INK, fontSize: 11, lineHeight: 13 }}>
            {t.title}
          </Text>
          <StatementLine clock={clock} at={0.18} width="90%" color={colors.tint} />
          <StatementLine clock={clock} at={0.25} width="70%" color={colors.tint} />
          <StatementLine clock={clock} at={0.31} width="80%" color={colors.tint} />
        </View>
        <Animated.View
          style={[{ position: 'absolute', left: 0, right: 0, top: 2, height: 2, backgroundColor: colors.tint, boxShadow: `0 0 8px ${colors.tint}` }, scan]}
        />
      </View>
    </Paper>
  )
}

// A dot of "thinking", each a little after the one before
function Dot({ clock, i, color, scene = CHAT }) {
  const style = useAnimatedStyle(() => {
    const s = local(clock.get(), scene)
    const p = Math.max(0, Math.sin((((((s * SCENE_MS - i * 160) % 900) + 900) % 900) / 900) * Math.PI))
    return { opacity: 0.35 + 0.65 * p, transform: [{ translateY: -2 * p }] }
  })
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, style]} />
}

// Asked: the question types itself in the person's bubble; the orb thinks, then answers
function Chat({ clock, full, inputY, running, colors, t }) {
  const askTop = inputY + (INPUT_H - 36) / 2
  const answerTop = full ? LIST_Y : inputY
  // The field is there from the start, empty. In one row the answer takes its place; in the full
  // demo the exchange clears just before the next scene comes in, so nothing lands on its list.
  const question = useAnimatedStyle(() => {
    const s = local(clock.get(), CHAT)
    return { opacity: 1 - (full ? seg(s, 0.86, 0.92) : seg(s, 0.32, 0.36)) }
  })
  // Typed in a field, then sent: the field turns into the person's bubble
  const sent = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), CHAT), 0.28, 0.32) }))
  const typing = useAnimatedStyle(() => ({ opacity: 1 - seg(local(clock.get(), CHAT), 0.28, 0.32) }))
  const thinking = useAnimatedStyle(() => {
    const s = local(clock.get(), CHAT)
    return { opacity: seg(s, 0.36, 0.39) * (1 - seg(s, 0.6, 0.63)) }
  })
  const answer = useAnimatedStyle(() => {
    const s = local(clock.get(), CHAT)
    const on = easeOutFn(seg(s, 0.62, 0.69))
    return { opacity: on * (1 - (full ? seg(s, 0.86, 0.92) : 0)), transform: [{ translateY: (1 - on) * 6 }] }
  })
  const bubble = { borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: space.m }
  return (
    <>
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: askTop,
            right: PAD + BADGE_ROOM,
            height: 36,
            justifyContent: 'center',
            backgroundColor: colors.tintWash,
            borderWidth: 1,
            borderColor: colors.separator,
          },
          bubble,
          { borderBottomRightRadius: 4 },
          question,
        ]}
      >
        <Animated.View
          style={[
            { position: 'absolute', inset: -1, borderRadius: 16, borderBottomRightRadius: 4, borderCurve: 'continuous', backgroundColor: colors.tintFill },
            sent,
          ]}
        />
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'center' }, typing]}>
          <Typed
            clock={clock}
            scene={CHAT}
            text={t.question}
            from={0.02}
            to={0.24}
            end={0.28}
            style={{ ...font('600'), fontSize: 15, color: colors.label }}
            cursorColor={colors.tint}
          />
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', left: space.m, flexDirection: 'row', alignItems: 'center' }, sent]}>
          <Typed
            clock={clock}
            scene={CHAT}
            text={t.question}
            from={0}
            to={0.01}
            end={0}
            style={{ ...font('600'), fontSize: 15, color: colors.onTint }}
            cursorColor="transparent"
          />
        </Animated.View>
      </Animated.View>
      <View style={{ position: 'absolute', top: answerTop, left: PAD, right: PAD, height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <LiquidOrb size={28} glow={false} still={!running} />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Animated.View
            style={[{ flexDirection: 'row', alignSelf: 'flex-start', gap: 4, paddingVertical: 10, backgroundColor: colors.surface }, bubble, thinking]}
          >
            {[0, 1, 2].map((i) => (
              <Dot key={i} clock={clock} i={i} color={colors.secondaryLabel} />
            ))}
          </Animated.View>
          <Animated.View
            style={[
              { position: 'absolute', left: 0, right: 0, paddingVertical: 5, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.separator },
              bubble,
              { borderBottomLeftRadius: 4 },
              answer,
            ]}
          >
            <Text variant="footnote" numberOfLines={2} style={{ lineHeight: 16 }}>
              <Text variant="footnote" weight="bold" style={{ color: colors.tint, lineHeight: 16 }}>
                {t.amount}
              </Text>
              {t.answer}
            </Text>
          </Animated.View>
        </View>
      </View>
    </>
  )
}

// The summary card's bars: grow one after another once the card is in
function SummaryBar({ clock, i, share, color, h }) {
  const style = useAnimatedStyle(() => {
    const grow = easeOutFn(seg(local(clock.get(), MCP), 0.56 + i * 0.04, 0.68 + i * 0.04))
    return { transform: [{ scaleY: grow }] }
  })
  return (
    <View style={{ width: 10, height: h, justifyContent: 'flex-end' }}>
      <Animated.View style={[{ height: Math.max(4, h * share), borderRadius: 3, backgroundColor: color, transformOrigin: 'bottom' }, style]} />
    </View>
  )
}

// Expensia's answer in the other app: the summary widget, small. `tall` gives the total its own
// line and the bars their category names.
function SummaryCard({ clock, colors, w, tall }) {
  const chip = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), MCP), 0.62, 0.68) }))
  const barH = tall ? 52 : 26
  const top = Math.max(...w.bars.map((b) => b[1]))
  const bars = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: tall ? space.m : 5 }}>
      {w.bars.map(([name, share], i) => (
        <View key={name} style={{ alignItems: 'center', gap: 3 }}>
          <SummaryBar clock={clock} i={i} share={share / top} color={colors.tintFill} h={barH} />
          {tall ? (
            <Text variant="caption" color="secondaryLabel" numberOfLines={1} style={{ fontSize: 10, lineHeight: 12 }}>
              {name}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  )
  const change = (
    <Animated.View
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.capsule, backgroundColor: colors.tintWash },
        chip,
      ]}
    >
      <Icon name="arrow.down" md="arrow_downward" size={10} color={colors.tint} />
      <Text weight="bold" style={{ fontSize: 11, lineHeight: 14, color: colors.tint, fontVariant: ['tabular-nums'] }}>
        {w.change}
      </Text>
    </Animated.View>
  )
  return (
    <View
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingHorizontal: space.m,
        paddingVertical: tall ? space.s + 2 : 4,
        borderRadius: radius.l,
        borderCurve: 'continuous',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.separator,
      }}
    >
      <View style={{ flex: 1, gap: tall ? 3 : 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Wordmark size={tall ? 13 : 11} role="none" />
          <Text variant="caption" color="secondaryLabel" numberOfLines={1} style={{ flexShrink: 1, fontSize: tall ? 11 : 10, lineHeight: 13 }}>
            {`· ${w.kind}`}
          </Text>
        </View>
        {tall ? (
          <>
            <Text weight="bold" numberOfLines={1} style={{ fontSize: 22, lineHeight: 26, color: colors.label, fontVariant: ['tabular-nums'] }}>
              {w.total}
            </Text>
            {change}
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Text weight="bold" numberOfLines={1} style={{ fontSize: 15, lineHeight: 18, color: colors.label, fontVariant: ['tabular-nums'] }}>
              {w.total}
            </Text>
            {change}
          </View>
        )}
      </View>
      {bars}
    </View>
  )
}

// Room the full summary card needs; below it the card is one compact row
const CARD_TALL = 92
// The frame's header with "In ChatGPT, Claude and more", and the question's bubble
const FRAME_HEAD = 24
const ASK_H = 32

// Elsewhere: in a chat frame that is nobody's in particular (no other app's look, logo or
// colors, only the names in text), a question gets Expensia's summary card as the answer, or
// (`write`) a request to record gets Expensia's confirmation. In one row there is no frame: the
// label sits in the badge's place and the card takes the question's place.
function Elsewhere({ clock, full, height, inputY, colors, t, write }) {
  const asked = write ? t.write.question : t.question
  const frameTop = PAD - 4
  const askTop = full ? frameTop + FRAME_HEAD + space.s : inputY + (INPUT_H - ASK_H) / 2
  const cardTop = full ? askTop + ASK_H + space.s : inputY
  const cardH = full ? height - PAD - cardTop : INPUT_H
  const tall = full && cardH >= CARD_TALL && !write
  const question = useAnimatedStyle(() => {
    const s = local(clock.get(), MCP)
    return { opacity: 1 - (full ? seg(s, 0.86, 0.92) : seg(s, 0.32, 0.36)) }
  })
  const sent = useAnimatedStyle(() => ({ opacity: seg(local(clock.get(), MCP), 0.28, 0.32) }))
  const typing = useAnimatedStyle(() => ({ opacity: 1 - seg(local(clock.get(), MCP), 0.28, 0.32) }))
  const thinking = useAnimatedStyle(() => {
    const s = local(clock.get(), MCP)
    return { opacity: seg(s, 0.36, 0.39) * (1 - seg(s, 0.46, 0.49)) }
  })
  const card = useAnimatedStyle(() => {
    const s = local(clock.get(), MCP)
    const on = easeOutFn(seg(s, 0.48, 0.56))
    return { opacity: on * (1 - (full ? seg(s, 0.86, 0.92) : 0)), transform: [{ translateY: (1 - on) * 6 }, { scale: 0.96 + 0.04 * on }] }
  })
  const label = (
    // Never cut: on the frame it fits one line (two at most); in one row it wraps in the badge's corner
    <Text
      variant="caption"
      weight="bold"
      color="tertiaryLabel"
      numberOfLines={full ? 2 : 3}
      style={{ letterSpacing: 1, textTransform: 'uppercase', textAlign: full ? 'left' : 'right' }}
    >
      {t.label}
    </Text>
  )
  const bubble = { borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: space.m }
  return (
    <>
      {full ? (
        <View
          style={{
            position: 'absolute',
            left: PAD - 4,
            right: PAD - 4,
            top: frameTop,
            bottom: PAD - 4,
            borderRadius: radius.l + 2,
            borderCurve: 'continuous',
            borderWidth: 1,
            borderColor: colors.separator,
            backgroundColor: colors.background,
          }}
        >
          <View style={{ minHeight: FRAME_HEAD, justifyContent: 'center', paddingHorizontal: space.m, borderBottomWidth: 1, borderBottomColor: colors.separator }}>
            {label}
          </View>
        </View>
      ) : (
        <View style={{ position: 'absolute', right: PAD + 2, top: 0, bottom: 0, width: BADGE_ROOM + space.l, justifyContent: 'center' }}>{label}</View>
      )}
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: askTop,
            right: full ? PAD + space.s : PAD + BADGE_ROOM + space.xl,
            maxWidth: full ? undefined : '62%',
            height: ASK_H,
            justifyContent: 'center',
            backgroundColor: colors.tintWash,
            borderWidth: 1,
            borderColor: colors.separator,
            overflow: 'hidden',
          },
          bubble,
          { borderBottomRightRadius: 4 },
          question,
        ]}
      >
        <Animated.View
          style={[
            { position: 'absolute', inset: -1, borderRadius: 16, borderBottomRightRadius: 4, borderCurve: 'continuous', backgroundColor: colors.tintFill },
            sent,
          ]}
        />
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'center' }, typing]}>
          <Typed clock={clock} scene={MCP} text={asked} from={0.02} to={0.24} end={0.28} style={{ ...font('600'), fontSize: 14, color: colors.label }} cursorColor={colors.tint} />
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', left: space.m, flexDirection: 'row', alignItems: 'center' }, sent]}>
          <Typed clock={clock} scene={MCP} text={asked} from={0} to={0.01} end={0} style={{ ...font('600'), fontSize: 14, color: colors.onTint }} cursorColor="transparent" />
        </Animated.View>
      </Animated.View>
      <Animated.View
        style={[{ position: 'absolute', top: cardTop + (full ? 4 : (INPUT_H - 18) / 2), left: PAD + space.s, flexDirection: 'row', gap: 4, paddingVertical: 6, backgroundColor: colors.surface }, bubble, thinking]}
      >
        {[0, 1, 2].map((i) => (
          <Dot key={i} clock={clock} i={i} scene={MCP} color={colors.secondaryLabel} />
        ))}
      </Animated.View>
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: cardTop,
            left: full ? PAD + space.s : PAD,
            right: full ? PAD + space.s : PAD + BADGE_ROOM + space.xl,
            height: tall || write ? undefined : Math.min(cardH, INPUT_H),
            minHeight: write && !full ? INPUT_H : undefined,
            justifyContent: 'center',
          },
          card,
        ]}
      >
        {write ? <McpRecorded r={t.write} compact /> : <SummaryCard clock={clock} colors={colors} w={t.widget} tall={tall} />}
      </Animated.View>
    </>
  )
}

/**
 * The paywall's demo of what Pro does: dictate, photograph, import and ask (and, with the MCP
 * switch on, the same in Claude or ChatGPT). `height` between
 * HERO_MIN and HERO_MAX; `clock` from useDemoClock; `running` lets the orb move. VoiceOver reads
 * one short line for all of it.
 */
export default function ProDemo({ height, clock, running }) {
  const colors = useColors()
  const lang = useLanguage()
  const d = useTranslation().subscription.demo
  const full = height >= FULL_MIN
  const inputY = full ? PAD : (height - INPUT_H) / 2
  const dropBy = full ? LIST_Y - inputY : 0
  const textStyle = { ...font('600'), fontSize: 17, color: colors.label }

  const voiceScene = useAnimatedStyle(() => ({ opacity: visible(clock.get(), VOICE) }))
  const photoScene = useAnimatedStyle(() => ({ opacity: visible(clock.get(), PHOTO) }))
  const statementScene = useAnimatedStyle(() => ({ opacity: visible(clock.get(), STATEMENT) }))
  const chatScene = useAnimatedStyle(() => ({ opacity: visible(clock.get(), CHAT) }))
  const mcpScene = useAnimatedStyle(() => ({ opacity: visible(clock.get(), MCP) }))
  // The fifth scene takes turns: a question one loop, a request that records the next. It flips
  // as the loop starts over, while that scene is out of sight.
  const [writeTurn, setWriteTurn] = useState(false)
  const flip = useCallback(() => setWriteTurn((w) => !w), [])
  useAnimatedReaction(
    () => clock.get(),
    (now, before) => {
      if (MCP_ENABLED && before !== null && now < before - 0.5) scheduleOnRN(flip)
    }
  )
  const wave = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    return { opacity: seg(s, 0.08, 0.12) * (1 - seg(s, 0.38, 0.42)) }
  })
  // The "example" badge stays up, and steps aside only while a card or the answer sits over it:
  // in the full demo while the cards are in the top row, in one row until the scene ends
  const badge = useAnimatedStyle(() => {
    const t = clock.get()
    const under = (s, a, b) => seg(s, a, a + 0.04) * (1 - seg(s, b, b + 0.06))
    const cards = full
      ? Math.max(under(local(t, VOICE), 0.6, 0.72), under(local(t, PHOTO), 0.6, 0.72), under(local(t, STATEMENT), 0.42, 0.72))
      : Math.max(under(local(t, VOICE), 0.6, 0.92), under(local(t, PHOTO), 0.6, 0.92), under(local(t, STATEMENT), 0.42, 0.92), under(local(t, CHAT), 0.6, 0.92))
    // The MCP's scene has its own label where the badge is, all the way through
    const elsewhere = MCP_ENABLED ? under(local(t, MCP), 0, 0.94) : 0
    return { opacity: 1 - Math.max(cards, elsewhere) }
  })
  const bubble = useAnimatedStyle(() => {
    const s = local(clock.get(), VOICE)
    const out = seg(s, 0.57, 0.61)
    return { opacity: seg(s, 0.4, 0.43) * (1 - out), transform: [{ scale: 0.96 + 0.04 * seg(s, 0.4, 0.43) - 0.04 * out }] }
  })

  const row = { position: 'absolute', left: PAD, right: PAD, top: inputY, height: INPUT_H, flexDirection: 'row', alignItems: 'center', gap: space.m }
  const layer = { position: 'absolute', inset: 0 }
  const drop = { clock, top: inputY, dropBy, colors, lang }
  const lands = LANDS[STATEMENT]

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={MCP_ENABLED ? d.a11yMcp : d.a11y}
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
      {/* In the top right corner, or in one row at its right end, clear of what plays */}
      <Animated.View style={[{ position: 'absolute', right: PAD + 2 }, full ? { top: PAD - 2 } : { top: 0, bottom: 0, justifyContent: 'center' }, badge]}>
        <Text variant="caption" weight="bold" color="tertiaryLabel" style={{ letterSpacing: 1 }}>
          {d.label}
        </Text>
      </Animated.View>

      {/* Said: listening, then typing */}
      <Animated.View style={[layer, voiceScene]}>
        {full ? <List clock={clock} scene={VOICE} entries={d.rows} colors={colors} lang={lang} /> : null}
        <View style={row}>
          <Lead clock={clock} scene={VOICE} icon="mic.fill" md="mic" colors={colors}>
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
              <Typed clock={clock} scene={VOICE} text={d.said} from={0.43} to={0.58} end={0.57} style={textStyle} cursorColor={colors.tint} />
            </Animated.View>
          </View>
        </View>
        <Drop {...drop} scene={VOICE} land={0.68} later={[]} glow entry={d.voice} />
      </Animated.View>

      {/* Photographed: a receipt framed, taken and read */}
      <Animated.View style={[layer, photoScene]}>
        {full ? <List clock={clock} scene={PHOTO} entries={[d.voice, d.rows[0]]} colors={colors} lang={lang} /> : null}
        <View style={row}>
          <Lead clock={clock} scene={PHOTO} icon="camera.fill" md="photo_camera" colors={colors} />
          <Ticket clock={clock} colors={colors} t={d.ticket} amount={d.photo[2]} />
        </View>
        <Drop {...drop} scene={PHOTO} land={0.68} later={[]} glow entry={d.photo} />
      </Animated.View>

      {/* Imported: a statement read, its expenses landing one right after another */}
      <Animated.View style={[layer, statementScene]}>
        {full ? <List clock={clock} scene={STATEMENT} entries={[d.photo, d.voice]} colors={colors} lang={lang} /> : null}
        <View style={row}>
          <Lead clock={clock} scene={STATEMENT} icon="doc.text.fill" md="description" colors={colors} />
          <Statement clock={clock} colors={colors} t={d.statement} />
        </View>
        {d.statement.rows.map((entry, i) => (
          <Drop key={entry[0]} {...drop} scene={STATEMENT} land={lands[i]} later={lands.slice(i + 1)} follows={i > 0} entry={entry} />
        ))}
      </Animated.View>

      {/* Asked: a question and the AI's answer */}
      <Animated.View style={[layer, chatScene]}>
        <Chat clock={clock} full={full} inputY={inputY} running={running} colors={colors} t={d.chat} />
      </Animated.View>

      {/* Elsewhere: Expensia answering in Claude or ChatGPT (behind the MCP switch) */}
      {MCP_ENABLED ? (
        <Animated.View style={[layer, mcpScene]}>
          <Elsewhere clock={clock} full={full} height={height} inputY={inputY} colors={colors} t={d.mcp} write={writeTurn} />
        </Animated.View>
      ) : null}
    </View>
  )
}
