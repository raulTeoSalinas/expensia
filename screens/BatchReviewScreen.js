import { use, useEffect, useMemo, useState } from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Easing, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import ModalDate from '@components/ModalDate'
import ModalSelectCategory from '@components/ModalSelectCategory'
import ModalConfirm from '@components/ModalConfirm'
import { Button, ColorTile, Glass, HapticPressable, Icon, Money, screenBackground, useKeyboardDone } from '@components/ui'
import Category from '@utils/category'
import { peek, release } from '@utils/routeHandoff'
import haptics from '@utils/haptics'
import { ExpensiaContext } from '@context/expensiaContext'
import { useCustomCategories } from '@hooks/queries'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { formatDayHeader } from '@utils/dates'
import { categoryColor, categoryInk, inkOn } from '@theme/colors'
import { useColors } from '@context/themeContext'
import { font, gutter, radius, space } from '@theme/tokens'

function MetaChip({ icon, md, children, onPress, tone }) {
  const colors = useColors()
  const iconColor = tone ?? colors.secondaryLabel
  return (
    <HapticPressable
      haptic="light"
      pressScale={0.95}
      onPress={onPress}
      style={{
        flexShrink: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 7,
        paddingHorizontal: space.m,
        borderRadius: radius.capsule,
        backgroundColor: colors.surfaceStrong,
      }}
    >
      {icon}
      {!icon && md ? <Icon name={md.sf} md={md.md} size={13} color={iconColor} /> : null}
      <Text variant="footnote" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>{children}</Text>
    </HapticPressable>
  )
}

