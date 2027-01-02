import { createContext, forwardRef, use, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { BackHandler, Platform, StyleSheet, View } from 'react-native'
import { afterKeyboardCloses, useKeyboardComing } from '@utils/keyboard'
import {
  BottomSheetBackdrop,
  BottomSheetFooter,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
} from '@gorhom/bottom-sheet'
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context'
import { BlurView } from 'expo-blur'
import Text from '@components/Text'
import Glass from './Glass'
import GlassIconButton from './GlassIconButton'
import { KEYBOARD_DONE_SPACE, KeyboardDoneColumn, useKeyboardDoneShown } from './KeyboardDone'
import { useColors } from '@context/themeContext'
import { gutter, radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

function SheetBackground({ style }) {
  const colors = useColors()
  // Android has no glass: the app's own background, as in the form sheets, so the white tiles and
  // rows inside still stand out from the sheet
  if (process.env.EXPO_OS === 'android') {
    return <View pointerEvents="none" style={[style, { borderRadius: radius.xxl + 6, backgroundColor: colors.background }]} />
  }
  return (
    <View pointerEvents="none" style={[style, { borderRadius: radius.xxl + 6 }]}>
      <Glass radius={radius.xxl + 6} style={StyleSheet.absoluteFill} tint={colors.sheetTint} />
    </View>
  )
}

function Grabber() {
  const colors = useColors()
  return (
    <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: 4 }}>
      <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: colors.quaternaryLabel }} />
    </View>
  )
}

