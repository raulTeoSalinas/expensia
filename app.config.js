// app.json holds the config; this adds what depends on the environment, and Android's manifest permissions.
const withAndroidPermissions = require('./plugins/withAndroidPermissions')

module.exports = ({ config }) => withSentry(withGoogleSignIn(withAndroidPermissions(config)))

// Google Sign-In needs the iOS client's reversed id registered as a URL scheme, and its config
// plugin refuses to run without one, so it is added once EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set.
// Without it the app builds as before and hides the Google button.
//
// The scheme is also listed in LSApplicationQueriesSchemes so the app can ask iOS whether it
// handles it (utils/googleSignIn): only a binary built with the scheme says yes, so a JS update
// sent to an older build doesn't show a button whose SDK would crash without it.
function withGoogleSignIn(config) {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
  if (!clientId) return config
  const iosUrlScheme = googleUrlScheme(clientId)
  const infoPlist = config.ios?.infoPlist ?? {}
  return {
    ...config,
    ios: {
      ...config.ios,
      infoPlist: { ...infoPlist, LSApplicationQueriesSchemes: [...(infoPlist.LSApplicationQueriesSchemes ?? []), iosUrlScheme] },
    },
    plugins: [...(config.plugins ?? []), ['@react-native-google-signin/google-signin', { iosUrlScheme }]],
  }
}

/** The iOS client id reversed, as Google's SDK expects it registered (same in utils/googleSignIn). */
function googleUrlScheme(clientId) {
  return `com.googleusercontent.apps.${clientId.replace(/\.apps\.googleusercontent\.com$/, '')}`
}

// Sentry (services/monitoring.js). The plugin is always there, so the native SDK and its build
// phases are in every binary; the app only starts it when it has a DSN.
// Source maps and debug symbols are uploaded from a release build only when SENTRY_AUTH_TOKEN,
// SENTRY_ORG and SENTRY_PROJECT are all set (EAS environment variables, the token as a secret).
// Without them the upload is turned off (disableAutoUpload), so `expo start`, a prebuild and an
// EAS build work as before. All three come from the environment only: nothing about Sentry goes
// in expo.extra, which ships in the app's public manifest.
function withSentry(config) {
  const organization = process.env.SENTRY_ORG || undefined
  const project = process.env.SENTRY_PROJECT || undefined
  const upload = !!(process.env.SENTRY_AUTH_TOKEN && organization && project)
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['@sentry/react-native/expo', { organization, project, disableAutoUpload: !upload }],
    ],
  }
}