const BatchReviewScreen = () => {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { addTransactionsBulk } = use(ExpensiaContext)
  const { data: customCats = [] } = useCustomCategories()
  const strings = useTranslation().batchReviewScreen
  const lang = useLanguage()
  const done = useKeyboardDone() // "Done" capsule over the decimal pad of every row's amount

  const { transactionsKey, accountId: accountIdParam, accountName = '' } = useLocalSearchParams()
  // The parsed statement is read once into state below; drop the handed-off copy when this closes
  useEffect(() => () => release(transactionsKey), [transactionsKey])
  const accountId = accountIdParam != null && /^\d+$/.test(String(accountIdParam)) ? Number(accountIdParam) : accountIdParam

  // Resolve backend category ids to local objects once on mount
  const [rows, setRows] = useState(() =>
    (peek(transactionsKey) ?? []).map((t, i) => {
      let category = null
      if (t.globalCategoryId) {
        // A transfer or adjustment category isn't picked by hand: such a row comes without one
        category = Category.find((c) => c.id === t.globalCategoryId && !c.isTransfer && !c.isAdjustment) ?? null
      } else if (t.customCategoryId) {
        const cc = customCats.find((c) => c.backendId === t.customCategoryId || c.id === t.customCategoryId)
        if (cc) category = { id: cc.id, nameEN: cc.name, nameES: cc.name, type: cc.type, icon: cc.icon, color: cc.color ?? null, isCustom: true }
      }
      return {
        localKey: `row-${i}`,
        type: t.type === 'i' ? 'i' : 'e',
        amountText: t.amount != null ? String(t.amount) : '',
        description: t.description ?? '',
        date: t.date ?? '',
        category,
      }
    })
  )

  const [isSaving, setIsSaving] = useState(false)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [editingRowKey, setEditingRowKey] = useState(null)
  const [dateModalVisible, setDateModalVisible] = useState(false)
  const [categoryModalVisible, setCategoryModalVisible] = useState(false)

  const editingRow = rows.find((r) => r.localKey === editingRowKey) ?? null
  const updateRow = (key, patch) => setRows((prev) => prev.map((r) => (r.localKey === key ? { ...r, ...patch } : r)))

  const removeRow = (key) => {
    haptics.warning()
    setRows((prev) => prev.filter((r) => r.localKey !== key))
  }

  const handleAmountChange = (key, inputText) => {
    const numericValue = inputText.replace(/[^0-9.]/g, '')
    const parts = numericValue.split('.')
    if (parts.length > 2) return
    if (parts.length === 2 && parts[1].length > 2) return
    updateRow(key, { amountText: numericValue })
  }

  const toggleType = (key) => {
    haptics.selection()
    setRows((prev) =>
      prev.map((r) => {
        if (r.localKey !== key) return r
        const newType = r.type === 'e' ? 'i' : 'e'
        // Clear category if it doesn't match the new type
        const category = r.category && r.category.type !== newType ? null : r.category
        return { ...r, type: newType, category }
      })
    )
  }

  const isValidAmount = (text) => {
    const n = parseFloat(text)
    return !Number.isNaN(n) && n > 0
  }
  const allValid = rows.length > 0 && rows.every((r) => isValidAmount(r.amountText))

  const netTotal = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const n = parseFloat(r.amountText)
        return Number.isNaN(n) ? sum : sum + (r.type === 'i' ? n : -n)
      }, 0),
    [rows]
  )

  const categoryLabel = (row) => (row.category ? (lang === 'en' ? row.category.nameEN : row.category.nameES) : strings.noCategory)

  const handleConfirm = async () => {
    setConfirmVisible(false)
    setIsSaving(true)
    try {
      const items = rows.map((r) => ({
        type: r.type,
        amount: parseFloat(r.amountText),
        date: r.date,
        description: r.description?.trim() || null,
        globalCategoryId: r.category && !r.category.isCustom ? r.category.id : null,
        customCategoryId: r.category?.isCustom ? r.category.id : null,
      }))
      await addTransactionsBulk(items, accountId)
      haptics.success()
      router.dismissAll()
    } catch {
      // Toast already shown by context
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <View style={[{ flex: 1 }, screenBackground()]}>
      <Stack.Screen options={{ title: strings.title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="chevron.left" accessibilityLabel="Back" onPress={() => router.back()} />
      </Stack.Toolbar>

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: 120, gap: space.m }}
      >
        {/* Summary */}
        <View style={{ alignItems: 'center', gap: 4, paddingBottom: space.s }}>
          <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6, textAlign: 'center' }}>{strings.subtitle(rows.length, accountName)}</Text>
          <Money amount={netTotal} variant="display" tone="auto" signed style={{ fontSize: 44 }} />
          <Text variant="caption2" color="tertiaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>{strings.totalLabel.replace(':', '')}</Text>
        </View>

        {rows.length === 0 ? (
          <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.xxxl }}>
            <Icon name="doc.text.magnifyingglass" md="find_in_page" size={44} color={colors.tertiaryLabel} weight="light" />
            <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{strings.emptyState}</Text>
          </View>
        ) : null}

        {rows.map((row, index) => {
          const valid = isValidAmount(row.amountText)
          const tone = row.type === 'i' ? colors.income : colors.expense
          const fill = row.type === 'i' ? colors.incomeFill : colors.expenseFill
          return (
            <Animated.View key={row.localKey} entering={FadeInDown.delay(Math.min(index, 8) * 40).duration(260).easing(Easing.out(Easing.cubic))} exiting={FadeOut.duration(180)} layout={LinearTransition.duration(240).easing(Easing.out(Easing.cubic))}>
              <Glass radius={radius.xxl} style={{ padding: space.xl, gap: space.m, borderColor: valid ? colors.border : colors.danger }}>
                {/* Type + amount + delete */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <HapticPressable
                    haptic="none"
                    pressScale={0.92}
                    onPress={() => toggleType(row.localKey)}
                    accessibilityLabel={row.type === 'i' ? strings.typeIncome : strings.typeExpense}
                  >
                    <ColorTile color={fill} size={40}>
                      <Icon name={row.type === 'i' ? 'arrow.down.left' : 'arrow.up.right'} md={row.type === 'i' ? 'south_west' : 'north_east'} size={17} color={inkOn(fill)} weight="bold" />
                    </ColorTile>
                  </HapticPressable>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
                    <Text style={{ fontSize: 22, fontWeight: '600', color: colors.tertiaryLabel }}>$</Text>
                    <TextInput
                      value={row.amountText}
                      onChangeText={(v) => handleAmountChange(row.localKey, v)}
                      keyboardType="decimal-pad"
                      keyboardAppearance={colors.scheme}
                      onFocus={done.onFocus}
                      onBlur={done.onBlur}
                      placeholder={strings.amountPlaceholder}
                      placeholderTextColor={colors.quaternaryLabel}
                      selectionColor={tone}
                      style={{ flex: 1, ...font('600'), fontSize: 26, lineHeight: 37, letterSpacing: -0.5, fontVariant: ['tabular-nums'], color: valid ? colors.label : colors.danger, paddingVertical: 2 }}
                    />
                  </View>
                  <HapticPressable haptic="none" hitSlop={10} onPress={() => removeRow(row.localKey)} accessibilityLabel="Delete">
                    <Icon name="trash" md="delete" size={18} color={colors.danger} />
                  </HapticPressable>
                </View>

                {/* Description */}
                <TextInput
                  value={row.description}
                  onChangeText={(v) => updateRow(row.localKey, { description: v })}
                  placeholder={strings.descriptionPlaceholder}
                  placeholderTextColor={colors.tertiaryLabel}
                  keyboardAppearance={colors.scheme}
                  selectionColor={colors.highlight}
                  autoCapitalize="sentences"
                  style={{ color: colors.label, fontSize: 15, ...font('400'), paddingVertical: 10, paddingHorizontal: space.m, borderRadius: radius.m, borderCurve: 'continuous', backgroundColor: colors.surface }}
                />

                {/* Date + category */}
                <View style={{ flexDirection: 'row', gap: space.s }}>
                  <MetaChip
                    md={{ sf: 'calendar', md: 'event' }}
                    onPress={() => {
                      setEditingRowKey(row.localKey)
                      setDateModalVisible(true)
                    }}
                  >
                    {row.date ? formatDayHeader(row.date, lang) : '—'}
                  </MetaChip>
                  <MetaChip
                    icon={row.category ? <ColorTile color={categoryColor(row.category)} size={18} icon={row.category.icon} iconSize={11} ink={categoryInk(row.category)} /> : <Icon name="square.grid.2x2" md="category" size={13} color={colors.warning} />}
                    onPress={() => {
                      setEditingRowKey(row.localKey)
                      setCategoryModalVisible(true)
                    }}
                  >
                    {categoryLabel(row)}
                  </MetaChip>
                </View>
              </Glass>
            </Animated.View>
          )
        })}
      </ScrollView>

      {/* Footer */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: Math.max(insets.bottom, space.l) }}>
        <Button
          title={strings.confirmBtn(rows.length)}
          icon="checkmark"
          iconMd="check"
          loading={isSaving}
          disabled={!allValid || isSaving}
          onPress={() => setConfirmVisible(true)}
        />
      </View>

      <ModalDate
        modalVisible={dateModalVisible}
        setModalVisible={setDateModalVisible}
        selectedDate={editingRow?.date ?? ''}
        setSelectedDate={(d) => {
          if (editingRowKey) updateRow(editingRowKey, { date: d })
        }}
      />
      <ModalSelectCategory
        modalVisible={categoryModalVisible}
        setModalVisible={setCategoryModalVisible}
        selectedValue={editingRow?.category ?? null}
        handleSelectedModal={(cat) => {
          if (editingRowKey) updateRow(editingRowKey, { category: cat })
        }}
        type={editingRow?.type ?? 'e'}
      />
      <ModalConfirm
        modalVisible={confirmVisible}
        setModalVisible={setConfirmVisible}
        onPressConfirm={handleConfirm}
        title={strings.confirmModalTitle}
        description={strings.confirmModalBody(rows.length, accountName)}
        confirmButtonLabel={strings.confirmModalBtn}
      />
    </View>
  )
}

export default BatchReviewScreen
