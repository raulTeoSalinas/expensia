import { Pressable, View } from 'react-native'
import Text from '@components/Text'
import { useColors } from '@context/themeContext'
import { font } from '@theme/tokens'

/**
 * Android's segmented control, drawn here in the app's colors and Poppins. The @expo/ui one is a
 * Material control: lavender, Roboto, and colored by Android's own theme, which only catches up
 * with a change of the app's appearance when the activity restarts (a dark label on a dark track).
 * Same props and onChange event as @expo/ui/community/segmented-control.
 */
export default function SegmentedControl({ values = [], selectedIndex = 0, enabled = true, onChange, onValueChange, style, testID, accessibilityLabel }) {
  const colors = useColors()
  const select = (index) => {
    if (!enabled || index === selectedIndex) return
    onChange?.({ nativeEvent: { selectedSegmentIndex: index, value: values[index] } })
    onValueChange?.(values[index])
  }
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={[
        { flexDirection: 'row', height: 34, padding: 2, borderRadius: 999, backgroundColor: colors.surfaceStrong, opacity: enabled ? 1 : 0.5 },
        style,
      ]}
    >
      {values.map((value, index) => {
        const selected = index === selectedIndex
        return (
          <Pressable
            key={value}
            onPress={() => select(index)}
            disabled={!enabled}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !enabled }}
            android_ripple={selected ? null : { color: colors.surfacePressed, borderless: false }}
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 999,
              overflow: 'hidden',
              backgroundColor: selected ? colors.surfaceSolid : 'transparent',
              borderWidth: selected ? 1 : 0,
              borderColor: colors.border,
            }}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={{ ...font(selected ? '600' : '500'), fontSize: 13, color: selected ? colors.label : colors.secondaryLabel }}
            >
              {value}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
