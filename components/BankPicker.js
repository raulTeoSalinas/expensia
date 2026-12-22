import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { BottomSheetSectionList, BottomSheetTextInput } from '@gorhom/bottom-sheet'
import { initialWindowMetrics } from 'react-native-safe-area-context'
import Text from '@components/Text'
import { BankTile } from '@components/AccountTile'
import { FieldLabel, GlassIconButton, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { accountFallbackIcon, bankIcon, bankIdOf, bankOf, bankSections, nameForPickedBank } from '@utils/banks'
import haptics from '@utils/haptics'
import { font, gutter, radius, space } from '@theme/tokens'

/**
 * The "Bank logo" field of an account sheet: the chosen bank with a button to drop it, or a row
 * that opens the picker. A bank this version doesn't know (from a newer catalog) is shown as such,
 * kept as it is, and can be removed too. `strings` is the language's `bankPicker` block.
 */
export function BankField({ icon, onPress, onClear, strings }) {
  const colors = useColors()
  const bank = bankOf(icon)
  const unknown = !bank && bankIdOf(icon) !== null
  const title = bank ? bank.name : unknown ? strings.unknown : strings.choose
  const hint = bank ? strings.brandColorNote : unknown ? strings.unknownHint : strings.chooseHint
  return (
    <View style={{ gap: space.m }}>
      <FieldLabel>{strings.field}</FieldLabel>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <HapticPressable
          haptic="light"
          pressScale={0.98}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={bank || unknown ? `${strings.field}: ${title}` : strings.choose}
          accessibilityHint={unknown ? hint : undefined}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface }}
        >
          {bank ? (
            <BankTile bank={bank} size={36} />
          ) : (
            <View style={{ width: 36, height: 36, borderRadius: 11, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceStrong }}>
              <Icon name="building.columns" md="account_balance" size={17} color={colors.secondaryLabel} />
            </View>
          )}
          <View style={{ flex: 1, gap: 1 }}>
            <Text variant="body" weight="medium" numberOfLines={1}>{title}</Text>
            <Text variant="caption" color="tertiaryLabel" numberOfLines={unknown ? 2 : 1}>{hint}</Text>
          </View>
          <Icon name="chevron.right" md="chevron_right" size={12} color={colors.tertiaryLabel} weight="bold" />
        </HapticPressable>
        {bank || unknown ? <GlassIconButton icon="xmark" md="close" size={36} haptic="light" accessibilityLabel={strings.remove} onPress={onClear} /> : null}
      </View>
    </View>
  )
}

// Rows only re-render when their own bank or selection changes: typing in the search leaves the
// rows that stay on screen as they are, and the list only draws the ones in view.
const BankRow = memo(function BankRow({ bank, selected, onPick, strings }) {
  const colors = useColors()
  const where = bank.countries.map((c) => strings.countries[c] ?? c).join(' · ')
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.98}
      onPress={() => onPick(bank)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        padding: space.m,
        borderRadius: radius.l,
        borderCurve: 'continuous',
        backgroundColor: selected ? colors.tintWash : colors.surface,
        borderWidth: 1,
        borderColor: selected ? colors.tint : 'transparent',
      }}
    >
      <BankTile bank={bank} size={38} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="body" weight="medium" numberOfLines={1}>{bank.name}</Text>
        <Text variant="caption" color="tertiaryLabel" numberOfLines={1}>{`${strings.kinds[bank.kind] ?? bank.kind} · ${where}`}</Text>
      </View>
      {selected ? <Icon name="checkmark.circle.fill" md="check_circle" size={20} color={colors.tint} /> : null}
    </HapticPressable>
  )
})

const keyOf = (bank) => bank.id
const RowGap = () => <View style={{ height: space.s }} />

/**
 * Every bank in the catalog, searchable by name and aliases (accents and case ignored). The most
 * used ones for the app's language come first, in their own section; the rest follow A–Z. The
 * language never hides a bank.
 */
