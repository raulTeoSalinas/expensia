import { Linking } from 'react-native'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { showAlert } from '@utils/keyboard'
import haptics from '@utils/haptics'
import { pickImage, pickPdf, readAsBase64 } from '../services/mediaPicker'

// What the chat sends with a message (proposal: propuesta-chat-voz-fotos-lotes.md). An image is
// drawn again at most 1,600 px on its long side as JPEG; the server takes up to about 4 MB of it.
// A PDF statement goes as it is, up to 10 MB: its pages and password are the server's to check
// (pdf_too_many_pages, pdf_password, pdf_unreadable).
export const IMAGE_MAX_SIDE = 1600
const IMAGE_MAX_BYTES = 4 * 1024 * 1024
export const PDF_MAX_BYTES = 10 * 1024 * 1024

// Full quality from the picker: the manipulator sets the size
const PICKER_OPTIONS = { mediaTypes: ['images'], quality: 1, base64: false, exif: false }

// base64's length in bytes of what it encodes
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)

async function imageAttachment(asset) {
  const context = ImageManipulator.manipulate(asset.uri)
  if (Math.max(asset.width ?? 0, asset.height ?? 0) > IMAGE_MAX_SIDE) {
    context.resize(asset.width >= asset.height ? { width: IMAGE_MAX_SIDE } : { height: IMAGE_MAX_SIDE })
  }
  const image = await context.renderAsync()
  let shot = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true })
  if (decodedBytes(shot.base64) > IMAGE_MAX_BYTES) shot = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true })
  const bytes = decodedBytes(shot.base64)
  if (bytes > IMAGE_MAX_BYTES) throw new Error('image_too_big')
  return { type: 'image', mime: 'image/jpeg', data: shot.base64, bytes, uri: shot.uri, width: shot.width, height: shot.height }
}

/**
 * The attach button's three sources, plus `clipboard` for an image pasted in the chat field. Each
 * resolves to an attachment, or null when the user backs out or a problem was already explained in
 * an alert. `t` is chatScreen.attach, `pdfText` iaTransactionsScreen (its bankPdf* messages).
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
      return fail(t.failedTitle, t.imageUnreadable)
    }
  }

  const camera = async () => {
    try {
      return await fromImage(await pickImage('camera', PICKER_OPTIONS))
    } catch (e) {
      if (e?.message === 'camera_permission_denied') return fail(t.cameraDeniedTitle, t.cameraDeniedBody, true)
      return fail(t.failedTitle, t.failedBody)
    }
  }

  // The system's photo picker needs no permission: it hands over only the photo the user picks
  const photos = async () => {
    try {
      return await fromImage(await pickImage('gallery', { ...PICKER_OPTIONS, selectionLimit: 1 }, { askLibrary: false }))
    } catch {
      return fail(t.failedTitle, t.failedBody)
    }
  }

  // The IA screen's statement messages (iaTransactionsScreen.bankPdf*), with this chat's size limit
  const pdf = async () => {
    let file
    try {
      file = await pickPdf({ maxBytes: PDF_MAX_BYTES })
    } catch (e) {
      return fail(t.failedTitle, e?.message === 'pdf_too_big' ? pdfText.bankPdfTooBig : t.failedBody)
    }
    if (!file) return null
    let data
    try {
      data = await readAsBase64(file.uri)
    } catch {
      return fail(t.failedTitle, pdfText.bankPdfUnreadable)
    }
    const bytes = file.size ?? decodedBytes(data)
    if (bytes > PDF_MAX_BYTES) return fail(t.failedTitle, pdfText.bankPdfTooBig)
    // `uri`: the picker's copy in the cache, for the chat's preview
    return { type: 'pdf', mime: 'application/pdf', data, bytes, name: file.name ?? 'statement.pdf', uri: file.uri }
  }

  // An image pasted in the chat field (long press > Pegar): modules/expensia-paste already saved it
  // as a JPEG with its size in pixels, read inside iOS's own paste (no prompt)
  const clipboard = (pasted) => fromImage(pasted)

  return { camera, photos, pdf, clipboard }
}
