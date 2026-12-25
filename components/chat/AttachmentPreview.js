import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Platform, ScrollView, TurboModuleRegistry, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import Text from '@components/Text'
import { GlassIconButton, IconBadge } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { whileSystemUI } from '../../services/appLock'
import { showAlert } from '@utils/keyboard'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'

// The PDF view, only on an iOS build that has react-native-webview's native side: importing it
// without that throws (it asks for RNCWebViewModule at once), which would take the chat down on
// a dev client or build from before the module. Without it, the PDF shows its card.
const WebView = Platform.OS === 'ios' && TurboModuleRegistry.get('RNCWebViewModule') ? require('react-native-webview').WebView : null

// What the share sheet is told the file is: it offers "Guardar imagen" for a photo and
// "Guardar en Archivos" for both
const TYPES = {
  image: { mimeType: 'image/jpeg', UTI: 'public.jpeg' },
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
}

// Whether the file is still on the phone. The chat keeps only its path: the photo the app drew
// again or the PDF the picker copied, both in the cache, which iOS may empty.
async function stillThere(uri) {
  if (!uri) return false
  try {
    return (await FileSystem.getInfoAsync(uri)).exists
  } catch {
    return false
  }
}

// What the share sheet saves it as: the photo and the picker's PDF copy have random names in the
// cache, so a copy goes as expensia-foto-<time>.jpg, or with the name the PDF was picked with
async function namedCopy(attachment) {
  const dir = `${FileSystem.cacheDirectory}chat-share/`
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {})
  const name = attachment.type === 'pdf' ? (attachment.name || 'documento.pdf').replace(/[\\/:]/g, '-') : `expensia-foto-${Date.now()}.jpg`
  const uri = dir + name
  await FileSystem.deleteAsync(uri, { idempotent: true })
  await FileSystem.copyAsync({ from: attachment.uri, to: uri })
  return uri
}

/**
 * A photo or PDF the user sent in the chat, full screen: Descargar (the share sheet, which saves
 * it to Photos or Files) and Cerrar. Both zoom with a pinch; the PDF shows every page.
 * If the file is gone, a clear message instead. `attachment` null: closed.
 */
export default function AttachmentPreview({ attachment, onClose }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const t = useTranslation().chatScreen.attach.preview
  // null while checking, then true / false
  const [present, setPresent] = useState(null)
  const visible = !!attachment

  useEffect(() => {
    if (!attachment) return
    let live = true
    setPresent(null)
    void stillThere(attachment.uri).then((ok) => live && setPresent(ok))
    return () => {
      live = false
    }
  }, [attachment])

  const download = async () => {
    try {
      if (!(await stillThere(attachment.uri))) return setPresent(false)
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable')
      const uri = await namedCopy(attachment)
      // The share sheet (and Save to Files) must not lock the app mid-action
      await whileSystemUI(() => Sharing.shareAsync(uri, { ...TYPES[attachment.type], dialogTitle: t.download }))
    } catch {
      haptics.warning()
      showAlert(t.downloadFailedTitle, t.downloadFailedBody)
    }
  }

  const title = attachment?.type === 'pdf' ? attachment.name : t.photo
  return (
    <Modal visible={visible} animationType="fade" presentationStyle="overFullScreen" transparent statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {/* A modal keeps the status bar it opened over; it follows the theme like the app's */}
        <StatusBar style={colors.scheme === 'light' ? 'dark' : 'light'} />
        {visible ? (
          <>
            {/* The PDF's pages scroll on to the screen's bottom edge; the photo and the messages stay above the home bar */}
            <View style={{ flex: 1, paddingTop: insets.top + 56, paddingBottom: present && attachment.type === 'pdf' ? 0 : insets.bottom }}>
              {present === null ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator color={colors.secondaryLabel} />
                </View>
              ) : !present ? (
                <Missing t={t} colors={colors} />
              ) : attachment.type === 'image' ? (
                <ZoomableImage attachment={attachment} label={t.photo} />
              ) : (
                <PdfDocument attachment={attachment} t={t} colors={colors} />
              )}
            </View>
            {/* Descargar on the left, the file's name, Cerrar on the right as on the app's sheets */}
            <View
              style={{
                position: 'absolute',
                top: insets.top + space.s,
                left: space.l,
                right: space.l,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.m,
              }}
            >
              <GlassIconButton
                icon="square.and.arrow.down"
                md="download"
                size={40}
                accessibilityLabel={t.download}
                onPress={download}
                disabled={!present}
                color={present ? colors.label : colors.tertiaryLabel}
              />
              <Text variant="subhead" weight="semibold" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
                {title}
              </Text>
              <GlassIconButton icon="xmark" md="close" size={40} accessibilityLabel={t.close} onPress={onClose} />
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  )
}

// The photo, whole, zooming up to 4x with a pinch (iOS's own scroll view zoom)
function ZoomableImage({ attachment, label }) {
  const { width } = useWindowDimensions()
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1 }}
      maximumZoomScale={4}
      minimumZoomScale={1}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      <Image source={{ uri: attachment.uri }} contentFit="contain" accessibilityLabel={label} style={{ flex: 1, width }} />
    </ScrollView>
  )
}

// The whole PDF, every page, scrolling from one to the next and zooming with a pinch: iOS draws it
// in a web view (WKWebView, the same PDF view Safari and Files use, which draws pages as they
// come into view, so a long statement opens at once). Android's web view doesn't draw PDFs: there,
// on a build without the module, and if iOS can't open it, the file's card and the way to Descargar.
function PdfDocument({ attachment, t, colors }) {
  const [failed, setFailed] = useState(!WebView)
  const [loading, setLoading] = useState(true)
  if (failed) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, paddingHorizontal: space.xxl }}>
        <IconBadge icon="doc.text.fill" md="description" color={colors.highlight} size={56} />
        <Text variant="headline" weight="semibold" numberOfLines={2} style={{ textAlign: 'center' }}>
          {attachment.name}
        </Text>
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>
          {t.pdfNoPreview}
        </Text>
      </View>
    )
  }
  // The web view may read only the PDF's own folder
  const folder = attachment.uri.slice(0, attachment.uri.lastIndexOf('/') + 1)
  return (
    <View style={{ flex: 1 }}>
      <WebView
        source={{ uri: attachment.uri }}
        originWhitelist={['file://*']}
        allowFileAccess
        allowingReadAccessToURL={folder}
        onLoadEnd={() => setLoading(false)}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
        // Nothing in a PDF opens another page in here
        onShouldStartLoadWithRequest={(req) => req.url.startsWith('file://')}
        accessibilityLabel={attachment.name}
        style={{ flex: 1, backgroundColor: colors.background }}
      />
      {/* Over the web view until the first pages are drawn */}
      {loading ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}
        >
          <ActivityIndicator color={colors.secondaryLabel} />
        </View>
      ) : null}
    </View>
  )
}

function Missing({ t, colors }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, paddingHorizontal: space.xxl }}>
      <IconBadge icon="questionmark.folder.fill" md="folder_off" color={colors.highlight} size={56} />
      <Text variant="headline" weight="semibold" style={{ textAlign: 'center' }}>
        {t.missingTitle}
      </Text>
      <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>
        {t.missingBody}
      </Text>
    </View>
  )
}
