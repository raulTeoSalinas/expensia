import { useWindowDimensions, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, IconBadge, Panel, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { FormLink, useAuthStrings, useCloseAuth } from './flow'
import { ProviderButtons, useProviderSignIn } from './providers'
import { useToolbarIcon } from '@utils/toolbarIcon'

/**
 * Pay first, account later: "Guarda tu cuenta", for Pro bought without an account. Right after
 * buying (over "Ya eres Pro"), from Home's card, Settings, "Crea tu cuenta para usar esto", and
 * by itself 1, 3, 7 and 14 days after buying (hooks/useProNudges).
 * Apple, Google and email work as in the rest of this modal: the API calls go with the invisible
 * account's session, so the server turns it into this account or moves its Pro into an existing
 * one (apiService.guestAuthorization). The data on this iPhone goes up with the first sync.
 */
export default function SaveAccountScreen() {
  const tbIcon = useToolbarIcon()
  const strings = useAuthStrings()
  const t = strings.guest
  const colors = useColors()
  const close = useCloseAuth()
  const { from } = useLocalSearchParams()
  const provider = useProviderSignIn()
  // On a short screen (iPhone SE, 667 pt) the paragraph gives way so email shows without scrolling;
  // the warning below says what matters
  const compact = useWindowDimensions().height < 700

  return (
    <Screen
      contentStyle={{ gap: compact ? space.l : space.xl }}
      footer={
        <>
          <FormLink lead={t.haveAccount} strong={t.signIn} disabled={!!provider.busy} onPress={() => router.push('/auth')} />
          <Button title={t.notNow} variant="plain" disabled={!!provider.busy} onPress={close} />
        </>
      }
    >
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel={strings.settingsScreen.cancelBtn} onPress={close} />
      </Stack.Toolbar>

      <OnboardingHeading step={from === 'purchase' ? t.saveStep : t.saveStepLater} title={t.saveTitle} accent={t.saveAccent} subtitle={compact ? undefined : t.saveBody} />

      <Panel padding={space.l}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
          <IconBadge icon="exclamationmark.triangle.fill" md="warning" color={colors.warning} size={32} />
          <Text variant="footnote" color="secondaryLabel" style={{ flex: 1 }}>
            {t.warning}
          </Text>
        </View>
      </Panel>

      {/* Apple and Google, then "o" and email right under them */}
      <View style={{ gap: 0 }}>
        <ProviderButtons showError />
        <Button title={t.emailBtn} variant="glass" disabled={!!provider.busy} onPress={() => router.push('/auth/register')} style={{ marginTop: compact ? space.l : space.xl }} />
      </View>
    </Screen>
  )
}
