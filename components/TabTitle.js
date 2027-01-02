import { Stack } from 'expo-router'
import BarTitle from '@components/BarTitle'
import Text from '@components/Text'
import { useWindowLayout } from '@hooks/useWindowLayout'

/**
 * A tab's title. On a phone-sized window it's iOS's large title, as always. On a wider one (an
 * iPad, an open Duo) the content is a centered column and iOS's title would stay at the window's
 * left edge, so the bar keeps no title and the same title is drawn here, at the top of the column,
 * the way Resumen draws its greeting. Put it first in the screen's content.
 */
export default function TabTitle({ children }) {
  const { compact } = useWindowLayout()
  return (
    <>
      {/* Both ways explicit, so turning or resizing the window switches back and forth cleanly */}
      <Stack.Screen options={{ headerLargeTitleEnabled: compact }} />
      <BarTitle large={compact}>{compact ? children : ''}</BarTitle>
      {compact ? null : (
        <Text variant="largeTitle" accessibilityRole="header" style={{ fontSize: 34, letterSpacing: -0.4 }}>
          {children}
        </Text>
      )}
    </>
  )
}
