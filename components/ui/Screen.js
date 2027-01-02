import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Dimensions, Keyboard, LayoutAnimation, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native'
import { HeaderHeightContext } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@theme/colors'
import { useColors } from '@context/themeContext'
import { gutter, space } from '@theme/tokens'
import { MAX_WIDTH, useWindowLayout } from '@hooks/useWindowLayout'
import { KeyboardDoneColumn } from './KeyboardDone'
import { useTabBarInset, useTabScrollToTop } from '@components/tabs/tabBarInset'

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
 *
 * `avoidKeyboard` (with a footer, for forms): the footer rides on the keyboard, without the home
 * indicator's inset, and the focused field is scrolled up just above it.
 *
 * The content keeps clear of the side safe areas (the tab bar as a rail on the right, on a Duo or
 * an iPad in landscape). On a window wider than a phone it's a centered column, `MAX_WIDTH.column`
 * wide; `wide` lets it grow to `MAX_WIDTH.columns`, for a screen laid out in two columns
 * (components/ui/Columns). On an iPhone upright none of this changes anything.
 */
export default function Screen({ children, scroll = true, contentStyle, padded = true, wide = false, style, footer, avoidKeyboard = false, ref, ...rest }) {
  const insets = useSafeAreaInsets()
  const layout = useWindowLayout()
  // Android's floating tab bar covers the bottom of a tab screen (0 on iOS and in a modal)
  const tabInset = useTabBarInset()
  const scrollRef = useRef(null)
  useTabScrollToTop(scrollRef)
  const setRef = useCallback(
    (node) => {
      scrollRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  const sides = layout.pad(wide && layout.columns > 1 ? MAX_WIDTH.columns : MAX_WIDTH.column, padded ? gutter : 0)
  useColors()
  const window = useWindowDimensions()
  // This screen's content column in the window, for the keyboard's "Done" capsule (KeyboardDone)
  const left = layout.x + sides.paddingLeft
  const right = window.width - layout.x - layout.width + sides.paddingRight
  const column = useMemo(() => ({ left, right }), [left, right])
  const [footerHeight, setFooterHeight] = useState(0)
  const footerOverKeyboard = avoidKeyboard && scroll && !!footer
  const keyboard = useFooterOverKeyboard(footerOverKeyboard, footerHeight)
  const cover = useKeyboardCover(Platform.OS === 'android' && scroll && !footerOverKeyboard)
  // Android has no automatic inset under the transparent header (contentInsetAdjustmentBehavior is
  // iOS only): its height goes in as padding, as the footer over the keyboard already does. A screen
  // that turns the inset off ('never') already pads for the header itself.
  const headerHeight = useContext(HeaderHeightContext) ?? 0
  const underHeader = (style) =>
    Platform.OS === 'android' && !footerOverKeyboard && headerHeight && rest.contentInsetAdjustmentBehavior !== 'never'
      ? [...style, { paddingTop: (StyleSheet.flatten(style).paddingTop ?? 0) + headerHeight }]
      : style

  // Measures the screen, so a sheet on an iPad is laid out by its own width (hooks/useWindowLayout)
  const onLayout = (e) => {
    layout.measure(e)
    rest.onLayout?.(e)
  }

  if (!scroll) {
    return <View ref={ref} style={[{ flex: 1 }, screenBackground(), style]}>{children}</View>
  }
  const content = <KeyboardDoneColumn value={column}>{children}</KeyboardDoneColumn>

  const scrollView = (
    <ScrollView
      ref={setRef}
      style={[{ flex: 1 }, screenBackground(), style]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={keyboard.contentStyle(underHeader([
        { gap: space.xl, paddingBottom: tabInset ? tabInset + space.xl : space.xxxl * 2, paddingTop: space.s },
        sides,
        contentStyle,
        footer && { paddingBottom: footerHeight + space.l },
      ]))}
      {...rest}
      onLayout={onLayout}
      {...keyboard.scrollProps({ ...rest, ref: setRef, onLayout })}
    >
      {content}
    </ScrollView>
  )

  // Android: the scroll view ends where the keyboard starts, and the system scrolls the focused
  // field into what is left (see useKeyboardCover)
  const scrollArea =
    Platform.OS === 'android' && !footerOverKeyboard ? (
      <View ref={cover.ref} collapsable={false} style={{ flex: 1, paddingBottom: cover.height }}>
        {scrollView}
      </View>
    ) : (
      scrollView
    )

  if (!footer) return scrollArea

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {scrollArea}
      <View
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: keyboard.height,
          gap: space.s,
          ...layout.pad(MAX_WIDTH.column),
          paddingTop: space.xxl,
          paddingBottom: keyboard.height ? space.l : Math.max(insets.bottom, space.l),
          experimental_backgroundImage: colors.footerFade,
        }}
      >
        <KeyboardDoneColumn value={column}>{footer}</KeyboardDoneColumn>
      </View>
    </View>
  )
}

// Android: how much of the screen's view the keyboard covers. An edge-to-edge window keeps its size
// when the keyboard opens, and ScrollView's automaticallyAdjustKeyboardInsets and contentInset are
// iOS only, so without this a field low on the screen stays under the keyboard. The screen pads its
// scroll view by this much: the scroll view shrinks, and Android's own ScrollView scrolls the
// focused field back into sight when its size changes.
function useKeyboardCover(enabled) {
  const ref = useRef(null)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!enabled) return undefined
    // The system brings the caret line just to the scroll view's edge: a margin past the keyboard
    // keeps the rest of the field (its padding and rule) in sight too
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const keyboardTop = e.endCoordinates.screenY
      if (!ref.current) return setHeight(e.endCoordinates.height + space.xl)
      ref.current.measureInWindow((_x, y, _w, h) => {
        const covered = Math.round(y + h - keyboardTop)
        setHeight(covered > 0 ? covered + space.xl : 0)
      })
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [enabled])
  return { ref, height: enabled ? height : 0 }
}

