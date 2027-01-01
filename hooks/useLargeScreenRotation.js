import { useEffect } from 'react'
import { Dimensions } from 'react-native'
import * as ScreenOrientation from 'expo-screen-orientation'

// A screen whose shorter side reaches this many points is a large screen: an iPad, or a Duo
// opened up. It's the screen that counts, not the window, so a narrow window of an iPad turns too.
const LARGE_SCREEN = 600
// Every iPhone is narrower than this, width over height (an iPhone SE is 0.56, the rest about 0.46);
// a Duo is squarer, open or closed
const PHONE_SHAPE = 0.6
// How long an unlock gets to show the real screen before the app is held upright again
const PROBE_MS = 700

const isLarge = ({ width, height }) => Math.min(width, height) >= LARGE_SCREEN
const notPhoneShaped = ({ width, height }) => Math.min(width, height) / Math.max(width, height) > PHONE_SHAPE

const unlock = () => ScreenOrientation.unlockAsync().catch(() => {})
const holdUpright = () => ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {})

/**
 * The app starts held upright (app.json, expo-screen-orientation's initialOrientation), and on a
 * phone it stays that way. On a large screen it turns with the device and fills the screen: held
 * upright there, iOS shows it as a phone-shaped window with black bars on the sides.
 *
 * While the app is held upright, iOS reports that phone-shaped window as the screen, so an open Duo
 * can't be told from a closed one. When the screen isn't shaped like an iPhone's, the app lets go
 * for a moment: on a large screen iOS then reports it as it is and the app stays free; otherwise it's
 * held upright again. A Duo changes screen as it opens and closes, so this runs again each time.
 * An iPhone never gets there: it's held upright from launch, as always.
 */
export default function useLargeScreenRotation() {
  useEffect(() => {
    let unlocked = false
    let probe = null
    const follow = (screen) => {
      if (isLarge(screen)) {
        clearTimeout(probe)
        probe = null
        if (!unlocked) unlock()
        unlocked = true
      } else if (unlocked) {
        // A Duo closed: back to a phone's screen
        unlocked = false
        holdUpright()
      } else if (!notPhoneShaped(screen)) {
        // An iPhone: upright, as app.json's initialOrientation already holds it (this only matters
        // if the app ever starts without that lock)
        holdUpright()
      } else if (!probe) {
        unlock()
        probe = setTimeout(() => {
          probe = null
          if (!isLarge(Dimensions.get('screen'))) holdUpright()
        }, PROBE_MS)
      }
    }
    follow(Dimensions.get('screen'))
    const subscription = Dimensions.addEventListener('change', ({ screen }) => follow(screen))
    return () => {
      clearTimeout(probe)
      subscription.remove()
    }
  }, [])
}
