import { use } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { ExpensiaContext } from '@context/expensiaContext'
import Text from '@components/Text'
import { Button, ColorTile, Icon, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'
import { OnboardingHeading } from './CreateAccountsScreen'
import { ApplePayGuide } from './ApplePayGuideScreen'

// What happens once it's set up, in three short lines
const POINT_ICONS = [
  { name: 'wave.3.right', md: 'contactless' },
  { name: 'square.2.layers.3d.fill', md: 'bolt' },
  { name: 'lock.fill', md: 'lock' },
]

/**
 * Optional last onboarding step, after the reminder: set up the Shortcuts automation now or later
 * from Settings. The user and their accounts and cards already exist (the payments are matched to
 * them by the card's name), but the step looks like the onboarding. Closing it opens Summary.
 * Shown only where the capture works (iOS, with the native module).
 */
const ApplePaySetupScreen = () => {
  const colors = useColors()
  const { user, closeApplePayOffer } = use(ExpensiaContext)
  const t = (user?.language === 'en' ? en : es).applePay

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      footer={
        <>
          <Button
            title={t.setupBtn}
            icon="arrow.right"
            iconMd="arrow_forward"
            onPress={() => {
              haptics.medium()
              router.push('/apple-pay-setup/guide')
            }}
          />
          <Button title={t.setupSkip} variant="plain" haptic="light" onPress={closeApplePayOffer} />
        </>
      }
    >
      <OnboardingHeading step={t.setupStep} title={t.setupTitlePrefix} accent={t.setupTitleAccent} after={t.setupTitleAfter} subtitle={t.setupSubtitle} />

      <View style={{ gap: space.l }}>
        {t.setupPoints.map((point, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <ColorTile color={colors.tintFill} size={36}>
              <Icon name={POINT_ICONS[i].name} md={POINT_ICONS[i].md} size={17} color={inkOn(colors.tintFill)} />
            </ColorTile>
            <Text variant="body" style={{ flex: 1 }}>
              {point}
            </Text>
          </View>
        ))}
      </View>

      <Text variant="footnote" color="secondaryLabel">
        {t.setupLater}
      </Text>
    </Screen>
  )
}

/** The same step-by-step guide as in Settings, inside the onboarding; continuing opens Summary. */
export function ApplePayOnboardingGuide() {
  const { user, closeApplePayOffer } = use(ExpensiaContext)
  const lang = user?.language === 'en' ? 'en' : 'es'
  const t = (lang === 'en' ? en : es).applePay
  return (
    <Screen
      contentStyle={{ gap: space.l }}
      footer={<Button title={t.setupContinue} icon="arrow.right" iconMd="arrow_forward" haptic="medium" onPress={closeApplePayOffer} />}
    >
      <OnboardingHeading step={t.setupStep} title={t.guideTitle} />
      <ApplePayGuide lang={lang} />
    </Screen>
  )
}

export default ApplePaySetupScreen
