import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@theme/colors'
import { useColors } from '@context/themeContext'
import { gutter, space } from '@theme/tokens'

// The gradient lives on the scroll view's own layer (not its content), so it stays fixed while
// content scrolls. Keeping the ScrollView as the screen's first native child is what lets the
// native large title collapse and the tab bar minimize on scroll.
// A fresh object per call: React Native skips a style object it has already seen, so a shared one
// would keep the theme it was first drawn with. Call it during render.
export const screenBackground = () => ({ backgroundColor: colors.background, experimental_backgroundImage: colors.canvas })

/**
 * Screen scaffold: a ScrollView that lets the native header and tab bar handle safe areas
 * (contentInsetAdjustmentBehavior="automatic"). Pass scroll={false} for screens whose root is a
 * FlatList/SectionList (give that list `style={screenBackground()}`).
 *
 * `footer` pins its content to the bottom edge over a fade, and the scroll content gets enough
 * bottom padding to clear it. Use it for a screen's primary action when the content can grow.
 */
export default function Screen({ children, scroll = true, contentStyle, padded = true, style, footer, ...rest }) {
  const insets = useSafeAreaInsets()
  useColors()
  const [footerHeight, setFooterHeight] = useState(0)

  if (!scroll) {
    return <View style={[{ flex: 1 }, screenBackground(), style]}>{children}</View>
  }

  const scrollView = (
    <ScrollView
      style={[{ flex: 1 }, screenBackground(), style]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        { gap: space.xl, paddingBottom: space.xxxl * 2, paddingTop: space.s },
        padded && { paddingHorizontal: gutter },
        contentStyle,
        footer && { paddingBottom: footerHeight + space.l },
      ]}
      {...rest}
    >
      {children}
    </ScrollView>
  )

  if (!footer) return scrollView

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {scrollView}
      <View
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          gap: space.s,
          paddingHorizontal: gutter,
          paddingTop: space.xxl,
          paddingBottom: Math.max(insets.bottom, space.l),
          experimental_backgroundImage: colors.footerFade,
        }}
      >
        {footer}
      </View>
    </View>
  )
}
