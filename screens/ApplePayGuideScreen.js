import { useState } from 'react'
import { View } from 'react-native'
import { Stack } from 'expo-router'
import Text from '@components/Text'
import { ColorTile, Icon, ListRow, Panel, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { simulatePayment } from '../modules/expensia-capture'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

// Fake payments for the development button: a merchant and a card name like Wallet's
const SAMPLES = [
  { amount: '85.00', merchant: 'Oxxo', card: 'BBVA' },
  { amount: '249.90', merchant: 'Cinépolis', card: 'Nu' },
  { amount: '1,250.00', merchant: 'Liverpool', card: 'Tarjeta Digital' },
]
let nextSample = 0

/** How to set up the Shortcuts automation that logs each Apple Pay payment. */
const ApplePayGuideScreen = () => {
  const colors = useColors()
  const t = useTranslation().applePay
  const [simulated, setSimulated] = useState(false)

  const simulate = () => {
    // In turn: one that matches an account (BBVA), then Nu, then a card that matches none
    const sample = SAMPLES[nextSample++ % SAMPLES.length]
    simulatePayment(sample)
    haptics.success()
    setSimulated(true)
  }

  return (
    <Screen contentStyle={{ gap: space.l }}>
      <Stack.Screen.Title>{t.guideTitle}</Stack.Screen.Title>

      <Text variant="body" color="secondaryLabel">
        {t.guideIntro}
      </Text>

      <Panel gap={space.l}>
        {t.guideSteps.map((step, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.m, alignItems: 'flex-start' }}>
            <ColorTile color={colors.tintFill} size={26}>
              <Text variant="footnote" weight="semibold" style={{ color: inkOn(colors.tintFill) }}>
                {i + 1}
              </Text>
            </ColorTile>
            <Text variant="body" style={{ flex: 1, paddingTop: 2 }}>
              {step}
            </Text>
          </View>
        ))}
      </Panel>

      <Text variant="footnote" color="secondaryLabel">
        {t.guideNote}
      </Text>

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
