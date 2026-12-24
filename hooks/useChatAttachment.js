import { Linking } from 'react-native'
import { downscaleJpeg, hasMedia, mediaErrorCode, pdfInfo } from '../modules/expensia-media'
import { showAlert } from '@utils/keyboard'
import haptics from '@utils/haptics'
import { imageBase64, pickImage, pickPdf, readAsBase64 } from '../services/mediaPicker'

// What the chat sends with a message (proposal: propuesta-chat-voz-fotos-lotes.md). An image is
// drawn again at most 1,600 px on its long side as JPEG; the server takes up to about 4 MB of it.
// A PDF statement goes as it is: up to 10 MB and 20 pages.
export const IMAGE_MAX_SIDE = 1600
const IMAGE_MAX_BYTES = 4 * 1024 * 1024
export const PDF_MAX_BYTES = 10 * 1024 * 1024
export const PDF_MAX_PAGES = 20

// Full quality when the module draws it again (that sets the size); a build without it lets the
// picker compress, the only reduction it gets
const pickerOptions = () =>
  hasMedia()
    ? { mediaTypes: ['images'], quality: 1, base64: false, exif: false }
    : { mediaTypes: ['images'], quality: 0.5, base64: true, exif: false }

// base64's length in bytes of what it encodes
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)

async function imageAttachment(asset) {
  // The module draws it again; a build without it sends what the picker made (already JPEG)
  let shot = await downscaleJpeg(asset.uri, IMAGE_MAX_SIDE, 0.8)
  if (shot && shot.bytes > IMAGE_MAX_BYTES) shot = await downscaleJpeg(asset.uri, IMAGE_MAX_SIDE, 0.6)
  const data = shot?.base64 ?? (await imageBase64(asset))
  const bytes = shot?.bytes ?? decodedBytes(data)
  if (bytes > IMAGE_MAX_BYTES) throw new Error('image_too_big')
  return {
    type: 'image',
    mime: 'image/jpeg',
    data,
    bytes,
    uri: asset.uri,
    width: shot?.width ?? asset.width,
    height: shot?.height ?? asset.height,
  }
}

/**
 * The attach button's three sources. Each resolves to an attachment, or null when the user backs
 * out or a problem was already explained in an alert. `t` is chatScreen.attach, `pdfText`
 * iaTransactionsScreen (its bankPdf* messages).
 */
export function useChatAttachment(t, pdfText) {
  const fail = (title, body, settings) => {
    haptics.warning()
    showAlert(
      title,
      body,
      settings
        ? [
            { text: t.notNow, style: 'cancel' },
            { text: t.openSettings, onPress: () => Linking.openSettings() },
          ]
        : undefined,
    )
    return null
  }

  const fromImage = async (asset) => {
    if (!asset) return null
    try {
      return await imageAttachment(asset)
    } catch (e) {
      if (e?.message === 'image_too_big') return fail(t.failedTitle, t.imageTooBig)
      return fail(t.failedTitle, mediaErrorCode(e) === 'image_unreadable' ? t.imageUnreadable : t.failedBody)
    }
  }

  const camera = async () => {
    try {
      return await fromImage(await pickImage('camera', pickerOptions()))
    } catch (e) {
      if (e?.message === 'camera_permission_denied') return fail(t.cameraDeniedTitle, t.cameraDeniedBody, true)
      return fail(t.failedTitle, t.failedBody)
    }
  }

  // The system's photo picker needs no permission: it hands over only the photo the user picks
  const photos = async () => {
    try {
      return await fromImage(await pickImage('gallery', { ...pickerOptions(), selectionLimit: 1 }, { askLibrary: false }))
    } catch {
      return fail(t.failedTitle, t.failedBody)
    }
  }

  // The IA screen's statement messages (iaTransactionsScreen.bankPdf*), with this chat's limits
  const pdf = async () => {
    let file
    try {
      file = await pickPdf({ maxBytes: PDF_MAX_BYTES })
    } catch (e) {
      return fail(t.failedTitle, e?.message === 'pdf_too_big' ? pdfText.bankPdfTooBig : t.failedBody)
    }
    if (!file) return null
    const info = await pdfInfo(file.uri)
    if (info?.locked) return fail(t.failedTitle, pdfText.bankPdfLocked)
    if (info && info.pages > PDF_MAX_PAGES) return fail(t.failedTitle, t.pdfTooLong(PDF_MAX_PAGES))
    if (info && info.pages === 0) return fail(t.failedTitle, pdfText.bankPdfUnreadable)
    let data
    try {
      data = await readAsBase64(file.uri)
    } catch {
      return fail(t.failedTitle, pdfText.bankPdfUnreadable)
    }
    const bytes = file.size ?? decodedBytes(data)
    if (bytes > PDF_MAX_BYTES) return fail(t.failedTitle, pdfText.bankPdfTooBig)
    return { type: 'pdf', mime: 'application/pdf', data, bytes, name: file.name ?? 'statement.pdf', pages: info?.pages ?? null }
  }

  return { camera, photos, pdf }
}
