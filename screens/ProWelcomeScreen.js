import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Easing, FadeInDown, useReducedMotion, ZoomIn } from 'react-native-reanimated'
import Text from '@components/Text'
import { Button, ColorTile, HapticPressable, Icon, screenBackground } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { formatPlanDate } from '@utils/plan'
import { askForTrialReminder, notificationPermission, trialReminderDay } from '@utils/trialReminder'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

const DAY = 24 * 60 * 60 * 1000
const ACTIONS = [
  { icon: 'mic.fill', md: 'mic', href: '/ai-transactions' },
  { icon: 'doc.text.fill', md: 'description', href: { pathname: '/ai-transactions', params: { mode: 'bank' } } },
  { icon: 'icloud.fill', md: 'cloud', href: '/settings' },
]

const enter = (reduce, i) => (reduce ? undefined : FadeInDown.delay(i * 70).duration(220).easing(Easing.out(Easing.cubic)))

/**
 * "Ya eres Pro", right after a purchase: the credits it brings, three first things to try (they
 * open their screen through `onGo(href)`), and during a trial, when the reminder before the first
 * charge comes. Asks for notification permission here, saying what for, when it was never asked.
 */
export default function ProWelcomeScreen({ onDone, onGo, sheet = false }) {
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const reduce = useReducedMotion()
  const lang = useLanguage()
  const t = useTranslation().subscription.welcome
  const { subscription, planCredits, isGuest } = useSubscription()
  const tGuest = useTranslation().guest
  // Without an account nothing is backed up yet: the third step is saving the account instead
  const actions = ACTIONS.map((action, i) =>
    i === 2 && isGuest
      ? { ...action, icon: 'person.crop.circle.badge.plus', md: 'person_add', href: { pathname: '/auth/save', params: { from: 'home' } }, copy: tGuest.welcomeAction }
      : { ...action, copy: t.actions[i] },
  )

  const credits = subscription?.credits
  const trial = subscription?.status === 'trial'
  const remindOn = trialReminderDay(subscription)
  // The days the trial lasts from today (to its end, not to when the credits renew)
  const trialDaysLeft = trial && subscription?.expiresAt ? Math.max(1, Math.round((new Date(subscription.expiresAt).getTime() - Date.now()) / DAY)) : null
  const intro = !credits?.limit ? t.creditsNone : trial && trialDaysLeft ? t.creditsTrial(credits.limit, trialDaysLeft, planCredits.pro) : t.creditsPro(credits.limit)

  // undetermined → ask with the reason; granted → scheduled (the subscription context does it); denied → by email
  const [permission, setPermission] = useState(null)
  useEffect(() => {
    if (remindOn) notificationPermission().then(setPermission)
  }, [!!remindOn])

  const allow = async () => {
    haptics.light()
    const scheduled = await askForTrialReminder(subscription, lang)
    setPermission(scheduled ? 'granted' : await notificationPermission())
  }

  return (
    <View onLayout={layout.measure} style={[{ flex: 1 }, screenBackground()]}>
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ ...sides, paddingTop: (sheet ? 0 : insets.top) + space.xxl, paddingBottom: space.xxl, gap: space.xl }}
      >
        <Animated.View entering={reduce ? undefined : ZoomIn.duration(260).easing(Easing.out(Easing.cubic))}>
          <View
            style={{
              width: 60,
              height: 60,
              borderRadius: 30,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.tintFill,
              boxShadow: `0 0 0 10px ${colors.tintWash}`,
              marginLeft: 10,
              marginTop: 10,
            }}
          >
            <Icon name="checkmark" md="check" size={26} weight="bold" color={inkOn(colors.tintFill)} />
          </View>
        </Animated.View>

        <Animated.View entering={enter(reduce, 1)} style={{ gap: space.m }}>
          <Text style={{ ...font('600'), fontSize: 36, lineHeight: 41, letterSpacing: -1, color: colors.label }} accessibilityRole="header">
            {t.titlePrefix}
            <Text style={{ ...font('600'), fontSize: 36, lineHeight: 41, letterSpacing: -1, color: colors.tint }}>{t.titleAccent}</Text>
            {t.titleAfter}
          </Text>
          <Text variant="callout" color="secondaryLabel" style={{ lineHeight: 22 }}>
            {intro}
          </Text>
        </Animated.View>

        <Animated.View entering={enter(reduce, 2)} style={{ gap: space.s }}>
          {actions.map((action) => (
            <HapticPressable
              key={action.icon}
              haptic="light"
              pressScale={0.98}
              onPress={() => onGo(action.href)}
              accessibilityRole="button"
              accessibilityLabel={`${action.copy.title}. ${action.copy.body}`}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.m,
                  padding: space.m,
                  borderRadius: radius.xl,
                  borderCurve: 'continuous',
                  borderWidth: 1,
                  borderColor: colors.separator,
                  backgroundColor: colors.surface,
                }}
              >
                <ColorTile color={colors.tintFill} size={36}>
                  <Icon name={action.icon} md={action.md} size={17} color={inkOn(colors.tintFill)} />
                </ColorTile>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="headline">{action.copy.title}</Text>
                  <Text variant="footnote" color="secondaryLabel">
                    {action.copy.body}
                  </Text>
                </View>
                <Icon name="chevron.right" md="chevron_right" size={14} weight="semibold" color={colors.tertiaryLabel} />
              </View>
            </HapticPressable>
          ))}
        </Animated.View>

        {trial && remindOn ? (
          <Animated.View
            entering={enter(reduce, 3)}
            style={{
              gap: space.s,
              padding: space.l,
              borderRadius: radius.xl,
              borderCurve: 'continuous',
              borderWidth: 1,
              borderColor: colors.separator,
              backgroundColor: colors.surface,
            }}
          >
            <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-start' }}>
              <Icon name="bell.fill" md="notifications" size={15} color={colors.positive} style={{ marginTop: 2 }} />
              <Text variant="subhead" style={{ flex: 1, lineHeight: 20 }}>
                {t.reminder(formatPlanDate(remindOn, lang))}
              </Text>
            </View>
            {permission === 'undetermined' ? (
              <>
                <Text variant="footnote" color="secondaryLabel">
                  {t.reminderAsk}
                </Text>
                <Button title={t.reminderAllow} variant="glass" size="s" icon="bell" iconMd="notifications" onPress={allow} />
              </>
            ) : permission === 'granted' ? (
              <Text variant="footnote" color="secondaryLabel">
                {t.reminderOn}
              </Text>
            ) : permission === 'denied' ? (
              <Text variant="footnote" color="secondaryLabel">
                {t.reminderDenied}
              </Text>
            ) : null}
          </Animated.View>
        ) : null}
      </ScrollView>

      <View style={{ ...sides, paddingTop: space.m, paddingBottom: Math.max(insets.bottom, space.l) }}>
        <Button title={t.start} onPress={onDone} />
      </View>
    </View>
  )
}
