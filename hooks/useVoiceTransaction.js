import { useState, useRef, useEffect } from 'react'
import {
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio'
import * as FileSystem from 'expo-file-system/legacy'
import { callAPI } from '../services/apiService'
import { aiContextBody } from '../services/aiContext'
import { throwIfPlanError } from '../services/subscriptionService'

// Returns local date as YYYY-MM-DD using the device timezone
function formatLocalDate(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function useVoiceTransaction() {
  const [isRecording, setIsRecording] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
  const recorderState = useAudioRecorderState(recorder, 100) // metering poll interval (ms)
  const recordingRef = useRef(false)

  const meteringDb = isRecording && recorderState.metering != null ? recorderState.metering : -160

  // Stop recording if the component unmounts while recording is active
  useEffect(() => {
    return () => {
      if (recordingRef.current) {
        recordingRef.current = false
        recorder.stop().catch(() => {})
        setAudioModeAsync({ allowsRecording: false }).catch(() => {})
      }
    }
  }, [recorder])

  const startRecording = async () => {
    const { granted } = await requestRecordingPermissionsAsync()
    if (!granted) throw new Error('Microphone permission denied')

    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
    })

    await recorder.prepareToRecordAsync()
    recorder.record()
    recordingRef.current = true
    setIsRecording(true)
  }

  const stopAndParse = async () => {
    if (!recordingRef.current) return null

    setIsRecording(false)
    setIsLoading(true)

    try {
      try {
        await recorder.stop()
      } catch (stopErr) {
        // Android may throw if the recording was too short
        // or captured no audio — surface a clear error to the user.
        throw new Error('Recording too short or no audio data')
      }

      const uri = recorder.uri
      if (!uri) throw new Error('Could not get recorded audio file URI')

      // Ensure the file exists and is non-empty before reading
      const fileInfo = await FileSystem.getInfoAsync(uri)
      if (!fileInfo.exists || fileInfo.size === 0) {
        throw new Error('Audio file is empty or missing')
      }

      const audioBase64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      })

      if (!audioBase64) throw new Error('Could not read audio file')

      const res = await callAPI('/api/voice-parse', {
        method: 'POST',
        body: JSON.stringify({
          audioBase64,
          mimeType: 'audio/m4a',
          clientDate: formatLocalDate(new Date()),
          // Pay first, account later: an invisible account's accounts and categories (aiContext)
          ...(await aiContextBody()),
        }),
      })

      // No plan or no credits left: the screen opens the paywall or says when they renew
      throwIfPlanError(res)
      const { data, errorType } = res
      if (errorType) throw new Error(errorType)

      // { type, amount, globalCategoryId, customCategoryId, date, description, transcript }
      return data
    } finally {
      recordingRef.current = false
      setIsLoading(false)
      // Restore audio session for normal playback
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    }
  }

  const cancelRecording = async () => {
    if (!recordingRef.current) return
    setIsRecording(false)
    try {
      await recorder.stop()
    } catch {
      // ignorar errores al cancelar
    } finally {
      recordingRef.current = false
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    }
  }

  return { isRecording, isLoading, meteringDb, startRecording, stopAndParse, cancelRecording }
}
