import { use, useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router, Stack } from 'expo-router'
import Text from '@components/Text'
import SyncStatusIcon from '@components/SyncStatusIcon'
import { Card, HapticPressable, Icon, MappedIcon, Money, MoneyHero, Screen, SectionHeader } from '@components/ui'
import MonthCalendar from '@components/summary/MonthCalendar'
import MonthPickerSheet from '@components/summary/MonthPickerSheet'
import CategoryBreakdown from '@components/summary/CategoryBreakdown'
import { ExpensiaContext } from '@context/expensiaContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useAccounts, useCalendarDots, useMonthCategoryBreakdown, useMonthSummary } from '@hooks/queries'
import { calendarEN, calendarES } from '@utils/calendarSettings'
import getCurrentDate from '@utils/getCurrentDay'
import haptics from '@utils/haptics'
import { accountColorMap, colors } from '@theme/colors'
import { radius, space } from '@theme/tokens'

// Home shows the accounts that matter most; the rest expand in place (choice is remembered)
const TOP_ACCOUNTS = 4
const EXPANDED_KEY = 'home.accountsExpanded'
const byWeight = (a, b) => Math.abs(b.amount) - Math.abs(a.amount)
// Credit cards go last, like the original home list
const byType = (a, b) => (a.isCC === b.isCC ? 0 : a.isCC ? 1 : -1)

function useRememberedToggle(key) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((v) => v === '1' && setOn(true))
      .catch(() => {})
  }, [key])
  const toggle = () =>
    setOn((prev) => {
      AsyncStorage.setItem(key, prev ? '0' : '1').catch(() => {})
      return !prev
    })
  return [on, toggle]
}

function AccountRow({ account, color }) {
  const negative = account.amount < 0
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 46 }}>
      <View style={{ width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: color }}>
        <MappedIcon name={account.icon} size={16} color={colors.onTint} />
      </View>
      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
        {account.name}
      </Text>
      <SyncStatusIcon syncStatus={account.syncStatus} />
      <Money amount={account.amount} variant="amountS" style={{ fontSize: 16 }} color={negative ? colors.expense : colors.label} />
    </View>
  )
}

/** Where the liquid money sits: one slice per funded account, in that account's color. */
function CompositionBar({ accounts, colorOf }) {
  // What adds up to the total: balances on the left, then what's owed (cards and overdrawn
  // accounts) after a wider gap, each segment sized by its absolute amount.
  const assets = accounts.filter((a) => a.amount >= 0.005)
  const owed = accounts.filter((a) => a.amount <= -0.005)
  if (assets.length + owed.length === 0) return null
  const segment = (a) => (
    <Animated.View key={a.id} layout={LinearTransition.duration(260)} style={{ flex: Math.abs(a.amount), borderRadius: 3, backgroundColor: colorOf.get(a.id) }} />
  )
  const group = (list) => (
    <Animated.View layout={LinearTransition.duration(260)} style={{ flex: list.reduce((s, a) => s + Math.abs(a.amount), 0), flexDirection: 'row', gap: 3 }}>
      {list.map(segment)}
    </Animated.View>
  )
  return (
    <Animated.View layout={LinearTransition.duration(260)} style={{ flexDirection: 'row', gap: space.s, height: 8 }}>
      {assets.length ? group(assets) : null}
      {owed.length ? group(owed) : null}
    </Animated.View>
  )
}

