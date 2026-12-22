import { Fragment, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { Stack } from 'expo-router'
import Text from '@components/Text'
import { ColorTile, Icon, ListRow, Panel, Screen } from '@components/ui'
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
          <Step key={i} index={i + 1} text={step} image={shots[i]} />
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
