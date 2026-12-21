import { colors } from './colors'
import { font } from './tokens'

// Transparent large-title headers that let the ambient background and liquid glass show through
export const largeHeaderOptions = {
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
}

// Inline-title header for pushed / modal screens
export const inlineHeaderOptions = {
  ...largeHeaderOptions,
  headerLargeTitleEnabled: false,
}
