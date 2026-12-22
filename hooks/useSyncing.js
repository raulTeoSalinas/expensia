import { useEffect, useState } from 'react'
import { isSyncing, onSyncingChange } from '../services/syncService'

// Quick syncs (back in the foreground with nothing new) end within a moment:
// only show "Syncing…" for one still running after this long, so it doesn't flicker.
const SHOW_AFTER_MS = 600

/** Whether a full sync has been running for a moment (for a discreet indicator) */
export default function useSyncing() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let timer = null
    const update = (running) => {
      clearTimeout(timer)
      if (running) timer = setTimeout(() => setVisible(true), SHOW_AFTER_MS)
      else setVisible(false)
    }
    update(isSyncing())
    const unsubscribe = onSyncingChange(update)
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [])
  return visible
}
