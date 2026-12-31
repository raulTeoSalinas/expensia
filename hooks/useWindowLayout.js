import { useCallback, useState } from 'react'
import { useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { gutter } from '@theme/tokens'

// The layout follows the width there is, never the device model: an iPhone, a closed Duo, an iPad
// in Split View and a phone-sized window all get the same compact layout. The width that counts
// is the screen's own (a sheet on an iPad is narrower than the window), less any side safe area it
// reaches (a Duo or an iPad in landscape puts the tab bar on the right as a rail, and reports it as
// a safe area).
//   compact  < 600 pt  the phone layout, exactly as it is
//   medium   600-819   one centered column
//   wide     ≥ 820     one centered column, or two where a screen has them (Resumen)
export const BREAKPOINTS = { medium: 600, wide: 820 }

// The widest a screen's content gets: one column (chat, forms, Ajustes, Pro) and two
export const MAX_WIDTH = { column: 680, columns: 1160 }

/**
 * The size class of the space a screen has, and the horizontal padding that keeps its content clear
 * of the side safe areas and centered at a maximum width.
 *
 * Put `measure` on the screen's outermost view (onLayout): then the width is that view's and only
 * the safe area on a side it actually reaches counts, so a sheet in the middle of an iPad isn't
 * padded for a rail it doesn't touch. Without it, the screen is taken to fill the window.
 *
 * `pad(max)` gives { paddingLeft, paddingRight }: the gutter plus each side's safe area, and on
 * anything wider than compact, whatever centers a column `max` wide. On an iPhone upright that's
 * the gutter alone, as before.
 */
export function useWindowLayout() {
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [frame, setFrame] = useState(null)
  const measure = useCallback((e) => {
    e.currentTarget?.measureInWindow?.((x, y, width) => {
      if (width > 0) setFrame((f) => (f && f.x === x && f.width === width ? f : { x, width }))
    })
  }, [])

  const x = frame?.x ?? 0
  const width = frame?.width ?? window.width
  const left = Math.max(0, insets.left - x)
  const right = Math.max(0, insets.right - (window.width - x - width))
  const usable = width - left - right
  const size = usable >= BREAKPOINTS.wide ? 'wide' : usable >= BREAKPOINTS.medium ? 'medium' : 'compact'

  const pad = (max = MAX_WIDTH.column, edge = gutter) => {
    const extra = size === 'compact' ? 0 : Math.max(0, (usable - 2 * edge - max) / 2)
    return { paddingLeft: left + edge + extra, paddingRight: right + edge + extra }
  }

  return { x, width, usable, size, compact: size === 'compact', columns: size === 'wide' ? 2 : 1, pad, measure }
}