// The sheet's handle slot renders outside the scroll view, so whatever goes there stays put while the
// content scrolls. The handle must keep one component identity (a new one would remount it and drop
// the search field's focus on every keystroke), so it reads the current title/header from this store.
function createHeaderStore(initial) {
  let state = initial
  const listeners = new Set()
  return {
    get: () => state,
    set: (next) => {
      state = next
      listeners.forEach((l) => l())
    },
    subscribe: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/**
 * How far below its host's top edge a sheet stops when the keyboard lifts it. Set by app/_layout's
 * sheet host in a native page-sheet modal: that modal already starts below the status bar, but its
 * own native header is drawn above the host. Elsewhere (undefined) the sheet always keeps below the
 * status bar.
 */
export const SheetTopInset = createContext(undefined)

// The widest a sheet gets on an iPad or an open Duo
const SHEET_MAX = 600

/**
 * Glass bottom sheet. The title row (optional leading action + close button) and an optional
 * `header` (e.g. a search field) stay fixed at the top, the `footer` stays fixed at the bottom,
 * and only the children scroll. Controlled with `visible` / `onClose`.
 *
 * @param {{
 *   visible: boolean, onClose: () => void, title?: string,
 *   leading?: React.ReactNode, header?: React.ReactNode, footer?: React.ReactNode,
 *   snapPoints?: (string|number)[], scrollable?: boolean, list?: boolean
 * }} props
 * `list`: the child is a BottomSheetFlatList / BottomSheetSectionList that scrolls itself (and pads
 * its own content); it goes straight into the sheet, where it gets the sheet's height.
 */
const Sheet = forwardRef(function Sheet(
  { visible, onClose, title, leading, header, footer, snapPoints, scrollable = true, list = false, children, contentStyle },
  ref
) {
  const colors = useColors()
  const sheetRef = useRef(null)
  const insets = useSafeAreaInsets()
  const hostTopInset = use(SheetTopInset)
  const keyboardComing = useKeyboardComing()
  // Inside a tab, the bottom safe-area inset includes the tab bar (~83pt), but the sheet covers the
  // tab bar, so only the window's own inset (the home indicator) applies down here.
  const bottomInset = initialWindowMetrics?.insets.bottom ?? insets.bottom
  useImperativeHandle(ref, () => sheetRef.current)
  // Clear of a side tab bar, and on a window wider than a phone a centered sheet SHEET_MAX wide
  // instead of one from edge to edge. On an iPhone upright there's no margin at all.
  const edges = useWindowLayout().pad(SHEET_MAX, 0)
  const sheetStyle = edges.paddingLeft || edges.paddingRight ? { marginLeft: edges.paddingLeft, marginRight: edges.paddingRight } : undefined
  // The sheet's content column, for the keyboard's "Done" capsule over a numeric field in it
  const doneColumn = useMemo(
    () => ({ left: edges.paddingLeft + gutter, right: edges.paddingRight + gutter }),
    [edges.paddingLeft, edges.paddingRight]
  )

  // Android's back button closes the open sheet, not the screen under it
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      sheetRef.current?.dismiss()
      return true
    })
    return () => sub.remove()
  }, [visible])

  const store = useRef(null)
  if (!store.current) store.current = createHeaderStore({ title, leading, header, onClose })
  useLayoutEffect(() => {
    store.current.set({ title, leading, header, onClose })
  })

  const SheetTop = useMemo(
    () =>
      function SheetTop() {
        const { title: t, leading: lead, header: head, onClose: close } = useSyncExternalStore(store.current.subscribe, store.current.get)
        return (
          <View style={{ paddingHorizontal: gutter, paddingBottom: t || lead || head ? space.m : 0, gap: space.m }}>
            <Grabber />
            {t || lead ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
                <View style={{ width: 44 }}>{lead}</View>
                <Text variant="headline" style={{ flex: 1, textAlign: 'center' }} numberOfLines={1} accessibilityRole="header">{t}</Text>
                <View style={{ width: 44, alignItems: 'flex-end' }}>
                  <GlassIconButton icon="xmark" md="close" size={36} onPress={close} accessibilityLabel="Close" />
                </View>
              </View>
            ) : null}
            {head}
          </View>
        )
      },
    []
  )

  // Opening a sheet closes the keyboard first (the decimal pad has no key of its own to close, and
  // it would otherwise stay over or under the sheet). The sheet waits for it to go down, so it
  // rises once to its place instead of jumping when the keyboard leaves mid-animation.
  useEffect(() => {
    if (!visible) {
      sheetRef.current?.dismiss()
      return
    }
    // Another sheet already waiting for the keyboard (two rows tapped in a row) wins; this one
    // hands its `visible` back so it does not show up later behind it.
    return afterKeyboardCloses(
      () => sheetRef.current?.present(),
      () => store.current.get().onClose?.()
    )
  }, [visible])

  // A numeric field inside the sheet lifts it over the keyboard, with the "Done" capsule floating
  // just above it: the footer then keeps its buttons above the capsule instead of the home indicator.
  const doneShown = useKeyboardDoneShown()

  const renderBackdrop = useCallback(
    (props) => <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={0.55} pressBehavior="close" />,
    []
  )

  const renderFooter = useCallback(
    (props) =>
      footer ? (
        <BottomSheetFooter {...props}>
          {/* Frosted bar so content scrolling underneath doesn't show through around the buttons. */}
          <View
            style={{
              paddingHorizontal: gutter,
              paddingTop: space.m,
              paddingBottom: doneShown ? KEYBOARD_DONE_SPACE : Math.max(bottomInset, space.l),
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.separator,
              borderBottomLeftRadius: radius.xxl + 6,
              borderBottomRightRadius: radius.xxl + 6,
              borderCurve: 'continuous',
              overflow: 'hidden',
            }}
          >
            {process.env.EXPO_OS === 'android' ? (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
            ) : (
              <>
                <BlurView intensity={40} tint={colors.scheme} style={StyleSheet.absoluteFill} />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetTint }]} />
              </>
            )}
            <KeyboardDoneColumn value={doneColumn}>{footer}</KeyboardDoneColumn>
          </View>
        </BottomSheetFooter>
      ) : null,
    [footer, bottomInset, colors.scheme, doneShown, doneColumn]
  )

  const Body = list ? Bare : scrollable ? BottomSheetScrollView : BottomSheetView
  const footerSpace = footer ? 96 + bottomInset : bottomInset + space.xl

  return (
    <BottomSheetModal
      ref={sheetRef}
      style={sheetStyle}
      snapPoints={snapPoints}
      enableDynamicSizing={!snapPoints}
      enablePanDownToClose
      onDismiss={onClose}
      backdropComponent={renderBackdrop}
      backgroundComponent={SheetBackground}
      handleComponent={SheetTop}
      footerComponent={footer ? renderFooter : undefined}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      // A field inside the sheet lifts it over the keyboard; stop below the status bar instead of
      // sliding the title under the Dynamic Island. In a page-sheet modal, stop below its header,
      // but only while the keyboard is up: the inset shrinks the whole host, and the sheet's
      // percentage heights are meant of the full modal, which already starts below the status bar.
      topInset={hostTopInset == null ? insets.top : keyboardComing ? hostTopInset : 0}
    >
      <Body
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={scrollable ? [{ paddingHorizontal: gutter, paddingTop: space.s, paddingBottom: footerSpace, gap: space.l }, contentStyle] : undefined}
        style={!scrollable ? [{ paddingHorizontal: gutter, paddingTop: space.s, paddingBottom: footerSpace, gap: space.l }, contentStyle] : undefined}
      >
        <KeyboardDoneColumn value={doneColumn}>{children}</KeyboardDoneColumn>
      </Body>
    </BottomSheetModal>
  )
})

// A list child as it is: BottomSheetView is absolutely positioned and would leave it no height to scroll in
function Bare({ children }) {
  return children
}

export default Sheet
