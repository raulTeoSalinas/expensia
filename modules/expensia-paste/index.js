import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

// iOS only (the module isn't linked on Android, nor in a build from before it): there every call is
// a no-op and the input pastes text as always.
const native = Platform.OS === 'ios' ? requireOptionalNativeModule('ExpensiaPaste') : null

/**
 * Lets the TextInput with this `testID` take an image from its own "Pegar": `onImage({ uri, width,
 * height })` gets it as a JPEG file, and what's typed stays. Returns the unsubscribe.
 */
export function onPasteImage(testID, onImage) {
  if (!native) return () => {}
  let subscription
  try {
    subscription = native.addListener('onPasteImage', onImage)
    native.enable(testID)
  } catch {
    subscription?.remove()
    return () => {}
  }
  return () => {
    subscription.remove()
    try {
      native.disable(testID)
    } catch {}
  }
}
