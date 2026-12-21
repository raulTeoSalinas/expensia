import { Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { largeHeaderOptions } from '@theme/navigation'

export default function TabStack() {
  useColors() // re-apply the header options when the theme changes
  return <Stack screenOptions={largeHeaderOptions} />
}
