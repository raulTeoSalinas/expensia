import { useState } from 'react'
import { View } from 'react-native'
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated'
import Text from './Text'
import { HapticPressable, Icon } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { hasPro } from '../services/subscriptionService'
import { formatShortDate } from '@utils/plan'
import { McpCreditsNotice, useCreditsNotice } from './McpNotices'
import { radius, space } from '@theme/tokens'

// The calm notice comes at a tenth of the period's credits or less
const LOW_SHARE = 0.1

/**
 * The AI credits left where they are spent (the ExpensIA chat, voice, photo and PDF): "248 créditos
 * de 300 · se renuevan el 18 ene", a bar, and what each thing costs on tap. A calm notice when a
 * tenth or less is left, another at zero with the date. Only with plans enforced and Pro (never
 * for the free plan, which has no credits), and never in the middle of an action: `hidden` while
 * the screen is recording, sending or processing.
 */
export default function CreditMeter({ hidden = false, compact = false, style }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  const lang = useLanguage()
  const t = useTranslation().subscription.meter
  const { subscription, planCredits } = useSubscription()
  const [open, setOpen] = useState(false)

  const credits = subscription?.credits
  const mcp = useCreditsNotice()
  if (hidden || !subscription?.enforced || !hasPro(subscription) || !credits?.limit) return null

  const { limit, resetsAt } = credits
  const remaining = Math.max(0, credits.remaining ?? limit - (credits.used ?? 0))
  const date = formatShortDate(resetsAt, lang)
  const share = Math.min(1, remaining / limit)
  const empty = remaining === 0
  const low = !empty && share <= LOW_SHARE
  const fill = empty ? colors.danger : low ? colors.warning : colors.tint
  // In the trial the bag is the trial's, and what comes after is a month of Pro
  const trial = subscription.status === 'trial'
  const of = trial ? t.ofTrial(limit, planCredits.pro) : t.of(limit, date)
  const a11y = trial ? t.a11yTrial(remaining, limit, planCredits.pro) : t.a11y(remaining, limit, date)

  return (
    <Animated.View entering={reduce ? undefined : FadeIn.duration(200)} exiting={reduce ? undefined : FadeOut.duration(120)} style={[{ gap: space.s }, style]}>
      {/* Few credits left and no connection yet: Claude or ChatGPT answer without spending them */}
      {mcp.due ? <McpCreditsNotice remaining={remaining} cycle={mcp.cycle} /> : empty || low ? (
        <View
          style={{
            flexDirection: 'row',
            gap: space.s,
            padding: space.m,
            borderRadius: radius.l,
            borderCurve: 'continuous',
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.separator,
          }}
        >
          <Icon name={empty ? 'moon.zzz.fill' : 'leaf.fill'} md={empty ? 'bedtime' : 'eco'} size={15} color={empty ? colors.secondaryLabel : colors.warning} style={{ marginTop: 2 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="subhead" weight="bold">
              {empty ? t.emptyTitle : t.lowTitle(remaining)}
            </Text>
            <Text variant="footnote" color="secondaryLabel">
              {empty ? t.emptyBody(date) : t.lowBody(Math.floor(remaining / planCredits.costs.chat), Math.floor(remaining / planCredits.costs.photo), date)}
            </Text>
          </View>
        </View>
      ) : null}

      <HapticPressable
        haptic="selection"
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={t.costsHint}
        accessibilityState={{ expanded: open }}
      >
        <View style={{ gap: 6, paddingVertical: compact ? 0 : space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs }}>
            <Text variant={compact ? 'footnote' : 'subhead'} weight="bold" style={{ fontVariant: ['tabular-nums'] }}>
              {t.count(remaining)}
            </Text>
            <Text variant={compact ? 'caption' : 'footnote'} color="secondaryLabel" style={{ flex: 1 }} numberOfLines={1}>
              {of}
            </Text>
            <Icon name={open ? 'chevron.up' : 'info.circle'} md={open ? 'expand_less' : 'info'} size={13} color={colors.tertiaryLabel} />
          </View>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.separator, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(share * 100, empty ? 0 : 2)}%`, height: '100%', borderRadius: 2, backgroundColor: fill }} />
          </View>
        </View>
      </HapticPressable>

      {open ? (
        <Animated.View entering={reduce ? undefined : FadeIn.duration(160)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          {t.costs(planCredits.costs).map((c) => (
            <View
              key={c.label}
              style={{
                flexBasis: '47%',
                flexGrow: 1,
                gap: 1,
                paddingVertical: space.s,
                paddingHorizontal: space.m,
                borderRadius: radius.m,
                borderCurve: 'continuous',
                backgroundColor: colors.surface,
              }}
            >
              <Text variant="footnote" weight="bold">
                {c.value}
              </Text>
              <Text variant="caption" color="secondaryLabel">
                {c.label}
              </Text>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Animated.View>
  )
}
