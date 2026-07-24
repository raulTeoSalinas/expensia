import { useState } from 'react'
import * as ImagePicker from 'expo-image-picker'
import * as FileSystem from 'expo-file-system/legacy'
import { callAPI } from '../services/apiService'

function formatLocalDate(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

async function readAsBase64(uri) {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })
}

export function useBankScreenshot() {
  const [isLoading, setIsLoading] = useState(false)

  const parse = async (base64, mimeType, negativeSign) => {
    setIsLoading(true)
    try {
      const { data, errorType } = await callAPI('/api/bank-parse', {
        method: 'POST',
        body: JSON.stringify({
          fileBase64: base64,
          mimeType,
          negativeSign,
          clientDate: formatLocalDate(new Date()),
        }),
      })
      if (errorType) throw new Error(errorType)
      // { transactions: [{ type, amount, date, description, globalCategoryId, customCategoryId }] }
      return data
    } finally {
      setIsLoading(false)
    }
  }

  const pickAndParse = async (source, negativeSign) => {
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
