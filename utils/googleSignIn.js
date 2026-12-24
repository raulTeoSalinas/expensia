import { Linking, Platform } from 'react-native'
import { whileSystemUI } from '../services/appLock'

// The iOS OAuth client from Google Cloud ("….apps.googleusercontent.com"). The API must list
// the same id in GOOGLE_CLIENT_IDS, since it is the audience of the tokens this client gets.
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID

/**
 * Whether to offer Google: only on iOS, with a client id, and only in a binary built with it.
 * The client id is in the JS, which an update can bring to a build made before Google was set
 * up; there Google's SDK would crash for lack of the URL scheme. A build made with it
 * (app.config.js) registers the scheme and may query it, so iOS answers yes only there.
 */
export async function isGoogleSignInAvailable() {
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
    GoogleSignin.configure({ iosClientId: IOS_CLIENT_ID })
    configured = true
  }
  const response = await whileSystemUI(() => GoogleSignin.signIn())
  if (!isSuccessResponse(response)) return null
  // Expensia keeps its own session; forgetting Google's makes the next sign-in ask for the
  // account again instead of silently reusing this one (for example after a logout).
  await GoogleSignin.signOut().catch(() => {})
  return response.data.idToken
}
