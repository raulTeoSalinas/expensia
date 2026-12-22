import { createContext, use, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { FullWindowOverlay } from 'react-native-screens'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import Glass from './Glass'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { gutter, space } from '@theme/tokens'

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

// The focused field that wants the capsule ({ id, label }), or null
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

/**
 * The capsule's text where there is no user yet to take the language from: the onboarding layout
 * provides it from the language the steps carry. Elsewhere the user's language applies.
 */
export const KeyboardDoneLabel = createContext(undefined)

/** Keyboards with no key of their own to close them. */
export const isNumericPad = (keyboardType) => keyboardType === 'decimal-pad' || keyboardType === 'number-pad'

/**
 * For a numeric field: call `onFocus` / `onBlur` from the field's own and the capsule shows while it
 * is focused. AmountInput, the batch review amounts and the sign-in code fields do this.
 * @param {string} [label] overrides KeyboardDoneLabel and the user's language.
 */
export function useKeyboardDone(label) {
  const id = useId()
  const contextLabel = use(KeyboardDoneLabel)
  const labelRef = useRef(label ?? contextLabel)
  labelRef.current = label ?? contextLabel
  // A field that unmounts while focused takes its capsule with it
  useEffect(() => () => {
    if (store.get()?.id === id) store.set(null)
  }, [id])
  return useMemo(
    () => ({
      onFocus: () => store.set({ id, label: labelRef.current }),
      onBlur: () => {
        if (store.get()?.id === id) store.set(null)
      },
    }),
    [id]
  )
}

/** Whether the capsule is up (a numeric field is focused). */
export const useKeyboardDoneShown = () => useSyncExternalStore(store.subscribe, () => store.get() !== null)

/** Mounted once at the root; draws the capsule over everything while a numeric field is focused. */
export default function KeyboardDoneHost() {
  const req = useSyncExternalStore(store.subscribe, store.get)
  const colors = useColors()
  const t = useTranslation()
  const { height: windowHeight } = useWindowDimensions()
  const [keyboardUp, setKeyboardUp] = useState(false)
  const keyboardTop = useSharedValue(windowHeight)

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
  if (Platform.OS !== 'ios' || !req || !keyboardUp) return null
  const text = req.label ?? t.keyboard.done
  return (
    <FullWindowOverlay>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Animated.View style={[{ position: 'absolute', top: -(BUTTON_HEIGHT + space.s), right: gutter }, followKeyboard]}>
          <HapticPressable haptic="light" pressScale={0.94} onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel={text} hitSlop={8}>
            <Glass interactive radius={BUTTON_HEIGHT / 2} style={{ height: BUTTON_HEIGHT, paddingHorizontal: 20, justifyContent: 'center' }}>
              <Text variant="callout" weight="bold" style={{ color: colors.label }}>
                {text}
              </Text>
            </Glass>
          </HapticPressable>
        </Animated.View>
      </View>
    </FullWindowOverlay>
  )
}
