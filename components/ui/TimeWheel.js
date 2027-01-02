import { useState } from 'react'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import Text from '@components/Text'
import HapticPressable from './HapticPressable'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'
import { es, en } from '@utils/languages'

/**
 * A time of day to pick. iOS: the inline wheel. Android has no wheel, and neither inline Material
 * picker fits: the clock is taller than the room a screen or sheet leaves it, and the text fields
 * take the focus and open the keyboard as soon as the screen appears. There it's the time as a large
 * button that opens the clock dialog, Android's own way to pick a time.
 *
 * `onChange(date)` gets each new time: every step of the wheel on iOS, the confirmed one on Android.
 * The dialog's buttons follow `locale` (the app's language) rather than the phone's.
 */
export default function TimeWheel({ value, onChange, locale, accessibilityLabel }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)

  if (process.env.EXPO_OS !== 'android') {
    return (
      <DateTimePicker
        value={value}
        mode="time"
        display="spinner"
        themeVariant={colors.scheme}
        accentColor={colors.tint}
        locale={locale}
        onValueChange={(_, date) => onChange(date)}
        accessibilityLabel={accessibilityLabel}
        style={{ alignSelf: 'stretch', height: 216 }}
      />
    )
  }

  const words = String(locale).startsWith('en') ? en.timeWheel : es.timeWheel
  const label = value.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return (
    <>
      <HapticPressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${label}` : label}
        style={{
          alignSelf: 'center',
          minWidth: 200,
          alignItems: 'center',
          paddingHorizontal: space.xl,
          paddingVertical: space.l,
          borderRadius: radius.l,
          borderCurve: 'continuous',
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text variant="display">{label}</Text>
      </HapticPressable>
      {open ? (
        <DateTimePicker
          value={value}
          mode="time"
          themeVariant={colors.scheme}
          accentColor={colors.tint}
          locale={locale}
          positiveButton={{ label: words.confirm }}
          negativeButton={{ label: words.cancel }}
          onValueChange={(_, date) => {
            setOpen(false)
            onChange(date)
          }}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
