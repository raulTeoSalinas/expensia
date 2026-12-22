import { View } from 'react-native'
import { FieldLabel, HapticPressable } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { colorInPalette, colorPalettes, itemColors } from '@theme/colors'
import { space } from '@theme/tokens'

const SIZE = 34
const RING = 3 // gap between the swatch and its ring

/**
 * The color row under an icon grid (accounts, custom categories): "Automatic" first, showing the
 * color the item gets on its own, then the palette of its kind (`palette`: 'liquid' | 'credit' |
 * 'income' | 'expense'). `value` is a color name or null (automatic); a name from another palette
 * shows as automatic. The selected one gets a ring like today's on the calendar.
 */
export default function ColorSwatches({ value, onChange, autoColor, palette }) {
  const colors = useColors()
  const t = useTranslation().colorPicker
  const selected = colorInPalette(value, palette)
  const options = [null, ...(colorPalettes[palette] ?? [])]

  return (
    <View style={{ gap: space.m }}>
      <FieldLabel>{`${t.label} · ${selected ? t.names[selected] : t.auto}`}</FieldLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {options.map((name) => {
          const active = name === selected
          const fill = name ? itemColors[name] : autoColor
          return (
            <HapticPressable
              key={name ?? 'auto'}
              haptic="selection"
              pressScale={0.88}
              onPress={() => onChange(name)}
              accessibilityRole="button"
              accessibilityLabel={name ? t.names[name] : t.auto}
              accessibilityState={{ selected: active }}
              style={{
                width: SIZE + RING * 2 + 3,
                height: SIZE + RING * 2 + 3,
                borderRadius: SIZE,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1.5,
                borderColor: active ? colors.label : 'transparent',
              }}
            >
              <View
                style={{
                  width: SIZE,
                  height: SIZE,
                  borderRadius: SIZE / 2,
                  backgroundColor: fill ?? colors.surfaceStrong,
                  // Automatic: the color it gets on its own, marked with a dashed edge
                  borderWidth: name ? 0 : 1.5,
                  borderStyle: 'dashed',
                  borderColor: colors.label,
                }}
              />
            </HapticPressable>
          )
        })}
      </View>
    </View>
  )
}
