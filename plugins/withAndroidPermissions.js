// Android's manifest permissions, fixed at prebuild. iOS is left untouched.
//
// - The microphone: expo-image-picker's `microphonePermission: false` (app.json, so the picker adds
//   no microphone text on iOS) also strips RECORD_AUDIO on Android, which voice transactions
//   (expo-audio) and chat dictation (expo-speech-recognition) need. It goes back in here.
// - What the app never uses: drawing over other apps, the old shared storage (files go through
//   the system pickers), and expo-audio's media-playback service with its foreground-service
//   permissions (the app records; it never plays in the background). Google Play asks apps that
//   declare a media-playback foreground service to justify it.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins')

const MICROPHONE = 'android.permission.RECORD_AUDIO'
const UNUSED = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
]
const PLAYBACK_SERVICE = 'expo.modules.audio.service.AudioControlsService'

function withAndroidPermissions(config) {
  return withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest
    manifest.$['xmlns:tools'] ??= 'http://schemas.android.com/tools'
    const name = (p) => p.$?.['android:name']
    const kept = (manifest['uses-permission'] ?? []).filter((p) => name(p) !== MICROPHONE && !UNUSED.includes(name(p)))
    manifest['uses-permission'] = [
      ...kept,
      { $: { 'android:name': MICROPHONE } },
      // Removed even when a library's own manifest asks for them, as blockedPermissions does
      ...UNUSED.map((permission) => ({ $: { 'android:name': permission, 'tools:node': 'remove' } })),
    ]
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    application.service = (application.service ?? []).filter((s) => s.$?.['android:name'] !== PLAYBACK_SERVICE)
    return c
  })
}

module.exports = withAndroidPermissions
