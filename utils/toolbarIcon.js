import { useEffect, useReducer } from 'react'
import { Platform } from 'react-native'

// Stack.Toolbar.Button takes an SF Symbol's name on iOS, but on Android it draws only an image
// and leaves the button out otherwise (expo-router). So on Android the Material Symbol is drawn
// to an image once (expo-symbols) and kept here; the toolbar tints it like any other icon.

const ANDROID = Platform.OS === 'android'
// Drawn larger than the 24 dp the toolbar shows, so it stays sharp on dense screens
const DRAWN_SIZE = 96
const sources = new Map() // Material Symbol name -> image source, or null while it is drawn
const listeners = new Set()

function draw(md) {
  if (sources.has(md)) return
  sources.set(md, null)
  const { unstable_getMaterialSymbolSourceAsync } = require('expo-symbols')
  unstable_getMaterialSymbolSourceAsync(md, DRAWN_SIZE, '#000000')
    .then((source) => {
      sources.set(md, source)
      listeners.forEach((listener) => listener())
    })
    .catch(() => sources.delete(md))
}

/**
 * `icon(sf, md)` for a Stack.Toolbar.Button's `icon`: the SF Symbol's name on iOS, exactly as
 * before; on Android the Material Symbol's image, undefined (no button) until it is drawn.
 */
export function useToolbarIcon() {
  const [, redraw] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    if (!ANDROID) return
    listeners.add(redraw)
    return () => listeners.delete(redraw)
  }, [])
  return (sf, md) => {
    if (!ANDROID) return sf
    draw(md)
    return sources.get(md) ?? undefined
  }
}
