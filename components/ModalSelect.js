import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Text from '@components/Text'
import { FieldLabel, HapticPressable, Icon, MappedIcon, Money, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useAccounts } from '@hooks/queries'
import { useTranslation } from '@hooks/useTranslation'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import haptics from '@utils/haptics'
import { accountColor, accountColorMap, accountInk } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'

// Same tile as the Resumen card: filled with the account's own color (lime/teal for money you have,
// lavender for cards), so an account looks the same everywhere it appears.
function AccountRow({ account, color, selected, onPress }) {
  const colors = useColors()
  const fill = color ?? accountColor(account)
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.98}
      onPress={onPress}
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
      <View style={{ width: 38, height: 38, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: fill }}>
        <MappedIcon name={account.icon || 'bank'} size={18} color={accountInk(account, fill)} />
      </View>
      <Text variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{account.name}</Text>
      <Money amount={account.amount} variant="amountS" tone={account.amount < 0 ? 'expense' : 'secondary'} />
      {selected ? <Icon name="checkmark.circle.fill" md="check_circle" size={20} color={colors.tint} /> : null}
    </HapticPressable>
  )
}

/** Account picker sheet. Props unchanged from the previous implementation. */
const ModalSelect = ({ modalVisible, setModalVisible, data, selectedValue, handleSelectedModal, lastUsedAccount, title }) => {
  const colors = useColors()
  const strings = useTranslation().modalSelect
  const [query, setQuery] = useState('')
  const sorted = useMemo(() => sortAccountsByName(data ?? []), [data])
  // Colors come from the full account list (same order as Resumen), even when `data` is a subset.
  const { data: allAccounts = [] } = useAccounts()
  const colorOf = useMemo(() => accountColorMap(allAccounts), [allAccounts])
  const many = sorted.length > 5

  useEffect(() => {
    if (!modalVisible) setQuery('')
  }, [modalVisible])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? sorted.filter((a) => (a.name || '').toLowerCase().includes(q)) : sorted
  }, [sorted, query])

  const pick = (account) => {
    haptics.selection()
    handleSelectedModal(account)
    setModalVisible(false)
  }

  const searchBar = many ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, height: 44, paddingHorizontal: space.m, borderRadius: radius.l, backgroundColor: colors.surface }}>
      <Icon name="magnifyingglass" md="search" size={16} color={colors.tertiaryLabel} />
      <BottomSheetTextInput
        value={query}
        onChangeText={setQuery}
        placeholder={strings.searchPlaceholder}
        placeholderTextColor={colors.tertiaryLabel}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, color: colors.label, fontSize: 16, ...font('400') }}
      />
    </View>
  ) : null

  return (
    <Sheet visible={modalVisible} onClose={() => setModalVisible(false)} title={title ?? strings.chooseAccount} header={searchBar} snapPoints={many ? ['85%'] : undefined}>
      {lastUsedAccount && !query ? (
        <View style={{ gap: space.s }}>
          <FieldLabel>{strings.lastUsed}</FieldLabel>
          <AccountRow account={lastUsedAccount} color={colorOf.get(lastUsedAccount.id)} selected={selectedValue?.id === lastUsedAccount.id} onPress={() => pick(lastUsedAccount)} />
        </View>
      ) : null}

      <View style={{ gap: space.s }}>
        {filtered.map((account) => (
          <AccountRow key={account.id} account={account} color={colorOf.get(account.id)} selected={selectedValue?.id === account.id} onPress={() => pick(account)} />
        ))}
        {filtered.length === 0 ? (
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingVertical: space.l }}>{strings.noResults}</Text>
        ) : null}
      </View>
    </Sheet>
  )
}

export default ModalSelect
