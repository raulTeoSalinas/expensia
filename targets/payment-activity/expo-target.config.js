// The Live Activity that a captured Apple Pay payment shows on the lock screen and in the Dynamic
// Island. Files in _shared/ are also compiled into the app: the activity's data type and the
// category buttons' intent must exist in both (the buttons' intent runs in the app's process).
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'PaymentActivity',
  displayName: 'Expensia',
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit', 'AppIntents'],
  entitlements: {
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
  colors: { $accent: '#c6f432' },
})