export default function BankPickerSheet({ visible, onClose, selectedIcon, onPick, strings }) {
  const colors = useColors()
  const [query, setQuery] = useState('')
  const selectedId = bankOf(selectedIcon)?.id
  const { featured, rest } = useMemo(() => bankSections(strings.lang, query), [strings.lang, query])
  const sections = useMemo(
    () =>
      [
        { key: 'featured', title: strings.featured, data: featured },
        { key: 'rest', title: query ? strings.otherResults : strings.all, data: rest },
      ].filter((s) => s.data.length),
    [featured, rest, query, strings]
  )

  useEffect(() => {
    if (!visible) setQuery('')
  }, [visible])

  // One function for every row and every render, calling whatever the parent passes now
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const pick = useCallback((bank) => {
    haptics.selection()
    onPickRef.current(bank)
  }, [])

  const renderItem = useCallback(
    ({ item }) => <BankRow bank={item} selected={item.id === selectedId} onPick={pick} strings={strings} />,
    [selectedId, pick, strings]
  )
  const renderSectionHeader = useCallback(
    ({ section }) => <FieldLabel style={{ paddingTop: section.key === 'featured' ? 0 : space.l, paddingBottom: space.m }}>{section.title}</FieldLabel>,
    []
  )

  const searchBar = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, height: 44, paddingHorizontal: space.m, borderRadius: radius.l, backgroundColor: colors.surface }}>
      <Icon name="magnifyingglass" md="search" size={16} color={colors.tertiaryLabel} />
      <BottomSheetTextInput
        value={query}
        onChangeText={setQuery}
        placeholder={strings.search}
        placeholderTextColor={colors.tertiaryLabel}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, color: colors.label, fontSize: 16, ...font('400') }}
      />
      {/* Our own clear button: iOS's built-in one empties the field without telling the state */}
      {query ? (
        <HapticPressable haptic="none" hitSlop={10} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel={strings.clearSearch}>
          <Icon name="xmark.circle.fill" md="cancel" size={17} color={colors.tertiaryLabel} />
        </HapticPressable>
      ) : null}
    </View>
  )

  return (
    // Not the sheet's own scroll view: the list scrolls itself and only draws the rows in view
    <Sheet
      visible={visible}
      onClose={onClose}
      title={strings.title}
      header={searchBar}
      snapPoints={['90%']}
      list
    >
      <BottomSheetSectionList
        sections={sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        ItemSeparatorComponent={RowGap}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.s, paddingBottom: (initialWindowMetrics?.insets.bottom ?? 0) + space.xl }}
        ListEmptyComponent={<Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingVertical: space.l }}>{strings.noResults}</Text>}
      />
    </Sheet>
  )
}

/**
 * The bank logo part of an account sheet, shared by onboarding and Cartera: the field, the picker
 * (render it outside the account sheet) and what picking or dropping a bank does to the account.
 * - Picking a bank sets the icon and names the account after it, by `nameForPickedBank`.
 * - Dropping it goes back to the kind's fallback icon.
 * - While the account has a bank (known to this build or not) its color comes from the bank, so
 *   `hasBank` hides the color swatches and `colorToSave` drops the picked color. An unknown bank
 *   stays on the account until it is removed here.
 * `setName` is the sheet's own setter (clearing its name error); `color` its picked color.
 */
export function useBankChoice({ icon, setIcon, name, setName, isCC, color, strings }) {
  const [pickerVisible, setPickerVisible] = useState(false)
  const bank = bankOf(icon)
  const hasBank = bankIdOf(icon) !== null
  const field = (
    <BankField icon={icon} strings={strings} onPress={() => setPickerVisible(true)} onClear={() => setIcon(accountFallbackIcon(isCC))} />
  )
  const picker = (
    <BankPickerSheet
      visible={pickerVisible}
      onClose={() => setPickerVisible(false)}
      selectedIcon={icon}
      strings={strings}
      onPick={(picked) => {
        const next = nameForPickedBank(name, icon, picked)
        if (next !== name) setName(next)
        setIcon(bankIcon(picked.id))
        setPickerVisible(false)
      }}
    />
  )
  return { bank, hasBank, colorToSave: hasBank ? null : color, field, picker }
}
