import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Text from '@components/Text'
import { BankTile } from '@components/AccountTile'
import { FieldLabel, GlassIconButton, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { bankOf, bankSections } from '@utils/banks'
import haptics from '@utils/haptics'
import { font, radius, space } from '@theme/tokens'

/**
 * The "Bank logo" field of an account sheet: the chosen bank with a button to drop it, or a row
 * that opens the picker. `strings` is the language's `bankPicker` block.
 */
export function BankField({ icon, onPress, onClear, strings }) {
  const colors = useColors()
  const bank = bankOf(icon)
  return (
    <View style={{ gap: space.m }}>
      <FieldLabel>{strings.field}</FieldLabel>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <HapticPressable
          haptic="light"
          pressScale={0.98}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={bank ? `${strings.field}: ${bank.name}` : strings.choose}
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
            <Text variant="body" weight="medium" numberOfLines={1}>{bank ? bank.name : strings.choose}</Text>
            <Text variant="caption" color="tertiaryLabel" numberOfLines={1}>{bank ? strings.brandColorNote : strings.chooseHint}</Text>
          </View>
          <Icon name="chevron.right" md="chevron_right" size={12} color={colors.tertiaryLabel} weight="bold" />
        </HapticPressable>
        {bank ? <GlassIconButton icon="xmark" md="close" size={36} haptic="light" accessibilityLabel={strings.remove} onPress={onClear} /> : null}
      </View>
    </View>
  )
}

function BankRow({ bank, selected, onPress, strings }) {
  const colors = useColors()
  const where = bank.countries.map((c) => strings.countries[c] ?? c).join(' · ')
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.98}
      onPress={onPress}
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
}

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

  useEffect(() => {
    if (!visible) setQuery('')
  }, [visible])

  const pick = (bank) => {
    haptics.selection()
    onPick(bank)
  }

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

  const list = (banks) => (
    <View style={{ gap: space.s }}>
      {banks.map((bank) => (
        <BankRow key={bank.id} bank={bank} selected={bank.id === selectedId} onPress={() => pick(bank)} strings={strings} />
      ))}
    </View>
  )

  return (
    <Sheet visible={visible} onClose={onClose} title={strings.title} header={searchBar} snapPoints={['90%']}>
      {featured.length ? (
        <View style={{ gap: space.s }}>
          <FieldLabel>{strings.featured}</FieldLabel>
          {list(featured)}
        </View>
      ) : null}
      {rest.length ? (
        <View style={{ gap: space.s }}>
          <FieldLabel>{query ? strings.otherResults : strings.all}</FieldLabel>
          {list(rest)}
        </View>
      ) : null}
      {!featured.length && !rest.length ? (
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingVertical: space.l }}>{strings.noResults}</Text>
      ) : null}
    </Sheet>
  )
}
