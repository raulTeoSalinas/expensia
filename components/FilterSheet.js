import { useEffect, useState } from 'react'
import { View } from 'react-native'
import SegmentedControl from '@expo/ui/community/segmented-control'
import Text from '@components/Text'
import { Button, Chip, ChipGroup, FieldLabel, GlassIconButton, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import Category, { PICKABLE_CATEGORIES, TRANSFER_FILTER_ID, UNCATEGORIZED_ICON, UNCATEGORIZED_ID } from '@utils/category'
import haptics from '@utils/haptics'
import { formatDayHeader } from '@utils/dates'
import getCurrentDate from '@utils/getCurrentDay'
import { radius, space } from '@theme/tokens'
import ModalDate from './ModalDate'

export const DEFAULT_FILTERS = {
  type: 'all',
  categoryId: null,
  categoryIsCustom: false,
  accountId: null,
  dateFrom: null,
  dateTo: null,
  sortBy: 'date',
  sortOrder: 'DESC',
}

export function countActiveFilters(filters) {
  let n = 0
  if (filters.type !== 'all') n++
  if (filters.categoryId != null) n++
  if (filters.accountId != null) n++
  if (filters.dateFrom != null || filters.dateTo != null) n++
  if (filters.sortBy !== 'date' || filters.sortOrder !== 'DESC') n++
  return n
}

const TYPES = ['all', 'i', 'e']

function DateField({ icon, md, label, value, onPress, lang }) {
  const colors = useColors()
  return (
    <HapticPressable
      onPress={onPress}
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        height: 48,
        paddingHorizontal: space.m,
        borderRadius: radius.l,
        borderCurve: 'continuous',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: value ? colors.tint : colors.border,
      }}
    >
      <Icon name={icon} md={md} size={16} color={value ? colors.tint : colors.tertiaryLabel} />
      <Text variant="subhead" color={value ? 'label' : 'tertiaryLabel'} numberOfLines={1} style={{ flex: 1 }}>
        {value ? formatDayHeader(value, lang) : label}
      </Text>
    </HapticPressable>
  )
}

