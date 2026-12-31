import { Fragment, useState } from 'react'
import { Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { Stack } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import Text from '@components/Text'
import { ColorTile, GlassIconButton, HapticPressable, Icon, ListRow, Panel, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useLanguage } from '@hooks/useTranslation'
import { simulatePayment } from '../modules/expensia-capture'
import haptics from '@utils/haptics'
import { es, en } from '@utils/languages'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'

// Fake payments for the development button: a merchant and a card name like Wallet's
const SAMPLES = [
  { amount: '85.00', merchant: 'Oxxo', card: 'BBVA' },
  { amount: '249.90', merchant: 'Cinépolis', card: 'Nu' },
  { amount: '1,250.00', merchant: 'Liverpool', card: 'Tarjeta Digital' },
  // Not in pesos: imported as it is, flagged so the user checks the amount
  { amount: 'US$12.50', merchant: 'Amazon', card: 'Nu' },
  // An amount that doesn't read: saved without one, the form asks for it
  { amount: '—', merchant: 'Starbucks', card: 'BBVA' },
]
let nextSample = 0

// Crops of Shortcuts (iOS 27) for each step, in the app's language and theme. Each one is a few
// KB of WebP; the width/height ratio keeps the space reserved before it loads. A step with a list
// shows its crops in a row with an arrow between them (the app's icon, then the + button); step 1
// adds below it the bar with Edit, since with Apple Intelligence + opens "describe a shortcut" first.
const shot = (light, dark, ratio, width) => ({ light, dark, ratio, width })
const SHOTS = {
  es: [
    [
      [
        shot(require('../assets/images/apple-pay-guide/es-0-app.webp'), require('../assets/images/apple-pay-guide/es-0-app-dark.webp'), 160 / 172, 78 * 160 / 172),
        shot(require('../assets/images/apple-pay-guide/es-1-plus.webp'), require('../assets/images/apple-pay-guide/es-1-plus-dark.webp'), 220 / 156, 78 * 220 / 156),
      ],
      shot(require('../assets/images/apple-pay-guide/es-1-edit.webp'), require('../assets/images/apple-pay-guide/es-1-edit-dark.webp'), 693 / 98),
    ],
    shot(require('../assets/images/apple-pay-guide/es-2-wallet.webp'), require('../assets/images/apple-pay-guide/es-2-wallet-dark.webp'), 677 / 128),
    shot(require('../assets/images/apple-pay-guide/es-3-search.webp'), require('../assets/images/apple-pay-guide/es-3-search-dark.webp'), 677 / 462),
    shot(require('../assets/images/apple-pay-guide/es-4-action.webp'), require('../assets/images/apple-pay-guide/es-4-action-dark.webp'), 677 / 166),
    shot(require('../assets/images/apple-pay-guide/es-5-options.webp'), require('../assets/images/apple-pay-guide/es-5-options-dark.webp'), 677 / 166),
  ],
  en: [
    [
      [
        shot(require('../assets/images/apple-pay-guide/en-0-app.webp'), require('../assets/images/apple-pay-guide/en-0-app-dark.webp'), 160 / 172, 78 * 160 / 172),
        shot(require('../assets/images/apple-pay-guide/en-1-plus.webp'), require('../assets/images/apple-pay-guide/en-1-plus-dark.webp'), 220 / 156, 78 * 220 / 156),
      ],
      shot(require('../assets/images/apple-pay-guide/en-1-edit.webp'), require('../assets/images/apple-pay-guide/en-1-edit-dark.webp'), 693 / 98),
    ],
    shot(require('../assets/images/apple-pay-guide/en-2-wallet.webp'), require('../assets/images/apple-pay-guide/en-2-wallet-dark.webp'), 677 / 128),
    shot(require('../assets/images/apple-pay-guide/en-3-search.webp'), require('../assets/images/apple-pay-guide/en-3-search-dark.webp'), 677 / 462),
    shot(require('../assets/images/apple-pay-guide/en-4-action.webp'), require('../assets/images/apple-pay-guide/en-4-action-dark.webp'), 677 / 166),
    shot(require('../assets/images/apple-pay-guide/en-5-options.webp'), require('../assets/images/apple-pay-guide/en-5-options-dark.webp'), 677 / 166),
  ],
}

// The finished automation (Wallet's options open, Expensia's action with its three fields), shown
// after step 5. A bigger crop than the steps': on a small phone it's still legible, and a tap opens
// it full screen to zoom.
const RESULT = {
  es: shot(require('../assets/images/apple-pay-guide/es-6-result.webp'), require('../assets/images/apple-pay-guide/es-6-result-dark.webp'), 1200 / 1175),
  en: shot(require('../assets/images/apple-pay-guide/en-6-result.webp'), require('../assets/images/apple-pay-guide/en-6-result-dark.webp'), 1200 / 1075),
}
// After which step (0-based) it goes: Wallet's options, before "Listo"
const RESULT_AFTER = 4
const RESULT_MAX = 560

const TILE = 26

/** A screen crop, rounded with a hairline border. With a width it keeps it; otherwise it fills. */
function Crop({ image, style }) {
  const colors = useColors()
  return (
    <Image
      source={colors.scheme === 'dark' ? image.dark : image.light}
      contentFit="cover"
      accessibilityIgnoresInvertColors
      accessible={false}
      style={[
        {
          width: image.width ?? undefined,
          alignSelf: image.width ? 'flex-start' : 'stretch',
          aspectRatio: image.ratio,
          borderRadius: radius.m,
          borderCurve: 'continuous',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.separator,
        },
        style,
      ]}
    />
  )
}

/** One numbered step: a short line and, below it, the crop of what to tap. */
function Step({ index, text, image }) {
  const colors = useColors()
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'flex-start' }}>
        <ColorTile color={colors.tintFill} size={TILE}>
          <Text variant="footnote" weight="semibold" style={{ color: inkOn(colors.tintFill) }}>
            {index}
          </Text>
        </ColorTile>
        <Text variant="callout" style={{ flex: 1, paddingTop: 3 }}>
          {text}
        </Text>
      </View>
      {parts(image).map((part, p) =>
        Array.isArray(part) ? (
          <View key={p} style={{ marginLeft: TILE + space.m, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            {part.map((img, i) => (
              <Fragment key={i}>
                {i > 0 ? <Icon name="arrow.right" md="arrow_forward" size={16} color={colors.tertiaryLabel} /> : null}
                <Crop image={img} />
              </Fragment>
            ))}
          </View>
        ) : (
          <Crop key={p} image={part} style={{ marginLeft: TILE + space.m }} />
        )
      )}
    </View>
  )
}

