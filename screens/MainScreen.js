import { use, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { router, Stack } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import Text from '@components/Text'
import SettingsButton from '@components/SettingsButton'
import { useHeaderNewTransaction } from '@components/NewTransactionButton'
import { LogoMark } from '@components/Wordmark'
import SyncStatusIcon from '@components/SyncStatusIcon'
import { Columns, Figure, HapticPressable, Icon, Kicker, Money, MoneyHero, Panel, Screen } from '@components/ui'
import { useWindowLayout } from '@hooks/useWindowLayout'
import MonthCalendar from '@components/summary/MonthCalendar'
import CardDatesList, { useMonthCardDates } from '@components/summary/CardDates'
import MonthPickerSheet from '@components/summary/MonthPickerSheet'
import CategoryBreakdown from '@components/summary/CategoryBreakdown'
import PendingPaymentsNotice from '@components/summary/PendingPaymentsNotice'
import UncategorizedNotice from '@components/summary/UncategorizedNotice'
import BackupNotice from '@components/summary/BackupNotice'
import GuestNotice from '@components/summary/GuestNotice'
import TenthExpenseNotice from '@components/summary/TenthExpenseNotice'
import { McpNewCard } from '@components/McpNotices'
import ProEndingNotice from '@components/summary/ProEndingNotice'
import { ExpensiaContext } from '@context/expensiaContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useAccounts, useCalendarDots, useMonthCategoryBreakdown, useMonthSummary } from '@hooks/queries'
import useSyncing from '@hooks/useSyncing'
import useProNudges from '@hooks/useProNudges'
import useRememberedToggle from '@hooks/useRememberedToggle'
import { calendarEN, calendarES } from '@utils/calendarSettings'
import getCurrentDate from '@utils/getCurrentDay'
import haptics from '@utils/haptics'
import { accountColorMap, accountEdge, accountInk, colors } from '@theme/colors'
import AccountTile from '@components/AccountTile'
import { useColors } from '@context/themeContext'
import { space } from '@theme/tokens'
import { useToolbarIcon } from '@utils/toolbarIcon'

// Home shows the accounts that matter most; the rest expand in place (choice is remembered)
const TOP_ACCOUNTS = 4
const EXPANDED_KEY = 'home.accountsExpanded'
const byWeight = (a, b) => Math.abs(b.amount) - Math.abs(a.amount)
// Credit cards go last, like the original home list
const byType = (a, b) => (a.isCC === b.isCC ? 0 : a.isCC ? 1 : -1)

// Built per render so the separator follows the current theme
const hairline = () => ({ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator })

function AccountRow({ account, color }) {
  const colors = useColors()
  const negative = account.amount < 0
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56 }, hairline()]}>
      <AccountTile icon={account.icon} color={color} size={30} iconSize={16} ink={accountInk(account)} />
      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
        {account.name}
      </Text>
      <SyncStatusIcon syncStatus={account.syncStatus} />
      <Money amount={account.amount} variant="amountS" style={{ fontSize: 16 }} color={negative ? colors.expense : colors.label} />
    </View>
  )
}

// The liquidity bar's two strokes, also drawn as the key of the figures under it (Liquidez, Deuda)
const HAVE_HEIGHT = 8
// 4 and not 3: a logo segment's 1 pt accent edge would leave a 1 pt fill, and its color would be lost
const OWE_HEIGHT = 4
const HAVE_KEY = { width: 14, height: HAVE_HEIGHT }
const OWE_KEY = { width: 14, height: OWE_HEIGHT }

/**
 * Where the liquid money sits: one slice per funded account, in that account's color. What you
 * have (balances) is a thick stroke; what you owe (cards and overdrawn accounts) a thin one after a
 * minus sign, so the bar reads as a subtraction. The debt is told apart by shape only: the fill
 * and the outline (a logo's accent edge) are the account's, as everywhere else, and a Nu card
 * looks like a Nu account in everything but thickness.
 */
function CompositionBar({ accounts, colorOf }) {
  const assets = accounts.filter((a) => a.amount >= 0.005)
  const owed = accounts.filter((a) => a.amount <= -0.005)
  if (assets.length + owed.length === 0) return null
  const segment = (a) => {
    // A bank's brand color that sinks into the card (black on dark, pale yellow on light) gets an outline
    const edge = accountEdge(a)
    return (
      <Animated.View
        key={a.id}
        layout={LinearTransition.duration(260)}
        style={{ flex: Math.abs(a.amount), borderRadius: 3, backgroundColor: colorOf.get(a.id), borderWidth: edge ? 1 : 0, borderColor: edge ?? 'transparent' }}
      />
    )
  }
  const group = (list, height) => (
    <Animated.View
      layout={LinearTransition.duration(260)}
      style={{ flex: list.reduce((s, a) => s + Math.abs(a.amount), 0), height, flexDirection: 'row', gap: 3 }}
    >
      {list.map(segment)}
    </Animated.View>
  )
  return (
    <Animated.View layout={LinearTransition.duration(260)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: HAVE_HEIGHT }}>
      {assets.length ? group(assets, HAVE_HEIGHT) : null}
      {assets.length && owed.length ? (
        // Taller than the bar: it overflows the 8 pt row on both sides instead of making it taller
        <Animated.View layout={LinearTransition.duration(260)} style={{ height: HAVE_HEIGHT, justifyContent: 'center' }}>
          <Text variant="footnote" color="tertiaryLabel" weight="bold" style={{ lineHeight: 16, marginVertical: -4 }}>
            −
          </Text>
        </Animated.View>
      ) : null}
      {owed.length ? group(owed, OWE_HEIGHT) : null}
    </Animated.View>
  )
}

