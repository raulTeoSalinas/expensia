import { Stack } from 'expo-router'
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { useColors } from '@context/themeContext'
import { inlineHeaderOptions, largeHeaderOptions } from '@theme/navigation'

export default function SettingsStack() {
  useColors() // re-apply the header options when the theme changes
  // Settings is a native modal, which sits above the root sheet host: its sheets (name, reminder,
  // login, categories) need a host of their own inside the modal, or they open behind it.
  return (
    <BottomSheetModalProvider>
      <Stack screenOptions={largeHeaderOptions}>
        <Stack.Screen name="index" />
        <Stack.Screen name="custom-categories" options={inlineHeaderOptions} />
      </Stack>
    </BottomSheetModalProvider>
  )
}
