import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react'
import { Appearance, useColorScheme } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { applyScheme, colors } from '@theme/colors'

// 'system' follows the phone; 'light' / 'dark' pin the app. Stored on the device, not the account,
// because the right choice depends on the screen you're holding.
const STORAGE_KEY = 'themePreference'
const PREFERENCES = ['system', 'light', 'dark']

const ThemeContext = createContext({ scheme: 'dark', preference: 'system', setPreference: () => {} })

/**
 * Owns the app's appearance. The preference is pushed down to UIKit/Android (Appearance.setColorScheme),
 * so native pieces (tab bar, glass, alerts, keyboards, pickers) switch with it, and the effective
 * scheme then comes back through useColorScheme(). The shared `colors` palette is swapped before
 * children render, so everything in this pass draws with the new theme.
 */
export function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState('system')

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (PREFERENCES.includes(stored)) setPreferenceState(stored)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    Appearance.setColorScheme(preference === 'system' ? 'auto' : preference)
  }, [preference])

  const setPreference = useCallback((next) => {
    if (!PREFERENCES.includes(next)) return
    setPreferenceState(next)
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {})
  }, [])

  const systemScheme = useColorScheme()
  const scheme = systemScheme === 'light' ? 'light' : 'dark'
  applyScheme(scheme)

  const value = useMemo(() => ({ scheme, preference, setPreference }), [scheme, preference, setPreference])
  return <ThemeContext value={value}>{children}</ThemeContext>
}

/** Current scheme and the user's preference ('system' | 'light' | 'dark'). */
export function useTheme() {
  return use(ThemeContext)
}

/**
 * The live palette, subscribed: the calling component re-renders when the theme changes.
 * Call it in every component that draws with `colors`.
 */
export function useColors() {
  use(ThemeContext)
  return colors
}
