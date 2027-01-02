import { use, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Platform, SectionList, View } from 'react-native'
import { HeaderHeightContext } from 'expo-router/react-navigation'
import { Stack, useLocalSearchParams } from 'expo-router'
import SegmentedControl from '@components/ui/SegmentedControl'
import Text from '@components/Text'
import SettingsButton from '@components/SettingsButton'
import TabTitle from '@components/TabTitle'
import { useHeaderNewTransaction } from '@components/NewTransactionButton'
import TransactionCard, { useAccountBadges } from '@components/TransactionCard'
import { UNCATEGORIZED_ID, isUncountedCategory } from '@utils/category'
import FilterSheet, { DEFAULT_FILTERS, countActiveFilters } from '@components/FilterSheet'
import { Icon, Money, screenBackground } from '@components/ui'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { lastDayOfMonthIso, useAccounts, useCustomCategories, useFilteredTransactions, useTransactionSearch, useTransactions } from '@hooks/queries'
import { formatDayHeader, groupByDay } from '@utils/dates'
import haptics from '@utils/haptics'
import { useColors } from '@context/themeContext'
import { ExpensiaContext } from '@context/expensiaContext'
import { space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'
import { useToolbarIcon } from '@utils/toolbarIcon'
import { useTabBarInset, useTabScrollToTop } from '@components/tabs/tabBarInset'

const TYPES = ['all', 'i', 'e']

function positionOf(index, length) {
  if (length === 1) return 'single'
  if (index === 0) return 'first'
  if (index === length - 1) return 'last'
  return 'middle'
}

const TransactionsScreen = () => {
  const tbIcon = useToolbarIcon()
  // Android: no automatic inset under the transparent header, so its height is padding
  const headerPad = Platform.OS === 'android' ? { paddingTop: use(HeaderHeightContext) ?? 0 } : null
  // Clear of a side tab bar; a centered column on a window wider than a phone
  const sides = useWindowLayout().pad()
  // Android's floating tab bar covers the list's end (0 on iOS); tapping the tab again scrolls up
  const tabInset = useTabBarInset()
  const listRef = useRef(null)
  useTabScrollToTop(listRef)
  const colors = useColors()
  const strings = useTranslation()
  const newTransaction = useHeaderNewTransaction()
  const lang = useLanguage()
  const { user, togglePrivacy } = use(ExpensiaContext)

  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [filterVisible, setFilterVisible] = useState(false)

  // From Resumen's "3 gastos sin categoría · Categorizar": that month's movements with no category.
  // `at` changes on every tap, so a second tap applies the filter again after it was cleared.
  const { uncategorized, at } = useLocalSearchParams()
  useEffect(() => {
    if (typeof uncategorized !== 'string' || !/^\d{4}-\d{2}$/.test(uncategorized)) return
    setFilters({ ...DEFAULT_FILTERS, categoryId: UNCATEGORIZED_ID, dateFrom: `${uncategorized}-01`, dateTo: lastDayOfMonthIso(uncategorized) })
  }, [uncategorized, at])

  const { data: customCats = [] } = useCustomCategories()
  const { data: accounts = [] } = useAccounts()

  // Blank text doesn't search (see useTransactionSearch), so it keeps the normal list
  const isSearching = search.trim().length > 0
  const activeCount = countActiveFilters({ ...filters, type: 'all' })
  const hasFilters = countActiveFilters(filters) > 0

  const { data: pages, fetchNextPage, hasNextPage, isFetchingNextPage, isPending } = useTransactions({ type: filters.type })
  const accountBadge = useAccountBadges()
  const { data: filteredResults = [] } = useFilteredTransactions(filters, { enabled: !isSearching && hasFilters })
  const { data: searchResults = [] } = useTransactionSearch(search, filters)

  const transactions = isSearching ? searchResults : hasFilters ? filteredResults : (pages?.pages.flat() ?? [])

  const sections = useMemo(() => {
    if (filters.sortBy && filters.sortBy !== 'date') return transactions.length ? [{ date: null, data: transactions }] : []
    return groupByDay(transactions)
  }, [transactions, filters.sortBy])

  const searchRef = useRef(null)
  const filterButton = (
    <Stack.Toolbar.Button
      icon={activeCount > 0 ? tbIcon('line.3.horizontal.decrease.circle.fill', 'filter_alt') : tbIcon('line.3.horizontal.decrease', 'filter_list')}
      selected={activeCount > 0}
      accessibilityLabel={strings.transactionsScreen.filters}
      onPress={() => {
        haptics.light()
        // The search keyboard would stay up over the sheet
        searchRef.current?.blur()
        setFilterVisible(true)
      }}
    >
      {strings.transactionsScreen.filters}
    </Stack.Toolbar.Button>
  )

  // The list is the screen's root view so the native large title and search bar collapse with it
  // (wrapped in another View, the header never finds the scroll view and stays expanded on top).
  return (
    <>
      {/* On iPad the right side also holds the "+" and the tab bar sits in the middle of the bar:
          an iPad mini only fits two buttons there, so the filter goes left, next to Settings, and
          the right keeps the eye and the "+", as in Resumen and Cartera. On a phone it stays as is. */}
      {Platform.isPad ? <SettingsButton>{filterButton}</SettingsButton> : <SettingsButton />}
      <Stack.SearchBar
        ref={searchRef}
        placeholder={strings.transactionsScreen.searchPlaceHolder}
        onChangeText={(e) => setSearch(e.nativeEvent.text)}
        onCancelButtonPress={() => setSearch('')}
        // Android's back arrow closes the search (it has no Cancel button)
        onClose={() => setSearch('')}
        hideWhenScrolling={false}
        // On iPad, a field under the bar: as a button it took one of those two places on the right
        placement={Platform.isPad ? 'stacked' : undefined}
        // On iPad iOS hides the whole bar while searching (tabs, Settings, filter, eye and "+"), and it
        // only came back after clearing the text: keep it
        hideNavigationBar={Platform.isPad ? false : undefined}
        barTintColor={colors.surface}
        textColor={colors.label}
        tintColor={colors.tint}
        // Android: the search icon and the hint otherwise take Android's own theme, which lags behind
        // a change of the app's appearance (a black magnifier on the dark bar)
        headerIconColor={colors.label}
        hintTextColor={colors.tertiaryLabel}
      />
      <Stack.Toolbar placement="right">
        {Platform.isPad ? null : filterButton}
        {/* Hide-amounts eye, same as Summary and Wallet, at the far right, on its own glass rather than
            sharing the filter button's capsule */}
        <Stack.Toolbar.Button
          separateBackground
          icon={user?.isPrivacyEnabled ? tbIcon('eye.slash', 'visibility_off') : tbIcon('eye', 'visibility')}
          accessibilityLabel={strings.mainScreen.privacy}
          onPress={() => {
            haptics.selection()
            togglePrivacy()
          }}
        >
          {strings.mainScreen.privacy}
        </Stack.Toolbar.Button>
        {newTransaction}
      </Stack.Toolbar>

      <SectionList
        ref={listRef}
        style={[{ flex: 1 }, screenBackground()]}
        sections={sections}
        extraData={colors.scheme}
        keyExtractor={(item) => String(item.id)}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ ...sides, paddingBottom: tabInset ? tabInset + space.xl : space.xxxl * 2, ...headerPad }}
        ListHeaderComponent={
          <View style={{ gap: space.s }}>
            {/* iOS's large title on a phone; on a wider window, drawn here over the centered list */}
            <TabTitle>{strings.transactionsScreen.title}</TabTitle>
            <SegmentedControl
              values={[strings.transactionsScreen.selectTypeAll, strings.transactionsScreen.selectTypeIncome, strings.transactionsScreen.selectTypeExpenses]}
              selectedIndex={TYPES.indexOf(filters.type)}
              onChange={(e) => {
                haptics.selection()
                setFilters((f) => ({ ...f, type: TYPES[e.nativeEvent.selectedSegmentIndex] }))
              }}
              style={{ height: 34, marginTop: space.s, marginBottom: space.xs }}
            />
          </View>
        }
        renderSectionHeader={({ section }) => {
          if (!section.date) return <View style={{ height: space.l }} />
          // Transfers and card payments only move money between accounts, and balance adjustments
          // only square an account: not part of the day's net, like the month summary. A day with
          // nothing else shows no total.
          const counted = section.data.filter((t) => !isUncountedCategory(t.globalCategoryId))
          const net = counted.reduce((s, t) => s + (t.type === 'i' ? Math.abs(t.amount) : -Math.abs(t.amount)), 0)
          return (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: space.xl, paddingBottom: space.s, paddingHorizontal: space.xs }}>
              <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>{formatDayHeader(section.date, lang)}</Text>
              {counted.length ? <Money amount={net} variant="amountS" tone={net < 0 ? 'expense' : 'income'} signed style={{ fontSize: 13 }} /> : null}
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
            account={accountBadge(item.accountId)}
            globalCategoryId={item.globalCategoryId}
            customCategoryId={item.customCategoryId}
            customCategoryName={item.customCategoryName}
            customCategoryIcon={item.customCategoryIcon}
            customCategoryColor={item.customCategoryColor}
            transferIsCard={item.transferIsCard}
            installments={item.installments}
            installmentAmount={item.installmentAmount}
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
        uncategorizedLabel={strings.uncategorized.name}
        language={lang}
      />
    </>
  )
}

export default TransactionsScreen
