import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import { HapticPressable, Icon, LiquidOrb, Panel } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { finishTenthExpense, readTenthExpense, TENTH_EXPENSE_QUERY } from '@utils/tenthExpense'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

const MARK_SIZE = 13
const MARK_DROP = 3

/**
 * Home's one-time note after the 10th expense typed by hand (only for someone who never had Pro):
 * "Dicta el siguiente con ExpensIA". It leads to ExpensIA with Pro, else to the paywall. Used or
 * closed, it never comes back.
 */
export default function TenthExpenseNotice() {
  const colors = useColors()
  const t = useTranslation().tenthExpense
  const body = `${t.lead}Expens${useLanguage() === 'en' ? 'AI' : 'IA'}${t.end}`
  const qc = useQueryClient()
  const { isLoggedIn } = useAuth()
  const { isGuest, needsPro, canBuy } = useSubscription()
  const { data } = useQuery({ queryKey: TENTH_EXPENSE_QUERY, queryFn: readTenthExpense, staleTime: Infinity })
  const aiOpen = (isLoggedIn || isGuest) && !needsPro
  if (data?.state !== 'due' || (!aiOpen && !canBuy)) return null

  const finish = () => {
    qc.setQueryData(TENTH_EXPENSE_QUERY, { ...data, state: 'done' })
    void finishTenthExpense()
  }
  const open = () => {
    finish()
    if (aiOpen) router.push('/ai-transactions')
    else router.push({ pathname: '/paywall', params: { source: 'voice' } })
  }
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.l}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
          <LiquidOrb size={36} glow={false} still />
          <View style={{ flex: 1, gap: space.m, alignItems: 'flex-start' }}>
            <Text variant="footnote" color="secondaryLabel" accessibilityLabel={body}>
              {t.lead}
              {/* The brand mark inline at the end of the sentence (as in the form's row), nudged
                  down so "xpens" shares the sentence's baseline */}
              <View style={{ transform: [{ translateY: MARK_DROP }] }}>
                <Wordmark ai size={MARK_SIZE} role="text" />
              </View>
              {t.end}
            </Text>
            <HapticPressable
              haptic="light"
              pressScale={0.95}
              onPress={open}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${t.action}. ${body}`}
              style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
            >
              <Text variant="footnote" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
                {t.action}
              </Text>
            </HapticPressable>
          </View>
          <HapticPressable haptic="light" onPress={finish} hitSlop={12} accessibilityRole="button" accessibilityLabel={t.hide}>
            <Icon name="xmark" md="close" size={14} color={colors.tertiaryLabel} />
          </HapticPressable>
        </View>
      </Panel>
    </Animated.View>
  )
}
