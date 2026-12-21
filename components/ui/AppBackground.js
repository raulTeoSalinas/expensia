import { StyleSheet, View } from 'react-native'
import { backgroundGradient, colors } from '@theme/colors'

/** Ambient brand glow painted behind a screen's content. */
export default function AppBackground() {
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, experimental_backgroundImage: backgroundGradient }]}
    />
  )
}
