import { Platform } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { requireOptionalNativeModule } from 'expo'

// iOS only (the module isn't linked on Android, nor in a build from before it): there every call is
// a no-op, the input pastes text as always, and readClipboardImage answers undefined.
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

/**
 * Whether the clipboard holds an image, without asking the user. On iOS it counts any image type
 * (expo-clipboard's check misses a photo copied as HEIC); elsewhere it's expo-clipboard's.
 */
export async function hasClipboardImage() {
  try {
    return native ? !!(await native.hasImage()) : await Clipboard.hasImageAsync()
  } catch {
    return false
  }
}

/**
 * The clipboard's image saved as a JPEG file ({ uri, width, height }, on white where it was
 * transparent), null when there's none, or undefined where this module doesn't exist. iOS may ask
 * the user first (its paste prompt).
 */
export async function readClipboardImage() {
  if (!native) return undefined
  return (await native.readImage()) ?? null
}
