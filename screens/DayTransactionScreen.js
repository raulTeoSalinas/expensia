import { ScrollView, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import TransactionCard from '@components/TransactionCard'
import { GlassIconButton, Icon, Money } from '@components/ui'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useDayTransactions } from '@hooks/queries'
import { formatDayHeader } from '@utils/dates'
import { colors } from '@theme/colors'
import { gutter, space } from '@theme/tokens'

function positionOf(index, length) {
  if (length === 1) return 'single'
  if (index === 0) return 'first'
  if (index === length - 1) return 'last'
  return 'middle'
}

const DayTransactionScreen = () => {
  const { date } = useLocalSearchParams()
  const strings = useTranslation()
  const lang = useLanguage()
  const { data: transactions = [] } = useDayTransactions(date)

  const income = transactions.filter((t) => t.type === 'i').reduce((s, t) => s + Math.abs(t.amount), 0)
  const expenses = transactions.filter((t) => t.type === 'e').reduce((s, t) => s + Math.abs(t.amount), 0)

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.xxxl * 2, gap: space.l }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title2" numberOfLines={1}>{formatDayHeader(date, lang)}</Text>
          <Text variant="footnote" color="secondaryLabel">{date}</Text>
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
        <View style={{ flexDirection: 'row', gap: space.l }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="arrow.down.left.circle.fill" md="south_west" size={15} color={colors.income} />
            <Money amount={income} variant="amountS" tone="income" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="arrow.up.right.circle.fill" md="north_east" size={15} color={colors.expense} />
            <Money amount={expenses} variant="amountS" tone="expense" />
          </View>
        </View>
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
            globalCategoryId={item.globalCategoryId}
            customCategoryId={item.customCategoryId}
            customCategoryName={item.customCategoryName}
            customCategoryIcon={item.customCategoryIcon}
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
