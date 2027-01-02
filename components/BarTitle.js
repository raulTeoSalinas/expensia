import { useWindowDimensions } from 'react-native'
import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { font } from '@theme/tokens'

// Android's bar title size (the Toolbar's own 20sp). It's set in sp, so it grows with large system
// text, and the native bar doesn't cut it short of its buttons: "Transacciones" ran into the filter
// icon on a 360 dp phone. There the title keeps this size however large the system text is.
const ANDROID_TITLE_SIZE = 20

/**
 * The bar's title (expo-router's Stack.Screen.Title). That one sets the title's style from its own
 * `style` prop, which replaces the layouts' Poppins with an empty style; iOS keeps it as it was, and
 * Android gets the bar's font and color back.
 */
export default function BarTitle({ children, large }) {
  const colors = useColors()
  const { fontScale } = useWindowDimensions()
  const android = process.env.EXPO_OS === 'android'
  return (
    <Stack.Screen.Title
      large={large}
      style={android ? { color: colors.label, ...font('600'), fontSize: ANDROID_TITLE_SIZE / Math.max(1, fontScale) } : undefined}
    >
      {children}
    </Stack.Screen.Title>
  )
}
