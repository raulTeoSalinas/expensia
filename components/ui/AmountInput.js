import { useEffect, useRef } from 'react'
import { TextInput, View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import Text from '@components/Text'
import haptics from '@utils/haptics'
import { useColors } from '@context/themeContext'
import { font } from '@theme/tokens'
import KeyboardDoneBar, { useDoneBarId } from './KeyboardDoneBar'

/** Keeps digits and one dot (max 2 decimals) and adds thousands separators. */
export function formatAmountInput(input) {
  if (input === '') return ''
  const numeric = input.replace(/[^0-9.]/g, '')
  const parts = numeric.split('.')
  if (parts.length > 2) return null
  if (parts.length === 2 && parts[1].length > 2) return null
  const int = parts[0].replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return parts.length === 2 ? `${int || '0'}.${parts[1]}` : int
}

export const parseAmountInput = (formatted) => parseFloat(String(formatted ?? '').replace(/,/g, '')) || 0

/**
 * Large money input in SF Rounded. Shakes (with an error haptic) when `error` turns true.
 * The decimal pad comes with a "Done" bar above it (see KeyboardDoneBar); `doneLabel` overrides its
 * text where there is no user yet to take the language from.
 * @param {{ value: string, onChangeText: (v: string) => void, error?: boolean, size?: number, color?: string, prefix?: string, inSheet?: boolean, autoFocus?: boolean, doneLabel?: string }} props
 */
export default function AmountInput({ value, onChangeText, error = false, size = 56, color: colorProp, prefix = '$', inSheet = false, autoFocus = false, align = 'center', doneLabel, style }) {
  const colors = useColors()
  const doneBarId = useDoneBarId()
  const inputRef = useRef(null)
  const color = colorProp ?? colors.label
  const shake = useSharedValue(0)
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }))

  useEffect(() => {
    if (!error) return
    haptics.error()
    shake.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(-6, { duration: 50 }),
      withTiming(6, { duration: 50 }),
      withTiming(0, { duration: 50 })
    )
  }, [error])

  // The native autoFocus fires as the field mounts, before its "Done" bar is attached, and the
  // keyboard then comes up without the bar. Focusing right after mount gets both.
  useEffect(() => {
    if (!autoFocus) return
    const id = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(id)
  }, [])

  const Input = inSheet ? BottomSheetTextInput : TextInput
  const textStyle = {
    fontSize: size,
    ...font('600'),
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  }
  const tint = error ? colors.danger : color

  return (
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: align === 'center' ? 'center' : 'flex-start' }, shakeStyle, style]}>
      <Text style={[textStyle, { fontSize: size * 0.6, color: value ? tint : colors.tertiaryLabel, marginRight: 2 }]}>{prefix}</Text>
      {/* iOS's own placeholder drifts out of view after the field loses focus at this font size,
          so the "0" is drawn here instead and the input itself has none. */}
      <View style={[{ justifyContent: 'center' }, align !== 'center' && { flexGrow: 1, flexShrink: 1 }]}>
        {!value ? (
          <Text pointerEvents="none" style={[textStyle, { position: 'absolute', left: 0, color: colors.tertiaryLabel }]}>0</Text>
        ) : null}
        <Input
          ref={inputRef}
          value={value}
          onChangeText={(t) => {
            const next = formatAmountInput(t)
            if (next !== null) onChangeText(next)
          }}
          keyboardType="decimal-pad"
          keyboardAppearance={colors.scheme}
          inputAccessoryViewID={doneBarId}
          selectionColor={colors.tint}
          accessibilityLabel={value ? undefined : '0'}
          style={[textStyle, { color: tint, minWidth: size * 0.7, padding: 0 }]}
          maxFontSizeMultiplier={1.2}
        />
      </View>
      <KeyboardDoneBar nativeID={doneBarId} label={doneLabel} />
    </Animated.View>
  )
}

/** Hairline-framed text field for names, descriptions, etc. */
export function TextField({ inSheet = false, error = false, leading, style, inputStyle, ...rest }) {
  const colors = useColors()
  const Input = inSheet ? BottomSheetTextInput : TextInput
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          minHeight: 52,
          paddingHorizontal: 14,
          borderRadius: 16,
          borderCurve: 'continuous',
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.border,
        },
        style,
      ]}
    >
      {leading}
      <Input placeholderTextColor={colors.tertiaryLabel} selectionColor={colors.tint} style={[{ flex: 1, color: colors.label, fontSize: 16, paddingVertical: 14, ...font('400') }, inputStyle]} {...rest} />
    </View>
  )
}
