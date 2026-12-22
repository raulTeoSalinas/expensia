import { use, useEffect } from 'react'
import { AppState } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { ExpensiaContext } from '@context/expensiaContext'
import { QK } from '@hooks/queries'
import { captureSupported, importCapturedPayments, writeCaptureContext } from '../services/applePayCapture'

/**
 * Brings in the Apple Pay payments captured while the app was closed (see services/applePayCapture),
 * and refreshes what the Shortcuts action reads (category buttons, accounts), each time the app
 * opens or comes back to the foreground. iOS builds with the action only; elsewhere it does nothing.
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
    run()
    // Only a real return from the background counts as opening the app. An alert, Control
    // Center or locking the screen bounces through inactive → active, and importing then would
    // end the activity the user is about to see on the lock screen.
    let last = AppState.currentState
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && last === 'background') run()
      last = state
    })
    return () => sub.remove()
  }, [hasUser, lang, qc])
}