/** Net liquidity, a split bar of where it sits, the main accounts, then liquid vs card debt. */
function HeroCard({ accounts, strings }) {
  const liquid = accounts.filter((a) => !a.isCC).reduce((s, a) => s + a.amount, 0)
  const debt = accounts.filter((a) => a.isCC).reduce((s, a) => s + a.amount, 0)
  const net = liquid + debt
  const [expanded, toggleExpanded] = useRememberedToggle(EXPANDED_KEY)
  const colorOf = accountColorMap(accounts)

  // $0 accounts never show on the home card (they're still in Cartera)
  const funded = accounts.filter((a) => Math.abs(a.amount) >= 0.005)
  const top = new Set(
    [...funded]
      .sort(byWeight)
      .slice(0, TOP_ACCOUNTS)
      .map((a) => a.id)
  )
  const visible = funded.filter((a) => expanded || top.has(a.id)).sort(byType)
  const hiddenCount = funded.length - TOP_ACCOUNTS

  return (
    <HapticPressable haptic="light" pressScale={0.985} onPress={() => router.navigate('/wallet')}>
      <Card padding={space.xl} radius={radius.xxl} style={{ gap: space.m, paddingBottom: space.l }}>
        <View style={{ gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="subhead" color="secondaryLabel">
              {strings.mainScreen.netLabel}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text variant="subhead" color="tint" weight="medium">
                {strings.mainScreen.seeAll}
              </Text>
              <Icon name="chevron.right" md="chevron_right" size={11} color={colors.tint} weight="bold" />
            </View>
          </View>
          <MoneyHero amount={net} size={40} />
        </View>

        <CompositionBar accounts={accounts} colorOf={colorOf} />

        <Animated.View layout={LinearTransition.duration(260)}>
          {visible.map((a) => (
            <Animated.View key={a.id} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)} layout={LinearTransition.duration(260)}>
              <AccountRow account={a} color={colorOf.get(a.id)} />
            </Animated.View>
          ))}
          {hiddenCount > 0 ? (
            <Animated.View layout={LinearTransition.duration(260)}>
              <HapticPressable haptic="selection" pressScale={0.97} onPress={toggleExpanded} hitSlop={6}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44 }}>
                  <View style={{ width: 32, alignItems: 'center' }}>
                    <Icon name={expanded ? 'chevron.up' : 'ellipsis'} md={expanded ? 'expand_less' : 'more_horiz'} size={15} color={colors.tint} weight="bold" />
                  </View>
                  <Text variant="subhead" color="tint" weight="medium">
                    {expanded ? strings.mainScreen.showFewerAccounts : strings.mainScreen.showAllAccounts(funded.length)}
                  </Text>
                </View>
              </HapticPressable>
            </Animated.View>
          ) : null}
        </Animated.View>

        <Animated.View
          layout={LinearTransition.duration(260)}
          style={{ flexDirection: 'row', gap: space.xl, paddingTop: space.m, borderTopWidth: 0.5, borderTopColor: colors.separator }}
        >
          <View style={{ gap: 2 }}>
            <Text variant="caption" color="secondaryLabel">
              {strings.mainScreen.liquidLabel}
            </Text>
            <Money amount={liquid} variant="amountS" style={{ fontSize: 16 }} />
          </View>
          {debt < 0 ? (
            <View style={{ gap: 2 }}>
              <Text variant="caption" color="secondaryLabel">
                {strings.mainScreen.debtLabel}
              </Text>
              <Money amount={-Math.abs(debt)} variant="amountS" style={{ fontSize: 16 }} color={colors.expense} />
            </View>
          ) : null}
        </Animated.View>
      </Card>
    </HapticPressable>
  )
}

function TotalLabel({ color, label }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 8, height: 8, borderRadius: 2.5, backgroundColor: color }} />
      <Text variant="footnote" color="secondaryLabel">
        {label}
      </Text>
    </View>
  )
}

/** 'YYYY-MM' of the month before. */
const previousMonth = (month) => {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/**
 * Change against the previous month, e.g. "↓ 12% vs. junio". Green when it went the good way
 * (more income, less spending), coral otherwise. Hidden when last month had nothing to compare.
 */
function MonthDelta({ current, previous, goodWhenUp, prevName }) {
  if (!(previous > 0)) return null
  const pct = Math.round(((current - previous) / previous) * 100)
  const up = pct > 0
  const color = pct === 0 ? colors.tertiaryLabel : up === goodWhenUp ? colors.income : colors.expense
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {pct !== 0 ? (
        <Icon name={up ? 'arrow.up.right' : 'arrow.down.right'} md={up ? 'trending_up' : 'trending_down'} size={10} color={color} weight="bold" />
      ) : null}
      <Text variant="caption" numberOfLines={1} style={{ color, fontVariant: ['tabular-nums'] }}>
        {Math.abs(pct)}% vs. {prevName}
      </Text>
    </View>
  )
}

/** Income and expenses for the month, one split bar between them, and the balance said in words. */
function MonthTotals({ summary, previous, prevName, strings }) {
  const t = strings.mainScreen
  const { income, expenses } = summary
  const balance = income - expenses
  const total = income + expenses
  const empty = total <= 0

  return (
    <Card padding={space.xl} radius={radius.xxl} style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', gap: space.l }}>
        <View style={{ flex: 1, gap: space.xs }}>
          <TotalLabel color={colors.income} label={t.incomeShort} />
          <Money amount={income} variant="amountL" style={{ fontSize: 24 }} />
          {empty ? null : <MonthDelta current={income} previous={previous?.income} goodWhenUp prevName={prevName} />}
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <TotalLabel color={colors.expense} label={t.expensesShort} />
          <Money amount={expenses} variant="amountL" style={{ fontSize: 24 }} />
          {empty ? null : <MonthDelta current={expenses} previous={previous?.expenses} goodWhenUp={false} prevName={prevName} />}
        </View>
      </View>

      <View style={{ flexDirection: 'row', height: 12, gap: 3 }}>
        {empty ? (
          <View style={{ flex: 1, borderRadius: 4, backgroundColor: colors.surfaceStrong }} />
        ) : (
          <>
            {income > 0 ? <Animated.View layout={LinearTransition.duration(300)} style={{ flex: income, borderRadius: 4, backgroundColor: colors.income }} /> : null}
            {expenses > 0 ? <Animated.View layout={LinearTransition.duration(300)} style={{ flex: expenses, borderRadius: 4, backgroundColor: colors.expense }} /> : null}
          </>
        )}
      </View>

      {empty ? (
        <Text variant="subhead" color="secondaryLabel">
          {t.emptyMonth}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' }}>
          <Text variant="body" color="secondaryLabel">
            {balance < 0 ? t.deficitPrefix : t.surplusPrefix}
          </Text>
          <Money amount={Math.abs(balance)} variant="amount" color={balance < 0 ? colors.expense : colors.income} />
          <Text variant="body" color="secondaryLabel">
            {balance < 0 ? t.deficitSuffix : t.surplusSuffix}
          </Text>
        </View>
      )}
    </Card>
  )
}

