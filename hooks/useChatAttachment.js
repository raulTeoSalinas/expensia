import { Linking } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import * as FileSystem from 'expo-file-system/legacy'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { whileSystemUI } from '../services/appLock'
import { hasClipboardImage, readClipboardImage } from '../modules/expensia-paste'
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
  // An image without its size (the clipboard's) is measured first, in pixels
  if (!asset.width || !asset.height) {
    const probe = await ImageManipulator.manipulate(asset.uri).renderAsync()
    asset = { ...asset, width: probe.width, height: probe.height }
  }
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
 * The attach button's sources: camera, photos, PDF and the clipboard. Each resolves to an
 * attachment, or null when the user backs out or a problem was already explained in an alert. `t`
 * is chatScreen.attach, `pdfText` iaTransactionsScreen (its bankPdf* messages).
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

  // An image copied to the clipboard. `pasted` is the file the chat field's own "Pegar" saved
  // (modules/expensia-paste, read without asking); without it the clipboard is read here, which iOS
  // may confirm with its paste prompt (system UI, so the app lock lets it be). On iOS the module
  // reads it (a transparent PNG goes on white); elsewhere expo-clipboard does.
  const clipboard = async (pasted) => {
    if (pasted) return fromImage(pasted)
    let saved
    try {
      saved = await whileSystemUI(() => readClipboardImage())
    } catch {
      return fail(t.failedTitle, t.failedBody)
    }
    // Nothing read: either the image is gone, or iOS didn't allow the read (the user said no to its
    // prompt, or "Pegar desde otras apps" is off). The field's own "Pegar" needs no permission.
    if (saved === null) return fail(t.failedTitle, (await hasClipboardImage()) ? t.pasteDenied : t.pasteEmpty)
    if (saved) return fromImage(saved)
    let image
    try {
      image = await whileSystemUI(() => Clipboard.getImageAsync({ format: 'jpeg', jpegQuality: 1 }))
    } catch {
      return fail(t.failedTitle, t.failedBody)
    }
    const b64 = image?.data?.replace(/^data:[^,]*,/, '')
    if (!b64) return fail(t.failedTitle, t.pasteEmpty)
    const uri = `${FileSystem.cacheDirectory}pasted-${Date.now()}.jpg`
    try {
      await FileSystem.writeAsStringAsync(uri, b64, { encoding: FileSystem.EncodingType.Base64 })
    } catch {
      return fail(t.failedTitle, t.imageUnreadable)
    }
    return fromImage({ uri })
  }

  return { camera, photos, pdf, clipboard }
}
