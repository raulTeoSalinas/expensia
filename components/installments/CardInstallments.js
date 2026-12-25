import { View } from 'react-native'
import { router } from 'expo-router'
import Text from '@components/Text'
import { HapticPressable, Icon, Separator } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useCardPlans } from '@hooks/queries'
import getCurrentDate from '@utils/getCurrentDay'
import { cardInstallments, showsCardInstallments } from '@utils/installments'
import { radius, space } from '@theme/tokens'
import { PlanBars, useMoneyText } from './PlanCard'
import PlanTag from './PlanTag'

/** A card's plans as utils/installments works them out today, or null without a cutoff day */
export function useCardInstallments(card) {
  const { data: plans = [], isSuccess } = useCardPlans(card?.isCC ? card.id : null)
  // ready: the plans are read (or there's no card to read them for)
  const ready = isSuccess || !card?.isCC
  if (!card?.isCC || !card.cutoffDay) return { plans, status: null, ready }
  return { plans, status: cardInstallments(plans, card.cutoffDay, card.dueDay, getCurrentDate()), ready }
}

/**
 * The card sheet's "Meses sin intereses": what's due on its latest statement ("Paga antes del 5
 * ene", or "Del corte del 15 dic" without a due day), what's left of all its plans, and each
 * active plan with its progress. Tapping a plan opens the purchase (`onOpen` closes the sheet
 * first); "Pagar" opens Pagar on this card with the month's installments picked. In the month of a
 * plan's last payment there may be no plan left to list, but the box and Pagar stay while it's due.
 */
export default function CardInstallments({ card, status, onOpen }) {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.installments
  const money = useMoneyText()
  if (!showsCardInstallments(status)) return null

  const open = (path) => {
    onOpen?.()
    router.push(path)
  }

  return (
    <View style={{ gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <Text variant="headline" style={{ flex: 1 }}>{status.plans.some((p) => p.summary.withInterest) ? t.sectionMixed : t.section}</Text>
        {status.plans.length ? <Text variant="footnote" color="secondaryLabel">{t.purchases(status.plans.length)}</Text> : null}
      </View>

      <View style={{ flexDirection: 'row', gap: space.s }}>
        <View style={{ flex: 1, gap: 2, padding: space.m, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.planFill }}>
          <Text variant="caption" weight="medium" style={{ color: colors.onTint }} numberOfLines={1}>
            {status.dueDate ? t.payBefore(status.dueDate) : t.fromStatement(status.statement)}
          </Text>
          <Text variant="title3" weight="bold" style={{ color: colors.onTint }} numberOfLines={1} adjustsFontSizeToFit>{money(status.due)}</Text>
        </View>
        <View style={{ flex: 1, gap: 2, padding: space.m, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surfaceStrong }}>
          <Text variant="caption" weight="medium" color="secondaryLabel" numberOfLines={1}>{t.remaining}</Text>
          <Text variant="title3" weight="bold" numberOfLines={1} adjustsFontSizeToFit>{money(status.remaining)}</Text>
        </View>
      </View>

      {status.plans.length ? (
        <View style={{ borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.l }}>
          {status.plans.map(({ tx, summary }, i) => (
            <View key={tx.id}>
              {i > 0 ? <Separator /> : null}
              <HapticPressable
                pressScale={0.98}
                onPress={() => open({ pathname: '/transaction', params: { id: String(tx.id) } })}
                accessibilityRole="button"
                style={{ gap: space.s, paddingVertical: space.m }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <Text variant="body" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>{tx.description?.trim() || '—'}</Text>
                  <PlanTag months={summary.months} withInterest={summary.withInterest} />
                  <View style={{ flex: 1 }} />
                  <Text variant="subhead" weight="semibold">{t.perMonth(money(summary.monthly))}</Text>
                  <Icon name="chevron.right" md="chevron_right" size={11} color={colors.tertiaryLabel} weight="bold" />
                </View>
                <PlanBars paid={summary.paid} months={summary.months} height={6} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="footnote" color="secondaryLabel">{t.progress(summary.paid, summary.months)}</Text>
                  <Text variant="footnote" color="secondaryLabel">{t.leftShort(money(summary.remaining))}</Text>
                </View>
              </HapticPressable>
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <Text variant="footnote" color="secondaryLabel" style={{ flex: 1 }}>{t.statementNote(status.statement)}</Text>
        {status.due > 0 && Number(card.amount) < 0 ? (
          <HapticPressable
            haptic="light"
            pressScale={0.94}
            onPress={() => open({ pathname: '/pay', params: { toId: String(card.id), fixed: '1', mode: 'installments' } })}
            accessibilityRole="button"
            style={{ paddingHorizontal: space.l, height: 34, justifyContent: 'center', borderRadius: 17, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
          >
            <Text variant="subhead" weight="bold" style={{ color: colors.onTint }}>{strings.payments.walletPay}</Text>
          </HapticPressable>
        ) : null}
      </View>
    </View>
  )
}
