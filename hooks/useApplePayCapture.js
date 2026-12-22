import { use, useEffect } from 'react'
import { AppState } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { ExpensiaContext } from '@context/expensiaContext'
import { QK } from '@hooks/queries'
import { captureSupported, importCapturedPayments, writeCaptureContext } from '../services/applePayCapture'

/**
 * Brings in the Apple Pay payments captured while the app was closed (see services/applePayCapture),
 * and refreshes what the Shortcuts action reads (category buttons, accounts), each time the app is
 * in the foreground: on mount if it's active, and on every return to active. iOS builds with the
 * action only; elsewhere it does nothing.
 *
 * Never in the background: the action runs in the app's process, and with the app closed iOS
 * launches it in the background for that, which mounts this too. Importing does no harm now (it
 * leaves the activities alone), but the payment belongs to the next time the user opens the app.
 */
export default function useApplePayCapture() {
  const { user } = use(ExpensiaContext)
  const qc = useQueryClient()
  const hasUser = !!user
  const lang = user?.language === 'en' ? 'en' : 'es'

  useEffect(() => {
    if (!hasUser || !captureSupported()) return
    const run = async () => {
      try {
        const toInbox = await importCapturedPayments()
        if (toInbox) qc.invalidateQueries({ queryKey: QK.pendingPayments })
        await writeCaptureContext(lang)
      } catch (e) {
        console.log('Apple Pay import failed:', e)
      }
    }
    if (AppState.currentState === 'active') run()
    // An alert or Control Center bounces through inactive → active: importing again then finds
    // nothing new and costs one App Group read
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run()
    })
    return () => sub.remove()
  }, [hasUser, lang, qc])
}