/** "Así debe quedar": the whole automation as it must end up; a tap shows it full screen. */
function Result({ t, image }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <ColorTile color={colors.tintFill} size={TILE}>
          <Icon name="checkmark" md="check" size={13} weight="bold" color={inkOn(colors.tintFill)} />
        </ColorTile>
        <Text variant="callout" weight="semibold" style={{ flex: 1 }}>
          {t.guideResultTitle}
        </Text>
      </View>
      <HapticPressable
        haptic="light"
        pressScale={0.98}
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={t.guideResultA11y}
        accessibilityHint={t.guideResultHint}
        // Whole on a phone; on an iPad or the open Duo no wider than this, so it doesn't outgrow the screen
        style={{ width: '100%', maxWidth: RESULT_MAX, alignSelf: 'center' }}
      >
        <Crop image={image} />
      </HapticPressable>
      <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center' }} accessible={false}>
        {t.guideResultHint}
      </Text>
      <ResultViewer visible={open} onClose={() => setOpen(false)} t={t} image={image} />
    </View>
  )
}

// The finished automation full screen, zooming up to 4x with a pinch, like a chat photo's preview
function ResultViewer({ visible, onClose, t, image }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  // As wide as fits, and never taller than the space under the bar
  const room = height - insets.top - insets.bottom - 56 - space.l * 2
  const w = Math.min(width - space.l * 2, room * image.ratio, 900)
  return (
    <Modal visible={visible} animationType="fade" presentationStyle="overFullScreen" transparent statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <StatusBar style={colors.scheme === 'light' ? 'dark' : 'light'} />
        <ScrollView
          style={{ flex: 1, marginTop: insets.top + 56, marginBottom: insets.bottom }}
          contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.l }}
          maximumZoomScale={4}
          minimumZoomScale={1}
          bouncesZoom
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={colors.scheme === 'dark' ? image.dark : image.light}
            contentFit="contain"
            accessibilityLabel={t.guideResultA11y}
            accessibilityIgnoresInvertColors
            style={{ width: w, aspectRatio: image.ratio }}
          />
        </ScrollView>
        <View style={{ position: 'absolute', top: insets.top + space.s, left: space.l, right: space.l, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <View style={{ width: 40 }} />
          <Text variant="subhead" weight="semibold" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
            {t.guideResultTitle}
          </Text>
          <GlassIconButton icon="xmark" md="close" size={40} accessibilityLabel={t.guideResultClose} onPress={onClose} />
        </View>
      </View>
    </Modal>
  )
}

