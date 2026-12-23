import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Image } from 'expo-image'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { release } from '@utils/routeHandoff'
import { DEFAULT_REMINDER, enableDailyReminder, todaysReminderText } from '@utils/reminders'
import useFinishOnboarding from '@hooks/useFinishOnboarding'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { radius, space } from '@theme/tokens'
import { OnboardingHeading } from './CreateAccountsScreen'

const appIcon = require('../assets/icon.png')

/** What the reminder will look like on the lock screen, at the time picked below. */
function NotificationPreview({ title, body, time }) {
  const colors = useColors()
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        padding: space.m,
        borderRadius: radius.xl,
        borderCurve: 'continuous',
        backgroundColor: colors.surfaceStrong,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Image source={appIcon} style={{ width: 40, height: 40, borderRadius: 10 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.s }}>
          <Text variant="subhead" weight="bold" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Text>
          <Text variant="footnote" color="tertiaryLabel" style={{ fontVariant: ['tabular-nums'] }}>
            {time}
          </Text>
        </View>
        <Text variant="subhead" color="secondaryLabel" numberOfLines={2}>
          {body}
        </Text>
      </View>
    </View>
  )
}

/**
 * Last onboarding step: pick the time of the daily logging reminder (9 PM by default), then create
 * the user with the accounts and cards from the previous steps. Where Apple Pay payments can be
 * captured, the app then opens on its optional setup step (app/apple-pay-setup).
 */
const ReminderScreen = () => {
  const colors = useColors()
  const { language = 'en', cardsKey } = useLocalSearchParams()
  useEffect(() => () => release(cardsKey), [cardsKey])
  const strings = language === 'en' ? en : es
  const t = strings.reminderScreen
  const locale = language === 'en' ? 'en-US' : 'es-MX'

  const { finish, saving } = useFinishOnboarding()

  const [time, setTime] = useState(() => {
    const d = new Date()
    d.setHours(DEFAULT_REMINDER.hour, DEFAULT_REMINDER.minute, 0, 0)
    return d
  })

  const timeLabel = time.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

  // Ask before the user exists: creating it swaps the onboarding stack for the app.
  // Declining notifications still finishes onboarding.
  const enableReminder = () =>
    enableDailyReminder({ hour: time.getHours(), minute: time.getMinutes() }, language).catch((e) =>
      console.log('Error scheduling reminder:', e)
    )

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      footer={
        <>
          <Button title={t.enableBtn} icon="bell" iconMd="notifications" haptic="medium" loading={saving === 'on'} disabled={!!saving} onPress={() => finish('on', enableReminder)} />
          <Button title={t.skipBtn} variant="plain" haptic="light" loading={saving === 'skip'} disabled={!!saving} onPress={() => finish('skip')} />
        </>
      }
    >
      <OnboardingHeading step={t.step} title={t.titlePrefix} accent={t.titleAccent} after="?" subtitle={t.subtitle} />

      {/* Today's text: each weekday has its own */}
      <NotificationPreview {...todaysReminderText(language)} time={timeLabel} />

      <DateTimePicker
        value={time}
        mode="time"
        display="spinner"
        themeVariant={colors.scheme}
        accentColor={colors.tint}
        locale={locale}
        onValueChange={(_, date) => {
          haptics.selection()
          setTime(date)
        }}
        accessibilityLabel={t.timeLabel}
        style={{ alignSelf: 'stretch', height: 216 }}
      />
    </Screen>
  )
}

export default ReminderScreen