export default function FilterSheet({ visible, onClose, filters, onApply, customCats = [], accounts = [], strings, uncategorizedLabel, language = 'es' }) {
  const colors = useColors()
  const [draft, setDraft] = useState(DEFAULT_FILTERS)
  const [dateFromVisible, setDateFromVisible] = useState(false)
  const [dateToVisible, setDateToVisible] = useState(false)

  useEffect(() => {
    if (visible) setDraft(filters)
  }, [visible])

  const set = (patch) =>
    setDraft((d) => {
      const next = { ...d, ...patch }
      if ('type' in patch && next.categoryId != null && patch.type !== 'all') {
        const all = [...Category.map((c) => ({ id: c.id, type: c.type, isCustom: false })), ...customCats.map((c) => ({ id: c.id, type: c.type, isCustom: true }))]
        const sel = all.find((c) => c.id === next.categoryId && c.isCustom === next.categoryIsCustom)
        if (sel && sel.type !== patch.type) {
          next.categoryId = null
          next.categoryIsCustom = false
        }
      }
      return next
    })

  const allCategories = [
    ...PICKABLE_CATEGORIES.map((c) => ({ id: c.id, label: language === 'en' ? c.nameEN : c.nameES, icon: c.icon, type: c.type, isCustom: false })),
    ...customCats.map((c) => ({ id: c.id, label: c.name, icon: c.icon, type: c.type, isCustom: true })),
  ].filter((c) => draft.type === 'all' || c.type === draft.type)
  // One option for both halves of every transfer and card payment, in any type

  // Local date, like the rest of the app (toISOString is UTC: already tomorrow on a Mexican evening)
  const today = getCurrentDate()
  const dirty = countActiveFilters(draft) > 0

  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title={strings.title}
        snapPoints={['90%']}
        leading={
          <GlassIconButton
            icon="arrow.counterclockwise"
            md="restart_alt"
            size={36}
            disabled={!dirty}
            haptic="warning"
            accessibilityLabel={strings.reset}
            onPress={() => {
              onApply(DEFAULT_FILTERS)
              onClose()
            }}
          />
        }
        footer={
          <Button
            title={strings.apply}
            onPress={() => {
              haptics.success()
              onApply(draft)
              onClose()
            }}
          />
        }
      >
        <View style={{ gap: space.m }}>
          <FieldLabel>{strings.type}</FieldLabel>
          <SegmentedControl
            values={[strings.all, strings.income, strings.expenses]}
            selectedIndex={TYPES.indexOf(draft.type)}
            onChange={(e) => {
              haptics.selection()
              set({ type: TYPES[e.nativeEvent.selectedSegmentIndex] })
            }}
            style={{ height: 34 }}
          />
        </View>

        {accounts.length > 0 ? (
          <View style={{ gap: space.m }}>
            <FieldLabel>{strings.account}</FieldLabel>
            <ChipGroup>
              <Chip label={strings.all} selected={!draft.accountId} onPress={() => set({ accountId: null })} />
              {accounts.map((acc) => (
                <Chip key={acc.id} label={acc.name} icon={acc.icon} selected={draft.accountId === acc.id} onPress={() => set({ accountId: acc.id })} />
              ))}
            </ChipGroup>
          </View>
        ) : null}

        <View style={{ gap: space.m }}>
          <FieldLabel>{strings.category}</FieldLabel>
          <ChipGroup>
            <Chip label={strings.all} selected={!draft.categoryId} onPress={() => set({ categoryId: null, categoryIsCustom: false })} />
            <Chip
              label={strings.transfers}
              icon="bank-transfer"
              selected={draft.categoryId === TRANSFER_FILTER_ID}
              onPress={() => set({ categoryId: TRANSFER_FILTER_ID, categoryIsCustom: false })}
            />
            {/* Movements with no category, in any type */}
            <Chip
              label={uncategorizedLabel}
              icon={UNCATEGORIZED_ICON}
              selected={draft.categoryId === UNCATEGORIZED_ID}
              onPress={() => set({ categoryId: UNCATEGORIZED_ID, categoryIsCustom: false })}
            />
            {allCategories.map((cat) => (
              <Chip
                key={`${cat.isCustom ? 'c' : 'g'}-${cat.id}`}
                label={cat.label}
                icon={cat.icon}
                color={cat.type === 'i' ? colors.incomeStrong : colors.expenseStrong}
                selected={draft.categoryId === cat.id && draft.categoryIsCustom === cat.isCustom}
                onPress={() => set({ categoryId: cat.id, categoryIsCustom: cat.isCustom })}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={{ gap: space.m }}>
          <FieldLabel
            trailing={
              draft.dateFrom || draft.dateTo ? (
                <HapticPressable haptic="selection" onPress={() => set({ dateFrom: null, dateTo: null })} hitSlop={10}>
                  <Text variant="footnote" color="tint" weight="bold">{strings.reset}</Text>
                </HapticPressable>
              ) : null
            }
          >
            {strings.dateRange}
          </FieldLabel>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <DateField icon="calendar" md="event" label={strings.dateFrom} value={draft.dateFrom} lang={language} onPress={() => setDateFromVisible(true)} />
            <Icon name="arrow.right" md="arrow_forward" size={14} color={colors.tertiaryLabel} />
            <DateField icon="calendar.badge.checkmark" md="event_available" label={strings.dateTo} value={draft.dateTo} lang={language} onPress={() => setDateToVisible(true)} />
          </View>
        </View>

        <View style={{ gap: space.m }}>
          <FieldLabel>{strings.sortBy}</FieldLabel>
          <ChipGroup>
            <Chip label={strings.sortDate} selected={draft.sortBy === 'date'} onPress={() => set({ sortBy: 'date' })} />
            <Chip label={strings.sortAmount} selected={draft.sortBy === 'amount'} onPress={() => set({ sortBy: 'amount' })} />
            <Chip
              label={draft.sortOrder === 'DESC' ? strings.sortDesc : strings.sortAsc}
              leading={<Icon name={draft.sortOrder === 'DESC' ? 'arrow.down' : 'arrow.up'} md={draft.sortOrder === 'DESC' ? 'arrow_downward' : 'arrow_upward'} size={13} color={colors.secondaryLabel} />}
              onPress={() => set({ sortOrder: draft.sortOrder === 'DESC' ? 'ASC' : 'DESC' })}
            />
          </ChipGroup>
        </View>
      </Sheet>

      <ModalDate modalVisible={dateFromVisible} setModalVisible={setDateFromVisible} selectedDate={draft.dateFrom ?? today} setSelectedDate={(d) => set({ dateFrom: d })} title={strings.dateFrom} />
      <ModalDate modalVisible={dateToVisible} setModalVisible={setDateToVisible} selectedDate={draft.dateTo ?? today} setSelectedDate={(d) => set({ dateTo: d })} title={strings.dateTo} />
    </>
  )
}
