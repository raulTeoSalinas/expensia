import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Keyboard, StyleSheet, View } from 'react-native'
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
import { useColors } from '@context/themeContext'
import { gutter, radius, space } from '@theme/tokens'

function SheetBackground({ style }) {
  const colors = useColors()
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
 * Glass bottom sheet. The title row (optional leading action + close button) and an optional
 * `header` (e.g. a search field) stay fixed at the top, the `footer` stays fixed at the bottom,
 * and only the children scroll. Controlled with `visible` / `onClose`.
 *
 * @param {{
 *   visible: boolean, onClose: () => void, title?: string,
 *   leading?: React.ReactNode, header?: React.ReactNode, footer?: React.ReactNode,
 *   snapPoints?: (string|number)[], scrollable?: boolean
 * }} props
 */
const Sheet = forwardRef(function Sheet(
  { visible, onClose, title, leading, header, footer, snapPoints, scrollable = true, children, contentStyle },
  ref
) {
  const colors = useColors()
  const sheetRef = useRef(null)
  const insets = useSafeAreaInsets()
  // Inside a tab, the bottom safe-area inset includes the tab bar (~83pt), but the sheet covers the
  // tab bar, so only the window's own inset (the home indicator) applies down here.
  const bottomInset = initialWindowMetrics?.insets.bottom ?? insets.bottom
  useImperativeHandle(ref, () => sheetRef.current)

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
    if (!Keyboard.isVisible()) {
      sheetRef.current?.present()
      return
    }
    let done = false
    const present = () => {
      if (done) return
      done = true
      sub.remove()
      clearTimeout(fallback)
      sheetRef.current?.present()
    }
    const sub = Keyboard.addListener('keyboardDidHide', present)
    const fallback = setTimeout(present, 400)
    Keyboard.dismiss()
    return () => {
      done = true
      sub.remove()
      clearTimeout(fallback)
    }
  }, [visible])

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
              paddingBottom: Math.max(bottomInset, space.l),
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.separator,
              borderBottomLeftRadius: radius.xxl + 6,
              borderBottomRightRadius: radius.xxl + 6,
              borderCurve: 'continuous',
              overflow: 'hidden',
            }}
          >
            <BlurView intensity={40} tint={colors.scheme} style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetTint }]} />
            {footer}
          </View>
        </BottomSheetFooter>
      ) : null,
    [footer, bottomInset, colors.scheme]
  )

  const Body = scrollable ? BottomSheetScrollView : BottomSheetView
  const footerSpace = footer ? 96 + bottomInset : bottomInset + space.xl

  return (
    <BottomSheetModal
      ref={sheetRef}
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
      // A field inside the sheet lifts it over the keyboard (and its "Done" bar); stop below the
      // status bar instead of sliding the title under the Dynamic Island.
      topInset={insets.top}
    >
      <Body
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={scrollable ? [{ paddingHorizontal: gutter, paddingTop: space.s, paddingBottom: footerSpace, gap: space.l }, contentStyle] : undefined}
        style={!scrollable ? [{ paddingHorizontal: gutter, paddingTop: space.s, paddingBottom: footerSpace, gap: space.l }, contentStyle] : undefined}
      >
        {children}
      </Body>
    </BottomSheetModal>
  )
})

export default Sheet
