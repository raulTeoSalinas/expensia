import { Linking } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { whileSystemUI } from '../services/appLock'

// expo-web-browser's native part comes with the next development build: a build without it opens
// Safari instead of crashing (its JS asks for the native module as it loads)
const WebBrowser = requireOptionalNativeModule('ExpoWebBrowser') ? require('expo-web-browser') : null

/**
 * Opens a page over the app (Safari View Controller on iOS), or in the browser on a build without
 * the module. Resolves when it is closed; the app lock ignores the trip.
 */
export async function openInApp(url, { tint } = {}) {
  if (!WebBrowser) return Linking.openURL(url).catch(() => {})
  return whileSystemUI(() =>
    WebBrowser.openBrowserAsync(url, { controlsColor: tint, presentationStyle: WebBrowser.WebBrowserPresentationStyle?.PAGE_SHEET, dismissButtonStyle: 'close' })
  ).catch(() => Linking.openURL(url).catch(() => {}))
}
