import { useMemo, useState } from 'react'
import { ActivityIndicator, SectionList, View } from 'react-native'
import { router, Stack } from 'expo-router'
import SegmentedControl from '@expo/ui/community/segmented-control'
import Text from '@components/Text'
import TransactionCard from '@components/TransactionCard'
import FilterSheet, { DEFAULT_FILTERS, countActiveFilters } from '@components/FilterSheet'
import { Icon, Money, Screen } from '@components/ui'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useAccounts, useCustomCategories, useFilteredTransactions, useTransactionSearch, useTransactions } from '@hooks/queries'
import { formatDayHeader, groupByDay } from '@utils/dates'
import haptics from '@utils/haptics'
import { colors } from '@theme/colors'
import { gutter, space } from '@theme/tokens'

const TYPES = ['all', 'i', 'e']

function positionOf(index, length) {
  if (length === 1) return 'single'
  if (index === 0) return 'first'
  if (index === length - 1) return 'last'
  return 'middle'
}

const TransactionsScreen = () => {
  const strings = useTranslation()
  const lang = useLanguage()

  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [filterVisible, setFilterVisible] = useState(false)

  const { data: customCats = [] } = useCustomCategories()
  const { data: accounts = [] } = useAccounts()

  const isSearching = search.length > 0
  const activeCount = countActiveFilters({ ...filters, type: 'all' })
  const hasFilters = countActiveFilters(filters) > 0

  const { data: pages, fetchNextPage, hasNextPage, isFetchingNextPage, isPending } = useTransactions({ type: filters.type })
  const { data: filteredResults = [] } = useFilteredTransactions(filters, { enabled: !isSearching && hasFilters })
  const { data: searchResults = [] } = useTransactionSearch(search, filters)

  const transactions = isSearching ? searchResults : hasFilters ? filteredResults : (pages?.pages.flat() ?? [])

  const sections = useMemo(() => {
    if (filters.sortBy && filters.sortBy !== 'date') return transactions.length ? [{ date: null, data: transactions }] : []
    return groupByDay(transactions)
  }, [transactions, filters.sortBy])

  return (
    <Screen scroll={false}>
      <Stack.Screen.Title large>{strings.transactionsScreen.title}</Stack.Screen.Title>
      <Stack.SearchBar
        placeholder={strings.transactionsScreen.searchPlaceHolder}
        onChangeText={(e) => setSearch(e.nativeEvent.text)}
        onCancelButtonPress={() => setSearch('')}
        hideWhenScrolling={false}
        barTintColor={colors.surface}
        textColor={colors.label}
        tintColor={colors.tint}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={activeCount > 0 ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease'}
          selected={activeCount > 0}
          accessibilityLabel={strings.transactionsScreen.filters}
          onPress={() => {
            haptics.light()
            setFilterVisible(true)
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

      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: space.xxxl * 2 }}
        ListHeaderComponent={
          <SegmentedControl
            values={[strings.transactionsScreen.selectTypeAll, strings.transactionsScreen.selectTypeIncome, strings.transactionsScreen.selectTypeExpenses]}
            selectedIndex={TYPES.indexOf(filters.type)}
            onChange={(e) => {
              haptics.selection()
              setFilters((f) => ({ ...f, type: TYPES[e.nativeEvent.selectedSegmentIndex] }))
            }}
            style={{ height: 34, marginTop: space.s, marginBottom: space.xs }}
          />
        }
        renderSectionHeader={({ section }) => {
          if (!section.date) return <View style={{ height: space.l }} />
          const net = section.data.reduce((s, t) => s + (t.type === 'i' ? Math.abs(t.amount) : -Math.abs(t.amount)), 0)
          return (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: space.xl, paddingBottom: space.s, paddingHorizontal: space.xs }}>
              <Text variant="footnote" weight="bold" color="secondaryLabel">{formatDayHeader(section.date, lang)}</Text>
              <Money amount={net} variant="amountS" tone="secondary" signed style={{ fontSize: 13 }} />
            </View>
          )
        }}
        renderItem={({ item, index, section }) => (
          <TransactionCard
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
            position={positionOf(index, section.data.length)}
          />
        )}
        onEndReached={() => {
          if (!isSearching && !hasFilters && hasNextPage) fetchNextPage()
        }}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          isPending ? null : (
            <View style={{ alignItems: 'center', gap: space.s, paddingTop: space.xxxl * 2, paddingHorizontal: space.xxl }}>
              <Icon name="tray" md="inbox" size={44} color={colors.tertiaryLabel} weight="light" />
              <Text variant="headline">{strings.transactionsScreen.emptyListTxt}</Text>
              {!isSearching && !hasFilters ? (
                <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{strings.transactionsScreen.emptyHint}</Text>
              ) : null}
            </View>
          )
        }
        ListFooterComponent={isFetchingNextPage ? <ActivityIndicator color={colors.secondaryLabel} style={{ marginVertical: space.l }} /> : null}
      />

      <FilterSheet
        visible={filterVisible}
        onClose={() => setFilterVisible(false)}
        filters={filters}
        onApply={setFilters}
        customCats={customCats}
        accounts={accounts}
        strings={strings.filterSheet}
        language={lang}
      />
    </Screen>
  )
}

export default TransactionsScreen
