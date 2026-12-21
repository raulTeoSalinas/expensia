import { View } from 'react-native'
import { BlurView } from 'expo-blur'
import Animated, { Easing, FadeInDown } from 'react-native-reanimated'
import { router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import { GlassIconButton, HapticPressable, Icon, LiquidOrb } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useColors } from '@context/themeContext'
import { gutter, radius, space } from '@theme/tokens'

// Panels rise in one after another with an ease-out curve (no spring).
const enter = (i) =>
  FadeInDown.duration(320)
    .delay(60 + i * 70)
    .easing(Easing.out(Easing.cubic))

/**
 * One full-width panel: a small running number and the type's mark at the top, the word set large
 * at the bottom. `fill` colors the whole panel; content is dark on lime/coral, light otherwise.
 */
function Panel({ index, title, subtitle, icon, md, fill, onTint = true, accent, onPress, children }) {
  const colors = useColors()
  const fg = onTint ? colors.onTint : colors.label
  const fg2 = onTint ? colors.onTintSecondary : colors.secondaryLabel
  return (
    <Animated.View entering={enter(index)} style={{ flex: 1 }}>
      <HapticPressable haptic="medium" pressScale={0.97} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${subtitle}`} style={{ flex: 1 }}>
        <View
          style={{
            flex: 1,
            borderRadius: radius.xxl,
            borderCurve: 'continuous',
            backgroundColor: fill,
            borderWidth: onTint ? 0 : 1,
            borderColor: colors.border,
            padding: space.xl,
            justifyContent: 'space-between',
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text variant="caption2" style={{ color: fg2, letterSpacing: 1.4, fontVariant: ['tabular-nums'] }}>
              {String(index + 1).padStart(2, '0')}
            </Text>
            <Icon name={icon} md={md} size={26} color={accent ?? fg} weight="semibold" />
          </View>
          <View style={{ gap: 2 }}>
            {children ?? (
              <Text variant="largeTitle" style={{ color: fg, fontSize: 44, lineHeight: 50, letterSpacing: -1.5 }}>
                {title}
              </Text>
            )}
            <Text variant="subhead" style={{ color: fg2 }}>
              {subtitle}
            </Text>
          </View>
        </View>
      </HapticPressable>
    </Animated.View>
  )
}

/** Full-screen "new transaction" chooser: expense, income and AI capture as stacked panels. */
const TypeTransactionScreen = () => {
  const colors = useColors()
  const { date } = useLocalSearchParams()
  const { isLoggedIn } = useAuth()
  const insets = useSafeAreaInsets()
  const t = useTranslation().typeTransactionScreen
  const lang = useLanguage()

  const open = (type) => router.replace({ pathname: '/transaction', params: { typeTrans: type, ...(date ? { date } : {}) } })

  return (
    <View style={{ flex: 1 }}>
      <BlurView intensity={40} tint={colors.scheme === 'light' ? 'light' : 'dark'} style={{ position: 'absolute', inset: 0 }} />
      <View style={{ position: 'absolute', inset: 0, backgroundColor: colors.scrim }} />

      <View style={{ flex: 1, paddingTop: insets.top + space.s, paddingBottom: insets.bottom + space.s, paddingHorizontal: gutter, gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: space.s }}>
          <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>
            {t.title}
          </Text>
          <GlassIconButton icon="xmark" md="close" size={40} onPress={() => router.back()} accessibilityLabel="Close" />
        </View>

        <Panel index={0} title={t.expenseTitle} subtitle={t.expenseSub} icon="arrow.up.right" md="north_east" fill={colors.expenseFill} onPress={() => open('e')} />
        <Panel index={1} title={t.incomeTitle} subtitle={t.incomeSub} icon="arrow.down.left" md="south_west" fill={colors.incomeFill} onPress={() => open('i')} />
        {isLoggedIn ? (
          <Panel
            index={2}
            title={lang === 'en' ? 'ExpensAI' : 'ExpensIA'}
            subtitle={t.aiSub}
            icon="sparkles"
            md="auto_awesome"
            fill={colors.surfaceSolid}
            onTint={false}
            accent={colors.tint}
            onPress={() => router.replace('/ai-transactions')}
          >
            <LiquidOrb size={64} style={{ marginBottom: space.l }} />
            <Wordmark ai size={44} weight="700" role="text" style={{ marginBottom: -4 }} />
          </Panel>
        ) : null}
      </View>
    </View>
  )
}

export default TypeTransactionScreen
