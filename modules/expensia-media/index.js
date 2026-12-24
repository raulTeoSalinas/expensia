import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

// iOS only (the module isn't linked on Android, nor in a build from before it existed): there,
// dictation says it's unavailable and images go as the picker gave them.
const native = Platform.OS === 'ios' ? requireOptionalNativeModule('ExpensiaMedia') : null

/** Whether this build has the module at all */
export const hasMedia = () => !!native

/** { microphone, speech }: 'granted' | 'denied' | 'undetermined' each */
export function speechPermissions() {
  try {
    return native?.speechPermissions() ?? { microphone: 'denied', speech: 'denied' }
  } catch {
    return { microphone: 'denied', speech: 'denied' }
  }
}

/** Asks for what hasn't been answered yet; resolves to where both stand */
export async function requestSpeechPermissions() {
  if (!native) return { microphone: 'denied', speech: 'denied' }
  return native.requestSpeechPermissions()
}

/** Whether this phone can dictate in `locale` (e.g. 'es-MX') without the network */
export function isSpeechAvailable(locale) {
  try {
    return !!native?.isSpeechAvailable(locale)
  } catch {
    return false
  }
}

/** The short code a native error carries (not_authorized, unavailable, busy, no_microphone…) */
export const mediaErrorCode = (e) => {
  const text = String(e?.message ?? e ?? '')
  return ['not_authorized', 'unavailable', 'busy', 'no_microphone', 'image_unreadable'].find((c) => text.includes(c)) ?? 'failed'
}

export const startSpeech = (locale) => native?.startSpeech(locale)
export const stopSpeech = () => native?.stopSpeech()
export const cancelSpeech = () => native?.cancelSpeech()

/** Listens to dictation events ({ type, text?, code?, level? }); returns the subscription */
export const addSpeechListener = (listener) => native?.addListener('onSpeech', listener) ?? { remove() {} }

/** { base64, width, height, bytes }: the image drawn again as JPEG, its long side at most maxSide */
export async function downscaleJpeg(uri, maxSide = 1600, quality = 0.8) {
  if (!native) return null
  return native.downscaleJpeg(uri, maxSide, quality)
}

/** { pages, locked } of a PDF file; null where the module isn't there */
export async function pdfInfo(uri) {
  if (!native) return null
  try {
    return await native.pdfInfo(uri)
  } catch {
    return null
  }
}
