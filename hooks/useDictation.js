import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking } from 'react-native'
import {
  addSpeechListener,
  cancelSpeech,
  hasMedia,
  isSpeechAvailable,
  mediaErrorCode,
  requestSpeechPermissions,
  speechPermissions,
  startSpeech,
  stopSpeech,
} from '../modules/expensia-media'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'

// The languages dictation tries, in order, for the app's language: the first this phone can
// recognize without the network wins
const LOCALES = { es: ['es-MX', 'es-US', 'es-ES'], en: ['en-US', 'en-GB'] }

// A dictation ends by itself after this long, so a forgotten mic doesn't stay on
const MAX_MS = 60_000

/**
 * Dictation into the chat's composer, on the phone only (modules/expensia-media): no audio leaves
 * it. What is heard is added after the text already there, for the user to check before sending.
 * The user typing meanwhile ends it and keeps what they typed.
 *
 * `getText` / `setText` read and write the composer; `t` is chatScreen.voice.
 */
export function useDictation({ lang, getText, setText, t }) {
  const [listening, setListening] = useState(false)
  const base = useRef('')
  // Off once the user types, or the dictation is cancelled: results still on their way are dropped
  const live = useRef(false)
  const timer = useRef(null)
  const setTextRef = useRef(setText)
  setTextRef.current = setText

  const finish = useCallback(() => {
    clearTimeout(timer.current)
    live.current = false
    setListening(false)
  }, [])

  useEffect(() => {
    const sub = addSpeechListener((e) => {
      if (e.type === 'level') return
      if (e.type === 'partial' || e.type === 'final') {
        if (!live.current) return
        const heard = (e.text ?? '').trim()
        if (heard) setTextRef.current(base.current ? `${base.current} ${heard}` : heard)
        return
      }
      if (e.type === 'error') {
        if (live.current) {
          haptics.error()
          showAlert(t.failedTitle, t.failedBody)
        }
        finish()
        return
      }
      if (e.type === 'end') finish()
    })
    return () => sub.remove()
  }, [finish, t])

  // Leaving the chat ends it
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (live.current) cancelSpeech()?.catch?.(() => {})
    },
    [],
  )

  const askForSettings = () =>
    showAlert(t.deniedTitle, t.deniedBody, [
      { text: t.notNow, style: 'cancel' },
      { text: t.openSettings, onPress: () => Linking.openSettings() },
    ])

  const start = async () => {
    // A build from before the module, or Android
    if (!hasMedia()) return showAlert(t.unavailableTitle, t.unavailableBody)

    let perms = speechPermissions()
    if (perms.microphone === 'undetermined' || perms.speech === 'undetermined') perms = await requestSpeechPermissions()
    if (perms.microphone !== 'granted' || perms.speech !== 'granted') {
      haptics.warning()
      return askForSettings()
    }

    const locale = (LOCALES[lang] ?? LOCALES.es).find(isSpeechAvailable)
    if (!locale) return showAlert(t.unavailableTitle, t.unavailableBody)

    base.current = (getText() ?? '').trimEnd()
    live.current = true
    setListening(true)
    haptics.light()
    try {
      await startSpeech(locale)
      timer.current = setTimeout(() => void stop(), MAX_MS)
    } catch (e) {
      finish()
      const code = mediaErrorCode(e)
      if (code === 'not_authorized') return askForSettings()
      if (code === 'unavailable') return showAlert(t.unavailableTitle, t.unavailableBody)
      haptics.error()
      showAlert(t.failedTitle, code === 'no_microphone' ? t.noMicrophoneBody : t.failedBody)
    }
  }

  // Stops listening; the last words still land, then it ends
  const stop = async () => {
    clearTimeout(timer.current)
    if (!listening && !live.current) return
    haptics.light()
    try {
      await stopSpeech()
    } catch {
      finish()
    }
  }

  // The user typed, or sent: keep the text as it is and drop anything still coming
  const detach = () => {
    if (!live.current) return
    finish()
    cancelSpeech()?.catch?.(() => {})
  }

  const toggle = () => (listening ? stop() : start())

  return { listening, toggle, detach }
}
