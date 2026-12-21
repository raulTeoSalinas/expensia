import { router, Stack } from 'expo-router'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'

/** Gear at the top left of a tab's header that opens Settings as a sheet. */
export default function SettingsButton() {
  const strings = useTranslation()
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        icon="gearshape"
        accessibilityLabel={strings.appJS.settings}
        onPress={() => {
          haptics.light()
          router.push('/settings')
        }}
      />
    </Stack.Toolbar>
  )
}