/** Net liquidity set large, a split bar of where it sits, the main accounts, then liquid vs card debt. */
function HeroSection({ accounts, strings }) {
  const colors = useColors()
  const liquid = accounts.filter((a) => !a.isCC).reduce((s, a) => s + a.amount, 0)
  const debt = accounts.filter((a) => a.isCC).reduce((s, a) => s + a.amount, 0)
  const net = liquid + debt
  const [expanded, toggleExpanded] = useRememberedToggle(EXPANDED_KEY)
  const colorOf = accountColorMap(accounts)
  const openWallet = () => router.navigate('/wallet')

  // $0 accounts never show on the home list (they're still in Cartera)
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
    <Panel>
      <View style={{ gap: space.s }}>
        <Kicker label={strings.mainScreen.netLabel} action={strings.mainScreen.seeAll} onAction={openWallet} />
        <HapticPressable haptic="light" pressScale={0.985} onPress={openWallet} accessibilityRole="button">
          <MoneyHero amount={net} size={52} color={net < 0 ? colors.expense : colors.label} />
        </HapticPressable>
      </View>

      <CompositionBar accounts={accounts} colorOf={colorOf} />

      <Animated.View layout={LinearTransition.duration(260)}>
        {visible.map((a) => (
          <Animated.View key={a.id} entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)} layout={LinearTransition.duration(260)}>
            <HapticPressable haptic="light" pressScale={0.985} onPress={openWallet}>
              <AccountRow account={a} color={colorOf.get(a.id)} />
            </HapticPressable>
          </Animated.View>
        ))}
        {hiddenCount > 0 ? (
          <Animated.View layout={LinearTransition.duration(260)}>
            <HapticPressable haptic="selection" pressScale={0.97} onPress={toggleExpanded} hitSlop={6}>
              <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48 }, hairline()]}>
                <View style={{ width: 30, alignItems: 'center' }}>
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

      <Animated.View layout={LinearTransition.duration(260)} style={[{ flexDirection: 'row', gap: space.xl, paddingTop: space.l }, hairline()]}>
        <Figure label={strings.mainScreen.liquidLabel} dot={colors.secondaryLabel} dotSize={HAVE_KEY}>
          <Money amount={liquid} variant="amountL" style={{ fontSize: 22 }} />
        </Figure>
        {debt < 0 ? (
          <Figure label={strings.mainScreen.debtLabel} dot={colors.secondaryLabel} dotSize={OWE_KEY}>
            <Money amount={-Math.abs(debt)} variant="amountL" style={{ fontSize: 22 }} color={colors.expense} />
          </Figure>
        ) : null}
      </Animated.View>
    </Panel>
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
  const colors = useColors()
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
  const colors = useColors()
  const t = strings.mainScreen
  const { income, expenses } = summary
  const balance = income - expenses
  const total = income + expenses
  const empty = total <= 0

  return (
    <View style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', gap: space.xl }}>
        <Figure label={t.incomeShort} dot={colors.incomeFill}>
          <Money amount={income} variant="amountL" style={{ fontSize: 30 }} />
          {empty ? null : <MonthDelta current={income} previous={previous?.income} goodWhenUp prevName={prevName} />}
        </Figure>
        <Figure label={t.expensesShort} dot={colors.expenseFill}>
          <Money amount={expenses} variant="amountL" style={{ fontSize: 30 }} />
          {empty ? null : <MonthDelta current={expenses} previous={previous?.expenses} goodWhenUp={false} prevName={prevName} />}
        </Figure>
      </View>

      <View style={{ flexDirection: 'row', height: 6, gap: 3 }}>
        {empty ? (
          <View style={{ flex: 1, borderRadius: 3, backgroundColor: colors.surfaceStrong }} />
        ) : (
          <>
            {income > 0 ? <Animated.View layout={LinearTransition.duration(300)} style={{ flex: income, borderRadius: 3, backgroundColor: colors.incomeFill }} /> : null}
            {expenses > 0 ? <Animated.View layout={LinearTransition.duration(300)} style={{ flex: expenses, borderRadius: 3, backgroundColor: colors.expenseFill }} /> : null}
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
    </View>
  )
}

const MainScreen = () => {
  const tbIcon = useToolbarIcon()
  const scrollRef = useRef(null)
  const headerHeight = useHeaderHeight()
  const { user, togglePrivacy } = use(ExpensiaContext)
  const strings = useTranslation()
  const newTransaction = useHeaderNewTransaction()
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
  const cardDates = useMonthCardDates(month)
  const { data: breakdown = { typeI: {}, typeE: {} } } = useMonthCategoryBreakdown(month)

  const firstName = (user?.name ?? '').split(' ')[0]
  const syncing = useSyncing()
  const colors = useColors()
  // Had Pro and lost it: the paywall now and then as the app opens (every 3 days at most)
  // The Pro modals that come up by themselves (billing, lapsed, Guarda tu cuenta, invitation)
  useProNudges()
  const { columns } = useWindowLayout()

  // Resumen's three blocks: one after the other on a phone, in two columns on a wide window
  const hero = accounts.length > 0 ? <HeroSection accounts={accounts} strings={strings} /> : null
  const monthPanel = (
    <Panel gap={space.xl}>
      <Kicker
        label={month === today.slice(0, 7) ? strings.mainScreen.monthTitle : `${calendarLocale.monthNames[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`}
      />
      <MonthTotals summary={summary} previous={prevSummary} prevName={prevMonthName} strings={strings} />
      <MonthCalendar
        month={month}
        markedDates={markedDates}
        cardMarks={cardDates.marks}
        monthNames={calendarLocale.monthNames}
        dayNamesShort={calendarLocale.dayNamesShort}
        onMonthChange={setMonth}
        onTitlePress={() => setPickerVisible(true)}
        onDayPress={(date) => router.push(`/day/${date}`)}
      />
      {/* The credit cards' cutoff and due dates this month, marked above in their colors */}
      <CardDatesList events={cardDates.events} />
    </Panel>
  )
  const categories =
    Object.keys(breakdown.typeE).length + Object.keys(breakdown.typeI).length > 0 ? (
      <Panel>
        <Kicker label={strings.mainScreen.categoriesTitle} />
        <CategoryBreakdown key={month} breakdown={breakdown} month={month} />
      </Panel>
    ) : null

  return (
    // The top of this screen sits at offset -headerHeight (iOS insets the content under the bar),
    // and React Native's scrollTo stops at 0 unless scrollToOverflowEnabled is set.
    <Screen ref={scrollRef} scrollToOverflowEnabled wide contentStyle={{ gap: space.l }}>
      {/* The Expensia mark sits in the middle of the bar, between Settings and the privacy eye,
          and like a tap on an iOS bar it scrolls back to the top. iOS hides the bar's center
          while a native large title shows, so the greeting is drawn in the content instead. */}
      <Stack.Screen
        options={{
          headerLargeTitleEnabled: false,
          title: '',
          // Android starts a bar's title at the left; iOS already centers it
          headerTitleAlign: 'center',
          headerTitle: () => (
            <HapticPressable
              haptic="light"
              pressScale={0.9}
              hitSlop={10}
              onPress={() => scrollRef.current?.scrollTo({ y: -headerHeight, animated: true })}
              accessibilityRole="button"
              accessibilityLabel={strings.mainScreen.scrollToTop}
            >
              <LogoMark size={28} />
            </HapticPressable>
          ),
        }}
      />
      <SettingsButton />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={user?.isPrivacyEnabled ? tbIcon('eye.slash', 'visibility_off') : tbIcon('eye', 'visibility')}
          accessibilityLabel={strings.mainScreen.privacy}
          onPress={() => {
            haptics.selection()
            togglePrivacy()
          }}
        />
        {newTransaction}
      </Stack.Toolbar>

      <Text variant="largeTitle" accessibilityRole="header" style={{ fontSize: 34, letterSpacing: -0.4 }}>
        {`${strings.mainScreen.headerDarkTxt.trim()} ${firstName}`}
      </Text>

      {/* A sync in the background (after signing in it can take a while with a lot of data):
          the screen stays usable and fills in when it ends */}
      {syncing ? (
        <Animated.View
          entering={FadeIn}
          exiting={FadeOut}
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: -space.s }}
        >
          <ActivityIndicator size="small" color={colors.secondaryLabel} />
          <Text variant="footnote" color="secondaryLabel">
            {strings.mainScreen.syncing}
          </Text>
        </Animated.View>
      ) : null}

      {/* Expensia in Claude and ChatGPT: "Nuevo", until closed or connected (behind its switch) */}
      <McpNewCard />

      {/* Signed in without Pro: where the data is, and the way back to the backup */}
      <BackupNotice />
      <GuestNotice />
      <TenthExpenseNotice />

      {/* A plan that won't renew, in its last 3 days */}
      <ProEndingNotice />

      {/* Apple Pay payments that came in without an account or a category */}
      <PendingPaymentsNotice />

      {/* This month's movements with no category, and the way to categorize them */}
      <UncategorizedNotice />

      {/* On a wide window (an iPad, an open Duo) the money on one side and the month on the other;
          on a phone, one after the other as always */}
      {columns > 1 ? (
        <Columns
          left={
            <>
              {hero}
              {categories}
            </>
          }
          right={monthPanel}
        />
      ) : (
        <>
          {hero}
          {monthPanel}
          {categories}
        </>
      )}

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
