import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Text from '@components/Text'
import { HapticPressable, Icon, IconBadge, Panel } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { formatPlanDate } from '@utils/plan'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

// The day (local, YYYY-MM-DD) the card was hidden: it stays hidden for the rest of that day
const KEY = 'proEnding.hiddenOn.v1'
// Only in the plan's last days
const LAST_DAYS_MS = 3 * 24 * 60 * 60 * 1000

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Home's quiet note in the last 3 days of a plan whose auto-renew is off: when it ends and what
 * stops then (the backup). "See Pro" opens the paywall, whose "Manage subscription" turns renewal
 * back on. Its X hides it until the next day.
 */
export default function ProEndingNotice() {
  const colors = useColors()
  const t = useTranslation().subscription.ending
  const lang = useLanguage()
  const { endsAt } = useSubscription()
  // null while the stored day is read, so a hidden card never flashes in
  const [hiddenOn, setHiddenOn] = useState(null)
  useEffect(() => {
    let live = true
    void AsyncStorage.getItem(KEY)
      .catch(() => null)
      .then((v) => live && setHiddenOn(v ?? ''))
    return () => {
      live = false
    }
  }, [])

  const soon = !!endsAt && endsAt.getTime() - Date.now() <= LAST_DAYS_MS
  if (!soon || hiddenOn === null || hiddenOn === today()) return null

  const body = t.body(formatPlanDate(endsAt, lang))
  const hide = () => {
    const day = today()
    setHiddenOn(day)
    void AsyncStorage.setItem(KEY, day).catch(() => {})
  }
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.l}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <IconBadge icon="calendar.badge.clock" md="event_busy" color={colors.warning} size={36} />
          <Text variant="footnote" color="secondaryLabel" style={{ flex: 1 }}>
            {body}
          </Text>
          <HapticPressable
            haptic="light"
            pressScale={0.95}
            onPress={() => router.push({ pathname: '/paywall', params: { source: 'ending' } })}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${t.action}. ${body}`}
            style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
          >
            <Text variant="footnote" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
              {t.action}
            </Text>
          </HapticPressable>
          <HapticPressable haptic="light" pressScale={0.9} onPress={hide} hitSlop={12} accessibilityRole="button" accessibilityLabel={t.hide}>
            <Icon name="xmark" md="close" size={13} color={colors.tertiaryLabel} weight="semibold" />
          </HapticPressable>
        </View>
      </Panel>
    </Animated.View>
  )
}
