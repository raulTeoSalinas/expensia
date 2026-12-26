import { use, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Calendar } from 'react-native-calendars'
import { Stack } from 'expo-router'
import Text from '@components/Text'
import { HapticPressable, Icon, ListRow, Panel, Screen, Separator } from '@components/ui'
import CutoffSheet from '@components/installments/CutoffSheet'
import { useMoneyText } from '@components/installments/PlanCard'
import { CUTOFF_IN_USE, ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts, useAllCardPlans } from '@hooks/queries'
import getCurrentDate from '@utils/getCurrentDay'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import { dueForPurchasesAfter, monthDates, nextDueDate } from '@utils/cardDates'
import { cardInstallments } from '@utils/installments'
import { accountColorMap } from '@theme/colors'
import { space } from '@theme/tokens'

const pad = (n) => String(n).padStart(2, '0')
const shiftMonth = ({ y, m }, offset) => {
  const index = y * 12 + (m - 1) + offset
  return { y: Math.floor(index / 12), m: (index % 12) + 1 }
}

// A day of the month: lime when a card is due, a teal ring on a cutoff, a dot per card under the
// number, and a ring in the label's color on the picked day
function DayCell({ date, info, selected, today, onPress, colors, a11y }) {
  const due = !!info?.due
  const cutoff = !!info?.cutoff
  return (
    <HapticPressable
      haptic="selection"
      pressScale={0.92}
      onPress={() => onPress(date.dateString)}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ selected }}
      style={{
        width: '94%',
        height: 46,
        borderRadius: 12,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        backgroundColor: due ? colors.tintFill : colors.surface,
        borderWidth: cutoff ? 2 : 0,
        borderColor: colors.highlight,
        outlineWidth: selected ? 2 : 0,
        outlineColor: colors.label,
        outlineOffset: 1,
        outlineStyle: 'solid',
      }}
    >
      <Text variant="callout" weight={today ? 'bold' : 'semibold'} style={{ color: due ? colors.onTint : today ? colors.tint : colors.label, fontVariant: ['tabular-nums'] }}>{date.day}</Text>
      <View style={{ flexDirection: 'row', gap: 2, height: 6 }}>
        {(info?.dots ?? []).slice(0, 3).map((c, i) => (
          <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c, borderWidth: due ? 1 : 0, borderColor: colors.onTint }} />
        ))}
      </View>
    </HapticPressable>
  )
}

/**
 * Every credit card's cutoff and due dates on a month: due dates in lime, cutoffs with a teal
 * ring, a dot in each card's color. Below, the month's upcoming dates (a tapped day shows only
 * that day): a due date says what's owed and how much of it is installments; a cutoff, when what's
 * bought after it is paid. Opened from Cartera. A card without dates is listed to set them.
 */
