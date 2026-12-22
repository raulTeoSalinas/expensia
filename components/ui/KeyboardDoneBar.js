import { useId } from 'react'
import { InputAccessoryView, Keyboard, Platform, View } from 'react-native'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import Glass from './Glass'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { gutter, space } from '@theme/tokens'

/**
 * A bar above the keyboard with a "Done" capsule that closes it. iOS's number and decimal pads have
 * no key to close themselves, so every numeric field gets one. Give the field
 * `inputAccessoryViewID={id}` and render the bar anywhere with the same `nativeID`.
 * iOS only: on Android the keyboard has its own close key, and this renders nothing.
 *
 * @param {{ nativeID: string, label?: string }} props `label` overrides the user's language, for
 * screens shown before there is a user (onboarding).
 */
export default function KeyboardDoneBar({ nativeID, label }) {
  const colors = useColors()
  const t = useTranslation()
  if (Platform.OS !== 'ios') return null
  const text = label ?? t.keyboard.done
  // The native accessory view keeps a window-wide frame where it is rendered, and that frame
  // swallows taps on whatever sits under it (a centered amount field could not be focused). The bar
  // itself is moved into the keyboard's window, so a zero-size wrapper that ignores touches here
  // costs it nothing.
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <InputAccessoryView nativeID={nativeID} backgroundColor="transparent">
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: gutter, paddingVertical: space.s }}>
          <HapticPressable haptic="light" pressScale={0.94} onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel={text} hitSlop={8}>
            <Glass interactive radius={20} style={{ height: 40, paddingHorizontal: 20, justifyContent: 'center' }}>
              <Text variant="callout" weight="bold" style={{ color: colors.label }}>
                {text}
              </Text>
            </Glass>
          </HapticPressable>
        </View>
      </InputAccessoryView>
    </View>
  )
}

/** A stable id for a field and its bar: `const id = useDoneBarId()`, then pass it to both. */
export const useDoneBarId = () => `done-bar-${useId()}`
