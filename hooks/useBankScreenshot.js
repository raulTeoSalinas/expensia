import { useState } from 'react'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { callAPI } from '../services/apiService'
import { aiContextBody } from '../services/aiContext'
import { throwIfPlanError } from '../services/subscriptionService'

function formatLocalDate(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

async function readAsBase64(uri) {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })
}

// The API takes request bodies up to 25 MB on its AI routes (expensia-api README) and base64 adds a
// third, so a file over ~18 MB can only come back as 413. Refuse it before reading it into memory.
const MAX_PDF_BYTES = 18 * 1024 * 1024

// The API explains why it rejected a statement (see expensia-api README, bank-parse).
function pdfError(status, message) {
  if (status === 413) return 'pdf_too_big'
  if (/password/i.test(message ?? '')) return 'pdf_locked'
  if (/too long/i.test(message ?? '')) return 'pdf_too_long'
  return 'pdf_unreadable'
}

export function useBankScreenshot() {
  const [isLoading, setIsLoading] = useState(false)

  const parse = async (base64, mimeType, negativeSign, filename) => {
    setIsLoading(true)
    try {
      const res = await callAPI('/api/bank-parse', {
        method: 'POST',
        body: JSON.stringify({
          fileBase64: base64,
          mimeType,
          filename,
          negativeSign,
          clientDate: formatLocalDate(new Date()),
          // Pay first, account later: an invisible account's accounts and categories (aiContext)
          ...(await aiContextBody()),
        }),
      })
      // No plan or no credits left: the screen opens the paywall or says when they renew
      throwIfPlanError(res)
      const { data, errorType, status, errorMessage } = res
      if (errorType === 'CLIENT' && mimeType === 'application/pdf') throw new Error(pdfError(status, errorMessage))
      if (errorType) throw new Error(errorType)
      // { transactions: [{ type, amount, date, description, globalCategoryId, customCategoryId }] }
      return data
    } finally {
      setIsLoading(false)
    }
  }

  // source: 'camera' | 'gallery' (a screenshot) | 'pdf' (an account statement)
  const pickAndParse = async (source, negativeSign) => {
    if (source === 'pdf') {
      const doc = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true })
      if (doc.canceled) return null
      const file = doc.assets[0]
      if (file.size != null && file.size > MAX_PDF_BYTES) throw new Error('pdf_too_big')
      return parse(await readAsBase64(file.uri), 'application/pdf', negativeSign, file.name ?? 'statement.pdf')
    }

    let result
    if (source === 'camera') {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync()
      if (!granted) throw new Error('camera_permission_denied')
      result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, base64: true })
    } else {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!granted) throw new Error('gallery_permission_denied')
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true })
    }
    if (result.canceled) return null

    const asset = result.assets[0]
    const b64 = asset.base64 ?? (await readAsBase64(asset.uri))
    return parse(b64, asset.mimeType ?? 'image/jpeg', negativeSign)
  }

  return { isLoading, pickAndParse }
}