// A step's image: one crop, a row of crops, or a list of those shown one under another
const parts = (image) => (!image ? [] : Array.isArray(image) && Array.isArray(image[0]) ? image : [image])

/**
 * The step-by-step Shortcuts setup, in `lang` (the onboarding has no user yet, so it passes the
 * language it carries). Steps without a crop (the last one) are text only.
 */
export function ApplePayGuide({ lang }) {
  const t = (lang === 'en' ? en : es).applePay
  const shots = SHOTS[lang === 'en' ? 'en' : 'es']
  return (
    <>
      <Text variant="body" color="secondaryLabel">
        {t.guideIntro}
      </Text>

      <Panel gap={space.xl}>
        {t.guideSteps.map((step, i) => (
          <Fragment key={i}>
            <Step index={i + 1} text={step} image={shots[i]} />
            {i === RESULT_AFTER ? <Result t={t} image={RESULT[lang === 'en' ? 'en' : 'es']} /> : null}
          </Fragment>
        ))}
      </Panel>

      <Text variant="footnote" color="secondaryLabel">
        {t.guideOlder}
      </Text>
      <Text variant="footnote" color="secondaryLabel">
        {t.guideNote}
      </Text>
    </>
  )
}

/** How to set up the Shortcuts automation that logs each Apple Pay payment (from Settings). */
const ApplePayGuideScreen = () => {
  const colors = useColors()
  const lang = useLanguage()
  const t = (lang === 'en' ? en : es).applePay
  const [simulated, setSimulated] = useState(false)

  const simulate = () => {
    // In turn: one that matches an account (BBVA), then Nu, then a card that matches none, then one
    // in dollars and one without a readable amount
    const sample = SAMPLES[nextSample++ % SAMPLES.length]
    simulatePayment(sample)
    haptics.success()
    setSimulated(true)
  }

  return (
    <Screen contentStyle={{ gap: space.l }}>
      <Stack.Screen.Title>{t.guideTitle}</Stack.Screen.Title>

      <ApplePayGuide lang={lang} />

      {__DEV__ ? (
        <Panel label={t.devSection} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: space.l }}>
          <ListRow
            leading={<Icon name="hammer.fill" md="build" size={17} color={colors.secondaryLabel} />}
            title={t.devSimulate}
            subtitle={simulated ? t.devDone : t.devSimulateSub}
            subtitleLines={2}
            onPress={simulate}
          />
        </Panel>
      ) : null}
    </Screen>
  )
}

export default ApplePayGuideScreen
