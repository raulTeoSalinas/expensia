import { createContext, use, useEffect, useId, useMemo, useRef, useSyncExternalStore } from 'react'
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { FullWindowOverlay } from 'react-native-screens'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import Glass from './Glass'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { space } from '@theme/tokens'
import { MAX_WIDTH, useWindowLayout } from '@hooks/useWindowLayout'

// iOS's number and decimal pads have no key to close themselves, so a "Done" capsule floats just
// above the keyboard while a numeric field is focused. It is drawn in a window-wide overlay (above
// native modals and sheets) that takes touches only on the capsule itself: the rest of the screen
// behind it stays tappable, which a keyboard accessory view (always as wide as the keyboard) does not
// allow. iOS only: on Android the keyboard has its own close key.

const BUTTON_HEIGHT = 40
/** Room the capsule takes above the keyboard; a sheet lifted by the keyboard rises this much more. */
export const KEYBOARD_DONE_SPACE = BUTTON_HEIGHT + space.s * 2
// Close to the curve iOS animates the keyboard with
const KEYBOARD_EASING = Easing.bezier(0.17, 0.59, 0.4, 0.77)

// The focused field that wants the capsule ({ id, label, lead }), or null. `lead` is an optional
// element drawn right above the capsule, across the screen (the form's way into ExpensIA).
let request = null
const listeners = new Set()
const store = {
  get: () => request,
  set(next) {
    request = next
    listeners.forEach((l) => l())
  },
  subscribe(l) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

// Whether the keyboard is on screen (a hardware keyboard leaves a focused field without one)
let keyboardUp = false
const upListeners = new Set()
const setKeyboardUp = (next) => {
  if (next === keyboardUp) return
  keyboardUp = next
  upListeners.forEach((l) => l())
}
const subscribeUp = (l) => {
  upListeners.add(l)
  return () => upListeners.delete(l)
}

/**
 * The capsule's text where there is no user yet to take the language from: the onboarding layout
 * provides it from the language the steps carry. Elsewhere the user's language applies.
 */
export const KeyboardDoneLabel = createContext(undefined)

/**
 * The content column of the screen a field is in, as { left, right } distances from the window's
 * edges. Screen provides it from its own measured frame, so the capsule lines up with the form
 * even in a sheet that covers only part of the window (an iPad, an open Duo). Without it, the
 * capsule keeps to the window's centered column.
 */
export const KeyboardDoneColumn = createContext(null)

/** Keyboards with no key of their own to close them. */
export const isNumericPad = (keyboardType) => keyboardType === 'decimal-pad' || keyboardType === 'number-pad'

/**
 * For a numeric field: call `onFocus` / `onBlur` from the field's own and the capsule shows while it
 * is focused. AmountInput, the batch review amounts and the sign-in code fields do this.
 * @param {string} [label] overrides KeyboardDoneLabel and the user's language.
 * @param {import('react').ReactNode} [lead] drawn above the capsule while it shows. It renders at the
 * app's root, outside the screen: give it plain props (no navigation hooks inside).
 */
export function useKeyboardDone(label, lead = null) {
  const id = useId()
  const contextLabel = use(KeyboardDoneLabel)
  const labelRef = useRef(label ?? contextLabel)
  labelRef.current = label ?? contextLabel
  const leadRef = useRef(lead)
  leadRef.current = lead
  const column = use(KeyboardDoneColumn)
  const columnRef = useRef(column)
  columnRef.current = column
  // A field that unmounts while focused takes its capsule with it
  useEffect(() => () => {
    if (store.get()?.id === id) store.set(null)
  }, [id])
  // While focused, the lead follows the screen's renders (it hides, or its handler changes), and so
  // does the column (a field focused on mount is focused before its screen has measured itself)
  useEffect(() => {
    const current = store.get()
    if (current?.id === id && (current.lead !== lead || current.column !== column)) store.set({ ...current, lead, column })
  })
  return useMemo(
    () => ({
      onFocus: () => store.set({ id, label: labelRef.current, lead: leadRef.current, column: columnRef.current }),
      onBlur: () => {
        if (store.get()?.id === id) store.set(null)
      },
    }),
    [id]
  )
}

/** Whether the capsule is up (a numeric field is focused). */
export const useKeyboardDoneShown = () => useSyncExternalStore(store.subscribe, () => store.get() !== null)

/** Whether the capsule (and its lead) is on screen: a numeric field is focused and the keyboard is up. */
export function useKeyboardDoneVisible() {
  const shown = useKeyboardDoneShown()
  const up = useSyncExternalStore(subscribeUp, () => keyboardUp)
  return Platform.OS === 'ios' && shown && up
}

/** Mounted once at the root; draws the capsule over everything while a numeric field is focused. */
export default function KeyboardDoneHost() {
  const req = useSyncExternalStore(store.subscribe, store.get)
  const colors = useColors()
  const t = useTranslation()
  const { height: windowHeight } = useWindowDimensions()
  const up = useSyncExternalStore(subscribeUp, () => keyboardUp)
  const keyboardTop = useSharedValue(windowHeight)
  // On a window wider than a phone, the capsule keeps to the content's column (the focused field's
  // screen's, or the window's centered one) instead of the screen's far edge; on an iPhone upright
  // it's the gutter as before
  const sides = useWindowLayout().pad(MAX_WIDTH.column)

  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const move = (e) => {
      const top = Math.min(e.endCoordinates.screenY, windowHeight)
      keyboardTop.value = withTiming(top, { duration: e.duration || 250, easing: KEYBOARD_EASING })
      setKeyboardUp(top < windowHeight)
    }
    const subs = [Keyboard.addListener('keyboardWillChangeFrame', move), Keyboard.addListener('keyboardWillHide', move)]
    return () => subs.forEach((s) => s.remove())
  }, [windowHeight])

  const followKeyboard = useAnimatedStyle(() => ({ transform: [{ translateY: keyboardTop.value }] }))

  // The overlay is added to the window when it mounts, so mounting it only while needed keeps it
  // above any modal presented since.
  if (Platform.OS !== 'ios' || !req || !up) return null
  const text = req.label ?? t.keyboard.done
  const left = req.column?.left ?? sides.paddingLeft
  const right = req.column?.right ?? sides.paddingRight
  return (
    <FullWindowOverlay>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {/* A line with no height at the keyboard's top edge; what floats sits on it */}
        <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: 0 }, followKeyboard]}>
          <View pointerEvents="box-none" style={{ position: 'absolute', bottom: space.s, left, right, alignItems: 'flex-end', gap: space.s }}>
            {req.lead ? <View style={{ alignSelf: 'stretch' }}>{req.lead}</View> : null}
            <HapticPressable haptic="light" pressScale={0.94} onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel={text} hitSlop={8}>
              <Glass interactive radius={BUTTON_HEIGHT / 2} style={{ height: BUTTON_HEIGHT, paddingHorizontal: 20, justifyContent: 'center' }}>
                <Text variant="callout" weight="bold" style={{ color: colors.label }}>
                  {text}
                </Text>
              </Glass>
            </HapticPressable>
          </View>
        </Animated.View>
      </View>
    </FullWindowOverlay>
  )
}
