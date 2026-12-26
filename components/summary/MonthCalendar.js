import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Text from '@components/Text'
import { GlassIconButton, HapticPressable, Icon } from '@components/ui'
import getCurrentDate from '@utils/getCurrentDay'
import haptics from '@utils/haptics'
import { useColors } from '@context/themeContext'
import { DueMark } from '@components/summary/CardDates'
import { radius, space } from '@theme/tokens'

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function buildWeeks(month) {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1).getDay() // 0 = Sunday
  const days = new Date(y, m, 0).getDate()
  const cells = []
  for (let i = 0; i < first; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`)
  while (cells.length % 7) cells.push(null)
  const weeks = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/**
 * Glass month calendar with income/expense dots. Swipe horizontally or use the
 * chevrons to change month; tap the title to jump to any month.
 * `cardMarks` (components/summary/CardDates): the credit cards' dates by day, in each card's color:
 * a due date is a piece of bar under the dots (one per card), a cutoff a ring around the day (the
 * first card's; it takes the place of today's neutral ring).
 */
export default function MonthCalendar({ month, markedDates = {}, cardMarks = {}, monthNames, dayNamesShort, onDayPress, onMonthChange, onTitlePress }) {
  const colors = useColors()
  const weeks = useMemo(() => buildWeeks(month), [month])
  const today = getCurrentDate()
  const [y, m] = month.split('-').map(Number)

  const change = (delta) => {
    haptics.selection()
    onMonthChange(shiftMonth(month, delta))
  }

  const swipe = usePanGesture({
    activeOffsetX: [-24, 24],
    failOffsetY: [-12, 12],
    runOnJS: true,
    onDeactivate: (e) => {
      if (Math.abs(e.translationX) < 50) return
      change(e.translationX < 0 ? 1 : -1)
    },
  })

  return (
    <GestureDetector gesture={swipe}>
      <View style={{ gap: space.m, paddingTop: space.l, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HapticPressable onPress={onTitlePress} haptic="selection" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} hitSlop={8}>
            <Text variant="title3">
              {monthNames[m - 1]} <Text variant="title3" color="secondaryLabel">{y}</Text>
            </Text>
            <Icon name="chevron.down" md="expand_more" size={13} color={colors.tint} weight="bold" />
          </HapticPressable>
          <View style={{ flexDirection: 'row', gap: space.s }}>
            <GlassIconButton icon="chevron.left" md="chevron_left" size={34} onPress={() => change(-1)} haptic="none" accessibilityLabel="Previous month" />
            <GlassIconButton icon="chevron.right" md="chevron_right" size={34} onPress={() => change(1)} haptic="none" accessibilityLabel="Next month" />
          </View>
        </View>

        <View style={{ flexDirection: 'row' }}>
          {dayNamesShort.map((d) => (
            <Text key={d} variant="caption2" color="tertiaryLabel" style={{ flex: 1, textAlign: 'center', textTransform: 'uppercase' }}>
              {d.slice(0, 3)}
            </Text>
          ))}
        </View>

        <View style={{ gap: 4 }}>
          {weeks.map((week, wi) => (
            <View key={wi} style={{ flexDirection: 'row' }}>
              {week.map((date, di) => {
                if (!date) return <View key={di} style={{ flex: 1, height: 44 }} />
                const dots = markedDates[date]?.dots ?? []
                const hasIncome = dots.some((d) => d.key === 'income')
                const hasExpense = dots.some((d) => d.key === 'expense')
                const isToday = date === today
                const cards = cardMarks[date]
                const dues = cards?.due ?? []
                const ring = cards?.cutoff?.[0]
                return (
                  <HapticPressable
                    key={date}
                    onPress={() => onDayPress(date)}
                    haptic="light"
                    pressScale={0.88}
                    style={{ flex: 1, alignItems: 'center' }}
                    accessibilityLabel={cards ? [date, ...dues.map((d) => d.label), ...cards.cutoff.map((c) => c.label)].join(', ') : date}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 44,
                        borderRadius: radius.m,
                        borderCurve: 'continuous',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 3,
                        // Today gets a neutral ring, not a fill: lime means income, and its
                        // income/expense dots keep their own colors. A card's cutoff rings the
                        // day in the card's color instead (a legible shade if it sinks in).
                        borderWidth: 1.5,
                        borderColor: ring ? ring.ring : isToday ? colors.label : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: isToday ? '700' : '500',
                          fontVariant: ['tabular-nums'],
                          color: isToday || dots.length || cards ? colors.label : colors.secondaryLabel,
                        }}
                      >
                        {Number(date.slice(8))}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 3, height: 5 }}>
                        {hasIncome && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.incomeFill }} />}
                        {hasExpense && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.expenseFill }} />}
                      </View>
                      {dues.length ? (
                        // Pinned to the cell's foot so the number stays level with the other days
                        <View style={{ position: 'absolute', bottom: 3, flexDirection: 'row', gap: 2 }}>
                          {dues.map((d, i) => <DueMark key={i} color={d.color} edge={d.edge} width={dues.length > 2 ? 10 : dues.length > 1 ? 14 : 16} />)}
                        </View>
                      ) : null}
                    </View>
                  </HapticPressable>
                )
              })}
            </View>
          ))}
        </View>
      </View>
    </GestureDetector>
  )
}
