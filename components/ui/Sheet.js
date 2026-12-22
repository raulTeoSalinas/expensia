import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'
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

  useEffect(() => {
    if (visible) sheetRef.current?.present()
    else sheetRef.current?.dismiss()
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

  const Body = list ? Bare : scrollable ? BottomSheetScrollView : BottomSheetView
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

// A list child as it is: BottomSheetView is absolutely positioned and would leave it no height to scroll in
function Bare({ children }) {
  return children
}

export default Sheet