// The footer over the keyboard. `height` is how much of the screen the keyboard covers, and lifts
// the footer: a screen, full or in a modal sheet, ends at the bottom of the screen, so that's the
// screen's height less the keyboard's top (a sheet's own measurements start at its top edge, not
// the screen's, so measuring the view would miss the room above the sheet). The scroll
// view gets that much more bottom inset, so its content, which already clears the footer, can
// scroll up past both; then the focused field is brought just above the footer. iOS posts
// keyboardDidShow again whenever another field takes the focus, so "next" is covered too.
// As in the transaction form, the header's height goes in as padding rather than an automatic
// inset: the resting offset is then 0, so the offset tracked from scroll events is the real one.
function useFooterOverKeyboard(enabled, footerHeight) {
  const headerHeight = useContext(HeaderHeightContext) ?? 0
  const scrollRef = useRef(null)
  const box = useRef({ y: 0, view: 0, content: 0, keyboard: 0, footer: 0 })
  const [height, setHeight] = useState(0)
  box.current.footer = footerHeight

  useEffect(() => {
    if (!enabled) return undefined
    const animate = (e) => {
      if (!e?.duration) return
      LayoutAnimation.configureNext({
        duration: e.duration,
        update: { duration: e.duration, type: LayoutAnimation.Types[e.easing] || LayoutAnimation.Types.keyboard },
      })
    }
    const change = (e) => {
      // React Native gives the keyboard's frame in the window's coordinates (RCTKeyboardObserver
      // converts it), so what it covers is measured against the window, not the screen: an iPad
      // window smaller than the screen, or a Duo, would otherwise lift the footer too far
      const covered = Math.max(0, Math.round(Dimensions.get('window').height - e.endCoordinates.screenY))
      if (covered === box.current.keyboard) return
      box.current.keyboard = covered
      animate(e)
      setHeight(covered)
    }
    const reveal = () => {
      const input = TextInput.State.currentlyFocusedInput()
      const content = scrollRef.current?.getInnerViewRef?.()
      if (!input || !content || !box.current.keyboard) return
      input.measureLayout(content, (_x, top, _w, h) => {
        const { y, view, keyboard, footer } = box.current
        // The field's own padding and rule sit under the text, so a margin keeps them in sight
        const overlap = top + h + space.xl - (y + view - keyboard - footer)
        if (overlap > 0) scrollRef.current?.scrollTo({ y: y + overlap, animated: true })
      })
    }
    const hide = (e) => {
      box.current.keyboard = 0
      animate(e)
      setHeight(0)
    }
    // Android posts no keyboardWill* events: the footer moves once the keyboard is up or gone
    const android = Platform.OS === 'android'
    const subs = [
      Keyboard.addListener(android ? 'keyboardDidShow' : 'keyboardWillShow', change),
      ...(android ? [] : [Keyboard.addListener('keyboardWillChangeFrame', change)]),
      Keyboard.addListener('keyboardDidShow', android ? () => setTimeout(reveal, 0) : reveal),
      Keyboard.addListener(android ? 'keyboardDidHide' : 'keyboardWillHide', hide),
      // Without the keyboard's inset the content can't stay scrolled that far: back to its end
      Keyboard.addListener('keyboardDidHide', () => {
        const { y, view, content } = box.current
        const end = Math.max(0, content - view)
        if (y > end) scrollRef.current?.scrollTo({ y: end, animated: true })
      }),
    ]
    return () => subs.forEach((sub) => sub.remove())
  }, [enabled])

  // Chains the screen's own ref and handlers, so a caller can still pass them
  const scrollProps = (rest) => {
    if (!enabled) return {}
    return {
      ref: (node) => {
        scrollRef.current = node
        const { ref } = rest
        if (typeof ref === 'function') ref(node)
        else if (ref) ref.current = node
      },
      onScroll: (e) => {
        box.current.y = e.nativeEvent.contentOffset.y
        rest.onScroll?.(e)
      },
      scrollEventThrottle: rest.scrollEventThrottle ?? 16,
      onLayout: (e) => {
        box.current.view = e.nativeEvent.layout.height
        rest.onLayout?.(e)
      },
      onContentSizeChange: (w, h) => {
        box.current.content = h
        rest.onContentSizeChange?.(w, h)
      },
      contentInsetAdjustmentBehavior: 'never',
      scrollIndicatorInsets: { top: headerHeight },
      contentInset: { bottom: height },
    }
  }
  const contentStyle = (style) => {
    if (!enabled) return style
    const flat = StyleSheet.flatten(style)
    return [
      ...style,
      {
        paddingTop: (flat.paddingTop ?? 0) + headerHeight,
        // contentInset is iOS only: on Android the keyboard's room goes in as padding
        ...(Platform.OS === 'android' && height ? { paddingBottom: (flat.paddingBottom ?? 0) + height } : null),
      },
    ]
  }

  return { height: enabled ? height : 0, scrollProps, contentStyle }
}
