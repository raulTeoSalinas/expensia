// app.json holds the config; this only adds what depends on the environment.
// Google Sign-In needs the iOS client's reversed id registered as a URL scheme, and its config
// plugin refuses to run without one, so it is added once EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set.
// Without it the app builds as before and hides the Google button.
//
// The scheme is also listed in LSApplicationQueriesSchemes so the app can ask iOS whether it
// handles it (utils/googleSignIn): only a binary built with the scheme says yes, so a JS update
// sent to an older build doesn't show a button whose SDK would crash without it.
module.exports = ({ config }) => {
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
