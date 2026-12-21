// app.json holds the config; this only adds what depends on the environment.
// Google Sign-In needs the iOS client's reversed id registered as a URL scheme, and its config
// plugin refuses to run without one, so it is added once EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set.
// Without it the app builds as before and hides the Google button.
module.exports = ({ config }) => {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
  if (!clientId) return config
  const iosUrlScheme = `com.googleusercontent.apps.${clientId.replace(/\.apps\.googleusercontent\.com$/, '')}`
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['@react-native-google-signin/google-signin', { iosUrlScheme }]],
  }
}