const MainScreen = () => {
  const { user, togglePrivacy } = use(ExpensiaContext)
  const strings = useTranslation()
  const lang = useLanguage()
  const calendarLocale = lang === 'en' ? calendarEN : calendarES

  const [month, setMonth] = useState(getCurrentDate().slice(0, 7))
  const [pickerVisible, setPickerVisible] = useState(false)

  const { data: accounts = [] } = useAccounts()
  const { data: summary = { income: 0, expenses: 0 } } = useMonthSummary(month)
  // A month in progress is compared against the same days of the month before (1st to today),
  // so the comparison isn't skewed by the days that haven't happened yet.
  const today = getCurrentDate()
  const throughDay = month === today.slice(0, 7) ? Number(today.slice(8)) : undefined
  const prevMonth = previousMonth(month)
  const { data: prevSummary } = useMonthSummary(prevMonth, throughDay)
  const prevIndex = Number(prevMonth.slice(5)) - 1
  const prevMonthName = (() => {
    if (!throughDay) {
      const name = calendarLocale.monthNames[prevIndex]
      return lang === 'en' ? name : name.toLowerCase()
    }
    const lastDay = Math.min(throughDay, new Date(Number(prevMonth.slice(0, 4)), prevIndex + 1, 0).getDate())
    const short = calendarLocale.monthNamesShort[prevIndex]
    return lang === 'en' ? `${short} 1–${lastDay}` : `1–${lastDay} ${short.toLowerCase()}`
  })()
  const { data: markedDates = {} } = useCalendarDots(month)
  const { data: breakdown = { typeI: {}, typeE: {} } } = useMonthCategoryBreakdown(month)

  const firstName = (user?.name ?? '').split(' ')[0]

  return (
    <Screen contentStyle={{ gap: space.xxl }}>
      <Stack.Screen.Title large>{`${strings.mainScreen.headerDarkTxt.trim()} ${firstName}`}</Stack.Screen.Title>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={user?.isPrivacyEnabled ? 'eye.slash' : 'eye'}
          accessibilityLabel={strings.mainScreen.privacy}
          onPress={() => {
            haptics.selection()
            togglePrivacy()
          }}
        />
        <Stack.Toolbar.Button
          icon="plus"
          variant="prominent"
          tintColor={colors.tint}
          accessibilityLabel={strings.mainScreen.addTransaction}
          onPress={() => {
            haptics.medium()
            router.push('/new-transaction')
          }}
        />
      </Stack.Toolbar>

      {accounts.length > 0 ? <HeroCard accounts={accounts} strings={strings} /> : null}

      <View style={{ gap: space.m }}>
        <SectionHeader title={strings.mainScreen.monthTitle} />
        <MonthTotals summary={summary} previous={prevSummary} prevName={prevMonthName} strings={strings} />
        <MonthCalendar
          month={month}
          markedDates={markedDates}
          monthNames={calendarLocale.monthNames}
          dayNamesShort={calendarLocale.dayNamesShort}
          onMonthChange={setMonth}
          onTitlePress={() => setPickerVisible(true)}
          onDayPress={(date) => router.push(`/day/${date}`)}
        />
      </View>

      {Object.keys(breakdown.typeE).length + Object.keys(breakdown.typeI).length > 0 ? (
        <View style={{ gap: space.m }}>
          <SectionHeader title={strings.mainScreen.categoriesTitle} />
          <CategoryBreakdown key={month} breakdown={breakdown} month={month} />
        </View>
      ) : null}

      <MonthPickerSheet
        visible={pickerVisible}
        month={month}
        monthNames={calendarLocale.monthNames}
        onClose={() => setPickerVisible(false)}
        onConfirm={(m) => {
          setMonth(m)
          setPickerVisible(false)
        }}
      />
    </Screen>
  )
}

export default MainScreen
