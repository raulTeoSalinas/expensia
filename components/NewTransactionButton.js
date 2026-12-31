import { Platform } from 'react-native'
import { router, Stack } from 'expo-router'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'

// On iPad the "+" lives in each tab's header, at any window size, and the tab bar has no "create"
// tab: with the bar on top it only fit behind a ">". It's fixed per device because NativeTabs
// remounts every tab (losing filters, searches and the chat) when its set of tabs changes, so it
// can't come and go with the window's width. iPhone and the Duo keep the "+" in the tab bar.
export const NEW_TRANSACTION_IN_HEADER = Platform.OS === 'ios' && Platform.isPad

/**
 * The "+" of a new transaction for a tab's header on iPad, or null everywhere else.
 *
 * Returns a Stack.Toolbar.Button element, to put straight inside the screen's right Stack.Toolbar
 * (the toolbar only takes its own items as children, not a component around them).
 */
export function useHeaderNewTransaction() {
  const colors = useColors()
  const strings = useTranslation()
  if (!NEW_TRANSACTION_IN_HEADER) return null
  return (
    <Stack.Toolbar.Button
      separateBackground
      icon="plus"
      tintColor={colors.tint}
      accessibilityLabel={strings.mainScreen.addTransaction}
      onPress={() => {
        haptics.medium()
        router.push('/new-transaction')
      }}
    >
      {strings.mainScreen.addTransaction}
    </Stack.Toolbar.Button>
  )
}
