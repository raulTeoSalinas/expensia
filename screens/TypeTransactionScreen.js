import { Platform, useWindowDimensions, View } from 'react-native'
import { BlurView } from 'expo-blur'
import Animated, { Easing, FadeInDown } from 'react-native-reanimated'
import { router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import { GlassIconButton, HapticPressable, Icon, LiquidOrb } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

// Height of an iPad window's buttons (close, minimize, full screen) in its top left corner
const WINDOW_CONTROLS = 40

// Panels rise in one after another with an ease-out curve (no spring).
const enter = (i) =>
  FadeInDown.duration(320)
    .delay(60 + i * 70)
    .easing(Easing.out(Easing.cubic))

/**
 * One panel of the 2x2 grid: a small running number and the type's mark at the top, the word set
 * large at the bottom. `fill` colors the whole panel; content is dark on lime/coral/lavender, light otherwise.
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
              <Text variant="largeTitle" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: fg, fontSize: 32, lineHeight: 36, letterSpacing: -1 }}>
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

/**
 * Full-screen "new transaction" chooser, a 2x2 grid: expense and income, then paying a card (or
 * moving money between accounts, screens/PayScreen) and AI capture.
 */
const TypeTransactionScreen = () => {
  // Clear of a side tab bar; a centered column on a window wider than a phone
  const sides = useWindowLayout().pad()
  const colors = useColors()
  const { date } = useLocalSearchParams()
  const { isLoggedIn } = useAuth()
  const { isGuest, needsPro, canBuy } = useSubscription()
  // ExpensIA: an account opens it as before (it asks for Pro itself). Without an account, Pro on the
  // invisible account opens it too; with no Pro yet it leads to the paywall, when Pro is on sale.
  const aiOpen = isLoggedIn || (isGuest && !needsPro)
  const showAi = aiOpen || canBuy
  const insets = useSafeAreaInsets()
  const strings = useTranslation()
  const t = strings.typeTransactionScreen
  const lang = useLanguage()
  // At 375 points wide (iPhone SE, mini) the wordmark at 30 runs past its panel
  const markSize = useWindowDimensions().width < 390 ? 25 : 30

  // An iPad window has its close/minimize buttons at the top left, over the screen and outside the
  // safe area: the title row starts below them
  const top = Platform.OS === 'ios' && Platform.isPad ? Math.max(insets.top, WINDOW_CONTROLS) : insets.top

  const open = (type) => router.replace({ pathname: '/transaction', params: { typeTrans: type, ...(date ? { date } : {}) } })

  return (
    <View style={{ flex: 1 }}>
      {/* Android's BlurView doesn't blur: the screen under it would show through, its bar's buttons
          behind the title. The page's own color there. */}
      {Platform.OS === 'android' ? (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: colors.background }} />
      ) : (
        <>
          <BlurView intensity={40} tint={colors.scheme === 'light' ? 'light' : 'dark'} style={{ position: 'absolute', inset: 0 }} />
          <View style={{ position: 'absolute', inset: 0, backgroundColor: colors.scrim }} />
        </>
      )}

      <View style={{ flex: 1, paddingTop: top + space.s, paddingBottom: insets.bottom + space.s, ...sides, gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingBottom: space.s }}>
          <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>
            {t.title}
          </Text>
        </View>

        <View style={{ flex: 1, flexDirection: 'row', gap: space.s }}>
          <Panel index={0} title={t.expenseTitle} subtitle={t.expenseSub} icon="arrow.up.right" md="north_east" fill={colors.expenseFill} onPress={() => open('e')} />
          <Panel index={1} title={t.incomeTitle} subtitle={t.incomeSub} icon="arrow.down.left" md="south_west" fill={colors.incomeFill} onPress={() => open('i')} />
        </View>
        <View style={{ flex: 1, flexDirection: 'row', gap: space.s }}>
        <Panel
          index={2}
          title={strings.payments.panelTitle}
          subtitle={strings.payments.panelSub}
          icon="arrow.left.arrow.right"
          md="swap_horiz"
          fill={colors.payFill}
          onPress={() => router.replace('/pay')}
        />
        {showAi ? (
          <Panel
            index={3}
            title={lang === 'en' ? 'ExpensAI' : 'ExpensIA'}
            subtitle={t.aiSub}
            icon="sparkles"
            md="auto_awesome"
            fill={colors.surfaceSolid}
            onTint={false}
            accent={colors.tint}
            onPress={() => (aiOpen ? router.replace('/ai-transactions') : router.push({ pathname: '/paywall', params: { source: 'voice' } }))}
          >
            <LiquidOrb size={48} style={{ marginBottom: space.m }} />
            <Wordmark ai size={markSize} weight="700" role="text" style={{ marginBottom: -2 }} />
          </Panel>
        ) : null}
        </View>

        {/* Close at the bottom, within thumb reach; the panels give up the room it takes */}
        <View style={{ alignItems: 'center', paddingTop: space.m }}>
          <GlassIconButton icon="xmark" md="close" size={52} onPress={() => router.back()} accessibilityLabel="Close" />
        </View>
      </View>
    </View>
  )
}

export default TypeTransactionScreen
