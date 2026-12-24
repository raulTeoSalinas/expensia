import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking } from 'react-native'
import { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'

// The language dictation listens in, for the app's language
const LOCALES = { es: 'es-MX', en: 'en-US' }

// A dictation ends by itself after this long, so a forgotten mic doesn't stay on
const MAX_MS = 60_000

// What the recognizer says when it can't listen on this phone (with requiresOnDeviceRecognition
// iOS answers not-allowed rather than use the network; permissions are checked before starting)
const UNAVAILABLE = ['not-allowed', 'language-not-supported', 'service-not-allowed']
// Nothing heard, or the user stopped before anything was: just the end
const SILENT = ['aborted', 'no-speech']

/** Listens to the microphone's level while dictating, 0 (silence) to 1; returns the subscription */
export const addDictationLevelListener = (listener) =>
  Speech.addListener('volumechange', (e) => listener(Math.max(0, Math.min(1, (e.value ?? 0) / 10))))

/**
 * Dictation into the chat's composer, on the phone only (expo-speech-recognition with
 * requiresOnDeviceRecognition): no audio leaves it. What is heard is added after the text already
 * there, for the user to check before sending. The user typing meanwhile ends it and keeps what
 * they typed.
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
  const tRef = useRef(t)
  tRef.current = t

  const finish = useCallback(() => {
    clearTimeout(timer.current)
    live.current = false
    setListening(false)
  }, [])

  useEffect(() => {
    const subs = [
      Speech.addListener('result', (e) => {
        if (!live.current) return
        const heard = (e.results?.[0]?.transcript ?? '').trim()
        if (heard) setTextRef.current(base.current ? `${base.current} ${heard}` : heard)
      }),
      Speech.addListener('error', (e) => {
        const wasLive = live.current
        finish()
        if (!wasLive || SILENT.includes(e.error)) return
        const text = tRef.current
        if (UNAVAILABLE.includes(e.error)) return showAlert(text.unavailableTitle, text.unavailableBody)
        haptics.error()
        showAlert(text.failedTitle, e.error === 'audio-capture' ? text.noMicrophoneBody : text.failedBody)
      }),
      Speech.addListener('end', finish),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [finish])

  // Leaving the chat ends it
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (live.current) Speech.abort()
    },
    [],
  )

  const askForSettings = () =>
    showAlert(t.deniedTitle, t.deniedBody, [
      { text: t.notNow, style: 'cancel' },
      { text: t.openSettings, onPress: () => Linking.openSettings() },
    ])

  const start = async () => {
    // Microphone and speech recognition, asked together the first time
    let perms = await Speech.getPermissionsAsync()
    if (!perms.granted && perms.canAskAgain) perms = await Speech.requestPermissionsAsync()
    if (!perms.granted) {
      haptics.warning()
      return askForSettings()
    }
    if (!Speech.isRecognitionAvailable()) return showAlert(t.unavailableTitle, t.unavailableBody)

    base.current = (getText() ?? '').trimEnd()
    live.current = true
    setListening(true)
    haptics.light()
    Speech.start({
      lang: LOCALES[lang] ?? LOCALES.es,
      interimResults: true,
      continuous: true,
      // Never the network: no audio leaves the phone
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    })
    timer.current = setTimeout(() => stop(), MAX_MS)
  }

  // Stops listening; the last words still land, then it ends
  const stop = () => {
    clearTimeout(timer.current)
    if (!live.current) return
    haptics.light()
    Speech.stop()
  }

  // The user typed, or sent: keep the text as it is and drop anything still coming
  const detach = () => {
    if (!live.current) return
    finish()
    Speech.abort()
  }

  const toggle = () => (listening ? stop() : start())

  return { listening, toggle, detach }
}