export default function CardCalendarScreen() {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.cardDates
  const money = useMoneyText()
  const { editAccount } = use(ExpensiaContext)
  const { data: accounts = [] } = useAccounts()
  const { data: plans = [] } = useAllCardPlans()
  const today = getCurrentDate()
  const [month, setMonth] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }))
  const [selected, setSelected] = useState(null)
  const [datesFor, setDatesFor] = useState(null)

  const colorOf = useMemo(() => accountColorMap(accounts), [accounts])
  const cards = useMemo(() => sortAccountsByName(accounts.filter((a) => a?.isCC)), [accounts])
  const dated = cards.filter((c) => c.cutoffDay)
  const undated = cards.filter((c) => !c.cutoffDay)
  const plansOf = useMemo(() => {
    const map = new Map()
    for (const p of plans) map.set(p.accountId, [...(map.get(p.accountId) ?? []), p])
    return map
  }, [plans])

  // The month's dates, by card, in order
  const events = useMemo(() => {
    const list = []
    for (const card of dated) {
      for (const e of monthDates(card.cutoffDay, card.dueDay, month.y, month.m)) list.push({ ...e, card })
    }
    return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'due' ? -1 : 1))
  }, [dated, month])

  const byDay = useMemo(() => {
    const map = {}
    for (const e of events) {
      const info = (map[e.date] ??= { due: false, cutoff: false, dots: [] })
      if (e.kind === 'due') info.due = true
      else info.cutoff = true
      const dot = colorOf.get(e.card.id) ?? colors.secondaryLabel
      if (!info.dots.includes(dot)) info.dots.push(dot)
    }
    return map
  }, [events, colorOf, colors])

  // What's still ahead this month; a month already gone lists all its dates instead
  const upcoming = events.filter((e) => e.date >= today)
  const listed = selected ? events.filter((e) => e.date === selected) : upcoming.length ? upcoming : events
  const heading = selected ? t.dayHeading(selected) : upcoming.length ? t.upcoming : t.monthDates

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

  const go = (offset) => {
    setSelected(null)
    setMonth((current) => shiftMonth(current, offset))
  }
  const current = `${month.y}-${pad(month.m)}-01`

  const saveDates = ({ cutoffDay, dueDay }) => {
    const card = datesFor
    setDatesFor(null)
    editAccount(card.id, card.name, card.icon, card.color, { cutoffDay, dueDay }).catch((e) => {
      if (e?.message === CUTOFF_IN_USE) showAlert(strings.installments.cutoffInUse)
    })
  }

  return (
    <Screen>
      <Stack.Screen.Title>{t.calendarTitle}</Stack.Screen.Title>

      {cards.length === 0 ? (
        <Panel>
          <Text variant="body" color="secondaryLabel">{t.noCards}</Text>
        </Panel>
      ) : null}

      {dated.length ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Text variant="title3" weight="semibold" style={{ flex: 1 }} accessibilityRole="header">{t.monthYear(month.y, month.m)}</Text>
            {[
              [-1, 'chevron.left', 'chevron_left', t.prevMonth],
              [1, 'chevron.right', 'chevron_right', t.nextMonth],
            ].map(([offset, icon, md, label]) => (
              <HapticPressable
                key={offset}
                haptic="selection"
                pressScale={0.9}
                onPress={() => go(offset)}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceStrong }}
              >
                <Icon name={icon} md={md} size={14} color={colors.label} weight="semibold" />
              </HapticPressable>
            ))}
          </View>

          <View>
            <View style={{ flexDirection: 'row', marginBottom: space.xs }}>
              {t.weekdaysShort.map((d, i) => (
                <Text key={i} variant="caption" weight="medium" color="tertiaryLabel" style={{ flex: 1, textAlign: 'center' }}>{d}</Text>
              ))}
            </View>
            <Calendar
              key={current}
              current={current}
              firstDay={1}
              hideExtraDays
              hideArrows
              disableMonthChange
              enableSwipeMonths
              onMonthChange={({ year, month: m }) => {
                if (year !== month.y || m !== month.m) {
                  setSelected(null)
                  setMonth({ y: year, m })
                }
              }}
              customHeader={() => null}
              theme={{
                calendarBackground: 'transparent',
                weekVerticalMargin: 3,
                'stylesheet.calendar.main': { container: { paddingLeft: 0, paddingRight: 0 } },
              }}
              dayComponent={({ date }) => {
                const info = byDay[date.dateString]
                const kinds = events.filter((e) => e.date === date.dateString).map((e) => (e.kind === 'due' ? t.payTitle(e.card.name) : t.cutoffEvent(e.card.name)))
                return (
                  <DayCell
                    date={date}
                    info={info}
                    selected={selected === date.dateString}
                    today={date.dateString === today}
                    colors={colors}
                    a11y={[t.dayHeading(date.dateString), ...kinds].join(', ')}
                    onPress={(d) => setSelected((s) => (s === d ? null : d))}
                  />
                )
              }}
            />
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, rowGap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: colors.tintFill }} />
              <Text variant="footnote" color="secondaryLabel">{t.legendDue}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 12, height: 12, borderRadius: 4, borderWidth: 2, borderColor: colors.highlight }} />
              <Text variant="footnote" color="secondaryLabel">{t.legendCutoff}</Text>
            </View>
            {dated.map((card) => (
              <View key={card.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colorOf.get(card.id) ?? colors.secondaryLabel }} />
                <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>{card.name}</Text>
              </View>
            ))}
          </View>

          <View style={{ gap: space.xs }}>
            <Text variant="footnote" color="secondaryLabel" accessibilityRole="header">{heading}</Text>
            {listed.length === 0 ? (
              <Text variant="subhead" color="tertiaryLabel" style={{ paddingVertical: space.m }}>{t.nothingThatDay}</Text>
            ) : (
              listed.map((e, i) => (
                <View key={`${e.card.id}-${e.kind}-${e.date}`}>
                  {i > 0 ? <Separator inset={58} /> : null}
                  <HapticPressable
                    haptic="selection"
                    pressScale={0.98}
                    onPress={() => setSelected(e.date)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}
                  >
                    <View style={{ width: 42, alignItems: 'center' }}>
                      <Text variant="caption" color="secondaryLabel">{t.listWeekday(e.date)}</Text>
                      <Text variant="title3" weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>{Number(e.date.slice(8, 10))}</Text>
                    </View>
                    <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colorOf.get(e.card.id) ?? colors.secondaryLabel }} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="body" weight="medium" numberOfLines={1}>{e.kind === 'due' ? t.payTitle(e.card.name) : t.cutoffEvent(e.card.name)}</Text>
                      <Text variant="footnote" color="secondaryLabel">{subtitle(e)}</Text>
                    </View>
                  </HapticPressable>
                </View>
              ))
            )}
          </View>
        </>
      ) : cards.length ? (
        <Panel>
          <Text variant="body" color="secondaryLabel">{t.noCardDates}</Text>
        </Panel>
      ) : null}

      {undated.length ? (
        <Panel gap={0} padding={0} style={{ paddingHorizontal: space.xl }}>
          {undated.map((card, i) => (
            <View key={card.id}>
              {i > 0 ? <Separator /> : null}
              <ListRow
                leading={<View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colorOf.get(card.id) ?? colors.secondaryLabel }} />}
                title={t.setDates(card.name)}
                chevron
                onPress={() => {
                  haptics.light()
                  setDatesFor(card)
                }}
              />
            </View>
          ))}
        </Panel>
      ) : null}

      <CutoffSheet
        visible={!!datesFor}
        onClose={() => setDatesFor(null)}
        cardName={datesFor?.name ?? ''}
        cutoffDay={datesFor?.cutoffDay ?? null}
        dueDay={datesFor?.dueDay ?? null}
        saveLabel={strings.installments.saveDays}
        onSave={saveDates}
      />
    </Screen>
  )
}
