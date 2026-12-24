import { useState } from 'react'
import { callAPI } from '../services/apiService'
import { aiContextBody } from '../services/aiContext'
import { throwIfPlanError } from '../services/subscriptionService'
import { formatLocalDate } from '@utils/dates'
import { imageBase64, pickImage, pickPdf, readAsBase64 } from '../services/mediaPicker'

export function useImageTransaction() {
  const [isLoading, setIsLoading] = useState(false)

  const parse = async (base64, mimeType, filename) => {
    setIsLoading(true)
    try {
      const res = await callAPI('/api/image-parse', {
        method: 'POST',
        body: JSON.stringify({
          fileBase64: base64,
          mimeType,
          filename,
          clientDate: formatLocalDate(new Date()),
          // Pay first, account later: an invisible account's accounts and categories (aiContext)
          ...(await aiContextBody()),
        }),
      })
      // No plan or no credits left: the screen opens the paywall or says when they renew
      throwIfPlanError(res)
      const { data, errorType } = res
      if (errorType) throw new Error(errorType)
      // { type, amount, globalCategoryId, customCategoryId, idAccount, date, description }
      return data
    } finally {
      setIsLoading(false)
    }
  }

  const parseFromCamera = async () => {
    const asset = await pickImage('camera')
    if (!asset) return null
    return parse(await imageBase64(asset), asset.mimeType ?? 'image/jpeg', 'photo.jpg')
  }

  const parseFromGallery = async () => {
    const asset = await pickImage('gallery')
    if (!asset) return null
    return parse(await imageBase64(asset), asset.mimeType ?? 'image/jpeg', asset.fileName ?? 'image.jpg')
  }

  const parseFromDocument = async () => {
    const file = await pickPdf()
    if (!file) return null
    return parse(await readAsBase64(file.uri), 'application/pdf', file.name ?? 'document.pdf')
  }

  return { isLoading, parseFromCamera, parseFromGallery, parseFromDocument }
}
