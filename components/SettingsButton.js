import { router, Stack } from 'expo-router'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { useToolbarIcon } from '@utils/toolbarIcon'

/**
 * Gear at the top left of a tab's header that opens Settings as a sheet. `children` are more
 * Stack.Toolbar items to put after it (the left toolbar can't be split into two).
 */
export default function SettingsButton({ children }) {
  const tbIcon = useToolbarIcon()
  const strings = useTranslation()
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        icon={tbIcon('gearshape', 'settings')}
        accessibilityLabel={strings.appJS.settings}
        onPress={() => {
          haptics.light()
          router.push('/settings')
        }}
      />
      {children}
    </Stack.Toolbar>
  )
}
