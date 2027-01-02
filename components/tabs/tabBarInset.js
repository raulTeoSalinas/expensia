import { createContext, useContext } from 'react'
import { useScrollToTop } from 'expo-router'

/** Android's floating tab bar (TabsLayout.android.js): the one place its size is defined. */
export const TAB_BAR = {
  height: 62, // the capsule and the "+" circle
  lift: 8, // above the system's bottom inset (gesture bar or the three buttons)
  gap: 10, // between the capsule and the "+"
  clearance: 12, // between the last thing on a screen and the bar
}

/**
 * How much of a tab screen's bottom the floating tab bar covers, to pad lists, the chat's composer
 * and anything else at the bottom by. 0 while the keyboard hides the bar, on iOS (the native bar
 * insets the screens itself) and outside the tabs (a modal).
 */
export const TabBarInsetContext = createContext(0)
export const useTabBarInset = () => useContext(TabBarInsetContext)

/**
 * Tapping the selected tab scrolls its screen back to the top. The native bars do it themselves;
 * Android's own bar only emits the press, so there the screen listens for it.
 */
export const useTabScrollToTop = process.env.EXPO_OS === 'android' ? useScrollToTop : () => {}
