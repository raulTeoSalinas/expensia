import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking } from 'react-native'
import { ExpoSpeechRecognitionModule as Speech } from 'expo-speech-recognition'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { whileSystemUI } from '../services/appLock'

// The language dictation listens in, for the app's language
const LOCALES = { es: 'es-MX', en: 'en-US' }

// A dictation ends by itself after this long, so a forgotten mic doesn't stay on
const MAX_MS = 60_000

// What the recognizer says when there is no recognition at all: no service for the language, or no
// connection for Apple's (permissions are checked before starting)
const UNAVAILABLE = ['not-allowed', 'language-not-supported', 'service-not-allowed', 'network']
// iOS's answer when on-device recognition was asked for a language this phone has no model for
const NO_LOCAL_MODEL = /on-device/i
// Nothing heard, or the user stopped before anything was: just the end
const SILENT = ['aborted', 'no-speech']

// Two pieces of text with a space between them, when both have something
const join = (a, b) => (a && b ? `${a} ${b}` : a || b)

// The same words, whatever the case, accents or punctuation
const plain = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
const same = (a, b) => plain(a) === plain(b)

/** Listens to the microphone's level while dictating, 0 (silence) to 1; returns the subscription */
export const addDictationLevelListener = (listener) =>
  Speech.addListener('volumechange', (e) => listener(Math.max(0, Math.min(1, (e.value ?? 0) / 10))))

/**
 * Dictation into the chat's composer (expo-speech-recognition). It runs on the phone when the phone
 * has a model for the language; otherwise Apple's speech service turns the audio into text. The
 * audio never goes to Expensia or OpenAI. What is heard is added after the text already there, for
 * the user to check before sending. The user typing meanwhile ends it and keeps what they typed.
 *
 * `getText` / `setText` read and write the composer; `t` is chatScreen.voice.
 */
export function useDictation({ lang, getText, setText, t }) {
  const [listening, setListening] = useState(false)
  // The text kept so far (what was there before, and the stretches already heard), and the
  // stretch being heard now
  const base = useRef('')
  const segment = useRef('')
  // This dictation's stretches already kept (all of them, and the last one): the end of the
  // dictation may send the last one, or all of it, again
  const heardSoFar = useRef('')
  const lastFinal = useRef('')
  // Off once the user types, or the dictation is cancelled: results still on their way are dropped
  const live = useRef(false)
  const timer = useRef(null)
  // Whether this dictation runs on the phone, and whether it is restarting with Apple's service
  const onDevice = useRef(false)
  const fallingBack = useRef(false)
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
        // On iOS 18 and later a pause ends a stretch with a final result, and what follows is a new
        // stretch on its own ("gasté 30 pesos", a pause, "en mi American Express"): each final
        // stretch is kept, and the next one is added after it
        let heard = (e.results?.[0]?.transcript ?? '').trim()
        if (!segment.current && heardSoFar.current) {
          // The closing result may repeat the last stretch, or all of them
          if (e.isFinal && (same(heard, lastFinal.current) || same(heard, heardSoFar.current))) return
          if (heard.toLowerCase().startsWith(heardSoFar.current.toLowerCase())) heard = heard.slice(heardSoFar.current.length).trim()
        }
        if (!heard) return
        if (e.isFinal) {
          base.current = join(base.current, heard)
          heardSoFar.current = join(heardSoFar.current, heard)
          lastFinal.current = heard
          segment.current = ''
          setTextRef.current(base.current)
          return
        }
        segment.current = heard
        setTextRef.current(join(base.current, heard))
      }),
      Speech.addListener('error', (e) => {
        // No model for this language on the phone: Apple's service takes over once the end arrives
        if (live.current && onDevice.current && e.error === 'not-allowed' && NO_LOCAL_MODEL.test(e.message ?? '')) {
          fallingBack.current = true
          return
        }
        const wasLive = live.current
        finish()
        if (!wasLive || SILENT.includes(e.error)) return
        const text = tRef.current
        if (UNAVAILABLE.includes(e.error)) return showAlert(text.unavailableTitle, text.unavailableBody)
        haptics.error()
        showAlert(text.failedTitle, e.error === 'audio-capture' ? text.noMicrophoneBody : text.failedBody)
      }),
      Speech.addListener('end', () => {
        if (fallingBack.current) {
          fallingBack.current = false
          segment.current = ''
          heardSoFar.current = ''
          lastFinal.current = ''
          if (live.current) return listen(false)
        }
        finish()
      }),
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

  // Starts the recognizer, on the phone or with Apple's service
  const listenRef = useRef(null)
  listenRef.current = (local) => {
    onDevice.current = local
    Speech.start({
      lang: LOCALES[lang] ?? LOCALES.es,
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: local,
      addsPunctuation: true,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    })
  }
  const listen = (local) => listenRef.current(local)

  const start = async () => {
    // Microphone and speech recognition, asked together the first time
    let perms = await Speech.getPermissionsAsync()
    if (!perms.granted && perms.canAskAgain) perms = await whileSystemUI(() => Speech.requestPermissionsAsync())
    if (!perms.granted) {
      haptics.warning()
      return askForSettings()
    }
    if (!Speech.isRecognitionAvailable()) return showAlert(t.unavailableTitle, t.unavailableBody)

    base.current = (getText() ?? '').trimEnd()
    segment.current = ''
    heardSoFar.current = ''
    lastFinal.current = ''
    live.current = true
    fallingBack.current = false
    setListening(true)
    haptics.light()
    // On the phone first; iOS says so if it has no model for this language, and then Apple's
    // service is used (the 'error' and 'end' listeners above). Android's recognizer picks on-device
    // or online by itself; asking it for on-device fails where the language pack isn't installed.
    listen(process.env.EXPO_OS === 'android' ? false : Speech.supportsOnDeviceRecognition())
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
