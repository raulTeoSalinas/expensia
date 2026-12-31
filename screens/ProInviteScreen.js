import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, HapticPressable, Icon, LiquidOrb } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import useProOffer from '@hooks/useProOffer'
import { noteInviteClosed } from '@utils/proNudges'
import { space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

/**
 * The weekly invitation to Pro (hooks/useProNudges), a light sheet that leads to the paywall. Its
 * line comes from the person's own data: the month's expenses, the expenses only on this iPhone,
 * or the receipt photo. With the free trial still open to this Apple ID, the button says so.
 * Closed fast three times in a row, it rests 60 days (utils/proNudgeRules).
 */
export default function ProInviteScreen() {
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const t = useTranslation().proInvite
  const { variant, n } = useLocalSearchParams()
  const { trialDays } = useProOffer()
  const count = Number(n) || 0
  const line = variant === 'month' ? t.month(count) : variant === 'local' ? t.local(count) : t.photo
  // Whether it led to the paywall: anything else (X, "Ahora no", a swipe) is a close
  const toPaywall = useRef(false)
  useEffect(() => () => void noteInviteClosed(toPaywall.current), [])

  const open = () => {
    toPaywall.current = true
    router.replace({ pathname: '/paywall', params: { source: variant === 'photo' ? 'photo' : 'voice' } })
  }

  return (
    <View onLayout={layout.measure} style={{ ...sides, paddingTop: space.xxxl, paddingBottom: Math.max(insets.bottom, space.l), gap: space.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <LiquidOrb size={48} glow={false} />
        <HapticPressable haptic="light" onPress={() => router.back()} hitSlop={16} accessibilityRole="button" accessibilityLabel={t.close}>
          <Icon name="xmark" md="close" size={16} color={colors.tertiaryLabel} />
        </HapticPressable>
      </View>
      <View style={{ gap: space.s }}>
        <Text variant="title2" weight="bold" accessibilityRole="header">
          {line}
        </Text>
        <Text variant="subhead" color="secondaryLabel">
          {t.body}
        </Text>
      </View>
      <View style={{ gap: space.s, marginTop: space.s }}>
        <Button title={trialDays ? t.trial(trialDays) : t.see} onPress={open} />
        <Button title={t.notNow} variant="plain" onPress={() => router.back()} />
      </View>
    </View>
  )
}
