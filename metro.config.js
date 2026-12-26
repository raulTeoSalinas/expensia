// Expo's default Metro config, with Sentry's serializer: it gives each bundle a debug id so the
// source maps uploaded for a build match the bundle that crashed (services/monitoring.js).
// The web-only replay and feedback packages stay out of the bundle: the app uses neither.
const { getSentryExpoConfig } = require('@sentry/react-native/metro')

module.exports = getSentryExpoConfig(__dirname, { includeWebReplay: false, includeWebFeedback: false })
