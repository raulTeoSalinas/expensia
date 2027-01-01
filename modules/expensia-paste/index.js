import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

// iOS only (the module isn't linked on Android, nor in a build from before it): there every call is
// a no-op and the input pastes text as always.
const native = Platform.OS === 'ios' ? requireOptionalNativeModule('ExpensiaPaste') : null

/**
 * Whether the TextInput with this `testID` takes an image from its own "Pegar". While it's off,
 * iOS doesn't offer "Pegar" with only an image copied, as before.
 */
export function setImagePaste(testID, enabled) {
  try {
    native?.setEnabled(testID, !!enabled)
  } catch {}
}

/** `onImage({ uri, width, height })`: an image pasted in an input that takes one, as a JPEG file. Returns the unsubscribe. */
export function addPasteImageListener(onImage) {
  if (!native) return () => {}
  try {
    const subscription = native.addListener('onPasteImage', onImage)
    return () => subscription.remove()
  } catch {
    return () => {}
  }
}
