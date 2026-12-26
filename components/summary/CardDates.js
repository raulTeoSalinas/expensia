import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { router } from 'expo-router'
import Text from '@components/Text'
import AccountTile from '@components/AccountTile'
import { HapticPressable, Icon, ListRow, Separator } from '@components/ui'
import { useMoneyText } from '@components/installments/PlanCard'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts, useAllCardPlans } from '@hooks/queries'
import useRememberedToggle from '@hooks/useRememberedToggle'
import getCurrentDate from '@utils/getCurrentDay'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import { dueForPurchasesAfter, FIRST_DATES, firstDates, monthDates, nextDueDate } from '@utils/cardDates'
import { cardInstallments } from '@utils/installments'
import { accountColorMap, accountEdge, accountInk, brandEdge } from '@theme/colors'
import { space } from '@theme/tokens'

/**
 * The credit cards' cutoff and due dates in `month` ('YYYY-MM'), for Resumen's calendar:
 * `events` in order ({ kind: 'due' | 'cutoff', date, statement, card, color, edge }) and `marks` by
 * day ({ due: [...], cutoff: [...] }, each { color, edge, ring, label }) in the cards' own colors, as
 * in the composition bar: `edge` outlines a bar whose color sinks into the card (accountEdge), and
 * `ring` is the color a thin ring can use (a legible shade of the card's color when it sinks).
 */
export function useMonthCardDates(month) {
  const strings = useTranslation()
  const t = strings.cardDates
  const { data: accounts = [] } = useAccounts()
  const { scheme } = useColors()
  return useMemo(() => {
    const colorOf = accountColorMap(accounts)
    const [y, m] = month.split('-').map(Number)
    const events = []
    for (const card of sortAccountsByName(accounts.filter((a) => a?.isCC && a.cutoffDay))) {
      const color = colorOf.get(card.id)
      const edge = accountEdge(card)
      for (const e of monthDates(card.cutoffDay, card.dueDay, y, m)) events.push({ ...e, card, color, edge })
    }
    events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'due' ? -1 : b.kind === 'due' ? 1 : 0))
    const marks = {}
    for (const e of events) {
      const day = (marks[e.date] ??= { due: [], cutoff: [] })
      day[e.kind].push({
        color: e.color,
        edge: e.edge,
        ring: brandEdge(e.color) ?? e.color,
        label: e.kind === 'due' ? t.payTitle(e.card.name) : t.cutoffEvent(e.card.name),
      })
    }
    return { events, marks }
    // scheme: the edges are measured against the theme's cards
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, month, t, scheme])
}

// Whether the list was left open (the rest of the month's dates open in place)
const EXPANDED_KEY = 'home.cardDatesExpanded'

/** The legend's due date mark: a piece of the composition bar */
export function DueMark({ color, edge, width = 16 }) {
  return <View style={{ width, height: 4, borderRadius: 2, backgroundColor: color, borderWidth: edge ? 1 : 0, borderColor: edge ?? 'transparent' }} />
}

/**
 * Under Resumen's calendar: the month's card dates, each with its card's tile, the date and what
 * it means (what's owed and how much is installments on the card's next due date; when what's
 * bought after a cutoff is paid). A row opens the card in Cartera, as a tapped reminder does.
 * Amounts follow the hide-amounts eye. Nothing when the month has no dates. With more than
 * FIRST_DATES it starts collapsed to the next ones, with a row to see the rest, as the home accounts.
 */
export default function CardDatesList({ events }) {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.cardDates
  const money = useMoneyText()
  const { data: plans = [] } = useAllCardPlans()
  const today = getCurrentDate()
  const [expanded, toggleExpanded] = useRememberedToggle(EXPANDED_KEY)
  const plansOf = useMemo(() => {
    const map = new Map()
    for (const p of plans) map.set(p.accountId, [...(map.get(p.accountId) ?? []), p])
    return map
  }, [plans])

  if (!events.length) return null

  const subtitle = (e) => {
    const card = e.card
    if (e.kind === 'cutoff') return t.cutoffSub(dueForPurchasesAfter(e.date, card.cutoffDay, card.dueDay))
    if (e.date < today) return t.duePassed
    const status = cardInstallments(plansOf.get(card.id) ?? [], card.cutoffDay, card.dueDay, e.statement)
    const installments = status?.due > 0 ? money(status.due) : null
    if (e.date !== nextDueDate(card.cutoffDay, card.dueDay, today)) return t.dueLater(installments)
    const debt = Math.max(0, -Number(card.amount) || 0)
    return debt > 0 ? t.owes(money(debt), installments) : t.noDebt
  }

  // The events are all in the month shown: from today when that's this month, else from the 1st
  const start = events[0].date.slice(0, 7) === today.slice(0, 7) ? today : events[0].date.slice(0, 8) + '01'
  const collapsible = events.length > FIRST_DATES
  const visible = collapsible && !expanded ? firstDates(events, start) : events
  const hiddenCount = events.length - firstDates(events, start).length

  const legendText = { variant: 'caption', color: 'tertiaryLabel' }
  return (
    <View style={{ gap: space.xs, paddingTop: space.l, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <Text variant="footnote" weight="semibold" color="secondaryLabel" accessibilityRole="header" style={{ flex: 1 }}>{t.calendarTitle}</Text>
        {/* Gray: the color already tells the cards apart */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }} accessible accessibilityLabel={`${t.legendDue}, ${t.legendCutoff}`}>
          <DueMark color={colors.tertiaryLabel} width={12} />
          <Text {...legendText}>{t.legendDue}</Text>
          <View style={{ width: 10, height: 10, borderRadius: 4, borderWidth: 1.5, borderColor: colors.tertiaryLabel, marginLeft: space.s }} />
          <Text {...legendText}>{t.legendCutoff}</Text>
        </View>
      </View>
      <Animated.View layout={LinearTransition.duration(260)}>
        {visible.map((e, i) => (
          <Animated.View key={`${e.card.id}-${e.kind}-${e.date}`} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)} layout={LinearTransition.duration(260)}>
            {i > 0 ? <Separator inset={44} /> : null}
            <ListRow
              leading={<AccountTile color={e.color ?? colors.surfaceStrong} size={32} icon={e.card.icon} iconSize={15} ink={accountInk(e.card)} />}
              title={e.kind === 'due' ? t.payTitle(e.card.name) : t.cutoffEvent(e.card.name)}
              subtitle={subtitle(e)}
              subtitleLines={2}
              trailing={<Text variant="footnote" color="secondaryLabel" style={{ fontVariant: ['tabular-nums'] }}>{t.rowDate(e.date)}</Text>}
              onPress={() => router.navigate({ pathname: '/wallet', params: { card: String(e.card.id), at: String(Date.now()) } })}
            />
          </Animated.View>
        ))}
        {collapsible ? (
          <Animated.View layout={LinearTransition.duration(260)}>
            <Separator inset={44} />
            <HapticPressable haptic="selection" pressScale={0.97} onPress={toggleExpanded} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={expanded ? t.showLess : t.showMore(hiddenCount)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48 }}>
                <View style={{ width: 32, alignItems: 'center' }}>
                  <Icon name={expanded ? 'chevron.up' : 'chevron.down'} md={expanded ? 'expand_less' : 'expand_more'} size={15} color={colors.tint} weight="bold" />
                </View>
                <Text variant="subhead" color="tint" weight="medium">
                  {expanded ? t.showLess : t.showMore(hiddenCount)}
                </Text>
              </View>
            </HapticPressable>
          </Animated.View>
        ) : null}
      </Animated.View>
    </View>
  )
}
