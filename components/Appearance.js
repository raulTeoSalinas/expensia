import { ColorTile, Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import { inkOn } from '@theme/colors'

/**
 * The app's appearance choices ('system' | 'light' | 'dark', as useTheme().preference), shared by
 * Settings and the welcome screen: each one's symbol and the palette color of its badge. The labels
 * are settingsScreen.appearanceSystem / appearanceLight / appearanceDark. The three tones (teal,
 * amber, lavender) differ in both themes; highlight would match accent in light.
 */
export const APPEARANCES = [
  { value: 'system', icon: 'circle.lefthalf.filled', md: 'contrast', tone: 'accent', label: 'appearanceSystem' },
  { value: 'light', icon: 'sun.max.fill', md: 'light_mode', tone: 'warning', label: 'appearanceLight' },
  { value: 'dark', icon: 'moon.fill', md: 'dark_mode', tone: 'payFill', label: 'appearanceDark' },
]

export const appearanceOf = (preference) => APPEARANCES.find((a) => a.value === preference) ?? APPEARANCES[0]

/** A choice's symbol on its colored tile, as Settings draws the leading badge of a row. */
export function AppearanceBadge({ preference, size = 30 }) {
  const colors = useColors()
  const a = appearanceOf(preference)
  const color = colors[a.tone]
  return (
    <ColorTile color={color} size={size}>
      <Icon name={a.icon} md={a.md} size={Math.round(size / 2)} color={inkOn(color)} weight="semibold" />
    </ColorTile>
  )
}
