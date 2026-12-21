import { StyleSheet, View } from 'react-native'
import { useColors } from '@context/themeContext'

/** Ambient brand glow painted behind a screen's content. */
export default function AppBackground() {
  const colors = useColors()
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, experimental_backgroundImage: colors.canvas }]}
    />
  )
}
