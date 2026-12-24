import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { whileSystemUI } from './appLock'

// Picking a photo or a PDF, for the IA screen's receipt and bank modes (hooks/useImageTransaction,
// hooks/useBankScreenshot) and for the chat's attach button (hooks/useChatAttachment). Each caller
// sends what it picked to its own endpoint.

export const readAsBase64 = (uri) => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })

/** What the IA screen has always picked with: compressed by the picker, with its base64 */
export const COMPRESSED_IMAGE = { mediaTypes: ['images'], quality: 0.7, base64: true }

/**
 * A photo from the camera or the library: its asset, or null when the user backs out. Throws
 * camera_permission_denied / gallery_permission_denied. `askLibrary: false` skips the library
 * permission: the system's photo picker hands over only the photo picked, without it.
 */
export async function pickImage(source, options = COMPRESSED_IMAGE, { askLibrary = true } = {}) {
  let result
  if (source === 'camera') {
    const { granted } = await whileSystemUI(() => ImagePicker.requestCameraPermissionsAsync())
    if (!granted) throw new Error('camera_permission_denied')
    result = await whileSystemUI(() => ImagePicker.launchCameraAsync(options))
  } else {
    if (askLibrary) {
      const { granted } = await whileSystemUI(() => ImagePicker.requestMediaLibraryPermissionsAsync())
      if (!granted) throw new Error('gallery_permission_denied')
    }
    result = await whileSystemUI(() => ImagePicker.launchImageLibraryAsync(options))
  }
  if (result.canceled || !result.assets?.[0]) return null
  return result.assets[0]
}

/** The picked image's base64: the picker's own when it made one */
export const imageBase64 = async (asset) => asset.base64 ?? (await readAsBase64(asset.uri))

/**
 * A PDF from Files: its asset, or null when the user backs out. Throws pdf_too_big over `maxBytes`,
 * before reading it into memory.
 */
export async function pickPdf({ maxBytes } = {}) {
  const doc = await whileSystemUI(() => DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false }))
  if (doc.canceled || !doc.assets?.[0]) return null
  const file = doc.assets[0]
  if (maxBytes != null && file.size != null && file.size > maxBytes) throw new Error('pdf_too_big')
  return file
}
