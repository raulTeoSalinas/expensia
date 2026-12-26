import { useState } from 'react'
import { callAPI } from '../services/apiService'
import { aiContextBody } from '../services/aiContext'
import { throwIfPlanError } from '../services/subscriptionService'
import { formatLocalDate } from '@utils/dates'
import { reportAiRequestFailed } from '../services/monitoring'
import { imageBase64, pickImage, pickPdf, readAsBase64 } from '../services/mediaPicker'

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
      // A statement the server can't take (too big, locked, too long) is the file, not a bug: its
      // reason goes as the code, and services/monitoring leaves those out. Codes only, never the
      // file or what the server said about it.
      const pdfProblem = errorType === 'CLIENT' && mimeType === 'application/pdf' ? pdfError(status, errorMessage) : null
      if (errorType) reportAiRequestFailed({ route: 'bank-parse', status, code: res.errorCode ?? pdfProblem, errorType })
      if (pdfProblem) throw new Error(pdfProblem)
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
      const file = await pickPdf({ maxBytes: MAX_PDF_BYTES })
      if (!file) return null
      return parse(await readAsBase64(file.uri), 'application/pdf', negativeSign, file.name ?? 'statement.pdf')
    }
    const asset = await pickImage(source === 'camera' ? 'camera' : 'gallery')
    if (!asset) return null
    return parse(await imageBase64(asset), asset.mimeType ?? 'image/jpeg', negativeSign)
  }

  return { isLoading, pickAndParse }
}
