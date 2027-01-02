import { Linking, Platform, TurboModuleRegistry } from 'react-native'
import { whileSystemUI } from '../services/appLock'

// The iOS OAuth client from Google Cloud ("….apps.googleusercontent.com"). The API must list
// the same id in GOOGLE_CLIENT_IDS, since it is the audience of the tokens this client gets.
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
// Android signs in with the project's Web client ("….apps.googleusercontent.com"): Google gives
// the ID token for it, so the API must list it in GOOGLE_CLIENT_IDS too. Google only answers an
// app whose package and signing certificate (SHA-1) an Android client in the same project lists.
const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID

/**
 * Whether to offer Google. On iOS: with a client id, and only in a binary built with it.
 * The client id is in the JS, which an update can bring to a build made before Google was set
 * up; there Google's SDK would crash for lack of the URL scheme. A build made with it
 * (app.config.js) registers the scheme and may query it, so iOS answers yes only there.
 */
export async function isGoogleSignInAvailable() {
  // Android needs no URL scheme: only the Web client id and the native module in the build
  if (Platform.OS === 'android') return !!WEB_CLIENT_ID && !!TurboModuleRegistry.get('RNGoogleSignin')
  if (Platform.OS !== 'ios' || !IOS_CLIENT_ID) return false
  const scheme = `com.googleusercontent.apps.${IOS_CLIENT_ID.replace(/\.apps\.googleusercontent\.com$/, '')}`
  return Linking.canOpenURL(`${scheme}://`).catch(() => false)
}

let configured = false

/**
 * Shows Google's account picker and returns the ID token for the API, or null if the user
 * cancels. Loaded lazily so a build without the native module never touches it.
 */
export async function getGoogleIdToken() {
  const { GoogleSignin, isSuccessResponse } = require('@react-native-google-signin/google-signin')
  if (!configured) {
    GoogleSignin.configure(Platform.OS === 'android' ? { webClientId: WEB_CLIENT_ID } : { iosClientId: IOS_CLIENT_ID })
    configured = true
  }
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })
  const response = await whileSystemUI(() => GoogleSignin.signIn())
  if (!isSuccessResponse(response)) return null
  // Expensia keeps its own session; forgetting Google's makes the next sign-in ask for the
  // account again instead of silently reusing this one (for example after a logout).
  await GoogleSignin.signOut().catch(() => {})
  return response.data.idToken
}
