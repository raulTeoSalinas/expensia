import { Platform, ScrollView, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import TransactionCard, { useAccountBadges } from '@components/TransactionCard'
import { isUncountedCategory } from '@utils/category'
import { Figure, GlassIconButton, Icon, Money, Panel } from '@components/ui'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useDayTransactions } from '@hooks/queries'
import { formatDayHeader } from '@utils/dates'
import { useColors } from '@context/themeContext'
import { space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

// The day opens as a native form sheet, so on iOS its rows sit on the system's sheet material, not
// on the app's background. The account badges' ring takes the rows' color there, matched on screen.
const SHEET_CARD = { light: '#f7f8f8', dark: '#2d3a3e' }

function positionOf(index, length) {
  if (length === 1) return 'single'
  if (index === 0) return 'first'
  if (index === length - 1) return 'last'
  return 'middle'
}

const DayTransactionScreen = () => {
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const colors = useColors()
  const { date } = useLocalSearchParams()
  const strings = useTranslation()
  const lang = useLanguage()
  const { data: transactions = [] } = useDayTransactions(date)
  const accountBadge = useAccountBadges()

  // Transfers, card payments and balance adjustments are neither income nor expense (as in the month summary)
  const counted = transactions.filter((t) => !isUncountedCategory(t.globalCategoryId))
  const income = counted.filter((t) => t.type === 'i').reduce((s, t) => s + Math.abs(t.amount), 0)
  const expenses = counted.filter((t) => t.type === 'e').reduce((s, t) => s + Math.abs(t.amount), 0)

  return (
    <ScrollView
      onLayout={layout.measure}
      contentContainerStyle={{ ...sides, paddingTop: space.xl, paddingBottom: space.xxxl * 2, gap: space.l }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>{date}</Text>
          <Text variant="title1" numberOfLines={1} style={{ letterSpacing: -0.6 }}>{formatDayHeader(date, lang)}</Text>
        </View>
        <GlassIconButton
          icon="plus"
          md="add"
          haptic="medium"
          tint={colors.tintGlow}
          accessibilityLabel={strings.mainScreen.addTransaction}
          onPress={() => router.push({ pathname: '/new-transaction', params: { date } })}
        />
      </View>

      {transactions.length > 0 ? (
        <Panel style={{ flexDirection: 'row', gap: space.xl }}>
          <Figure label={strings.mainScreen.incomeShort} dot={colors.incomeFill}>
            <Money amount={income} variant="amountL" style={{ fontSize: 24 }} />
          </Figure>
          <Figure label={strings.mainScreen.expensesShort} dot={colors.expenseFill}>
            <Money amount={expenses} variant="amountL" style={{ fontSize: 24 }} />
          </Figure>
        </Panel>
      ) : null}

      <View>
        {transactions.map((item, index) => (
          <TransactionCard
            key={item.id}
            id={item.id}
            type={item.type}
            amount={item.amount}
            description={item.description}
            accountName={item.accountName}
            account={accountBadge(item.accountId)}
            ringColor={Platform.OS === 'ios' ? SHEET_CARD[colors.scheme] : undefined}
            globalCategoryId={item.globalCategoryId}
            customCategoryId={item.customCategoryId}
            customCategoryName={item.customCategoryName}
            customCategoryIcon={item.customCategoryIcon}
            customCategoryColor={item.customCategoryColor}
            transferIsCard={item.transferIsCard}
            installments={item.installments}
            installmentAmount={item.installmentAmount}
            syncStatus={item.syncStatus}
            position={positionOf(index, transactions.length)}
          />
        ))}
      </View>

      {transactions.length === 0 ? (
        <View style={{ alignItems: 'center', gap: space.s, paddingVertical: space.xxxl }}>
          <Icon name="calendar.badge.plus" md="event" size={40} color={colors.tertiaryLabel} weight="light" />
          <Text variant="headline">{strings.transactionsScreen.emptyListTxt}</Text>
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{strings.transactionsScreen.emptyHint}</Text>
        </View>
      ) : null}
    </ScrollView>
  )
}

export default DayTransactionScreen
