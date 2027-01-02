import { colors } from './colors'
import { font } from './tokens'

// Built fresh on each call so they read the current theme. Layouts call them during render (after
// useColors(), so they re-render and re-apply the options when the theme changes).

/** Transparent large-title headers that let the ambient background and liquid glass show through. */
export const largeHeaderOptions = () => ({
  headerShown: true,
  headerTransparent: true,
  headerShadowVisible: false,
  headerLargeTitleShadowVisible: false,
  headerLargeStyle: { backgroundColor: 'transparent' },
  headerLargeTitleEnabled: true,
  headerBlurEffect: 'none',
  headerTintColor: colors.label,
  headerTitleStyle: { color: colors.label, ...font('600') },
  headerLargeTitleStyle: { color: colors.label, ...font('600') },
  headerBackButtonDisplayMode: 'minimal',
  contentStyle: { backgroundColor: colors.background },
  // iOS blurs what scrolls under its transparent bar; Android has no such edge effect, so its bar
  // gets the page's own color and the content passes under it instead of through its buttons
  ...(process.env.EXPO_OS === 'android' && { headerStyle: { backgroundColor: colors.background } }),
})

/** Inline-title header for pushed / modal screens. */
export const inlineHeaderOptions = () => ({
  ...largeHeaderOptions(),
  headerLargeTitleEnabled: false,
})
