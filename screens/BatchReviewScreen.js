import { useContext, useMemo, useState } from 'react'
import {
    SafeAreaView,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native'
import { useNavigation, useRoute, CommonActions } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons'
import Text from '@components/Text'
import ModalDate from '@components/ModalDate'
import ModalSelectCategory from '@components/ModalSelectCategory'
import ModalConfirm from '@components/ModalConfirm'
import Colors from '@constants/colors'
import Category from '@utils/category'
import formatNumberWithCommas from '../utils/formatNumberWithCommas'
import { ExpensiaContext } from '@context/expensiaContext'
import { useCustomCategories } from '@hooks/queries'
import { useTranslation } from '@hooks/useTranslation'

const BatchReviewScreen = () => {
    const navigation = useNavigation()
    const route = useRoute()
    const insets = useSafeAreaInsets()
    const { addTransactionsBulk, user } = useContext(ExpensiaContext)
    const { data: customCats = [] } = useCustomCategories()
    const strings = useTranslation().batchReviewScreen

    const { transactions = [], accountId, accountName = '' } = route.params ?? {}

    // Resolve backend category ids to local objects once on mount
    const [rows, setRows] = useState(() =>
        transactions.map((t, i) => {
            let category = null
            if (t.globalCategoryId) {
                category = Category.find((c) => c.id === t.globalCategoryId) ?? null
            } else if (t.customCategoryId) {
                const cc = customCats.find((c) => c.backendId === t.customCategoryId || c.id === t.customCategoryId)
                if (cc) category = { id: cc.id, nameEN: cc.name, nameES: cc.name, type: cc.type, icon: cc.icon, isCustom: true }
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

    const updateRow = (key, patch) =>
        setRows((prev) => prev.map((r) => (r.localKey === key ? { ...r, ...patch } : r)))

    const removeRow = (key) =>
        setRows((prev) => prev.filter((r) => r.localKey !== key))

    const handleAmountChange = (key, inputText) => {
        const numericValue = inputText.replace(/[^0-9.]/g, '')
        const parts = numericValue.split('.')
        if (parts.length > 2) return
        if (parts.length === 2 && parts[1].length > 2) return
        updateRow(key, { amountText: numericValue })
    }

    const toggleType = (key) =>
        setRows((prev) => prev.map((r) => {
            if (r.localKey !== key) return r
            const newType = r.type === 'e' ? 'i' : 'e'
            // Clear category if it doesn't match the new type
            const category = r.category && r.category.type !== newType ? null : r.category
            return { ...r, type: newType, category }
        }))

    const validRows = rows.filter((r) => {
        const n = parseFloat(r.amountText)
        return !Number.isNaN(n) && n > 0
    })
    const allValid = rows.length > 0 && validRows.length === rows.length

    const netTotal = useMemo(
        () => rows.reduce((sum, r) => {
            const n = parseFloat(r.amountText)
            if (Number.isNaN(n)) return sum
            return sum + (r.type === 'i' ? n : -n)
        }, 0),
        [rows]
    )

    const categoryLabel = (row) => {
        if (!row.category) return strings.noCategory
        return user?.language === 'en' ? row.category.nameEN : row.category.nameES
    }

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
            // Reset back to Tabs (same pattern as navigateWithResult in IATransactionsScreen)
            navigation.dispatch((state) => {
                const routes = state.routes.filter(
                    (r) => r.name !== 'BatchReview' && r.name !== 'IATransactions' && r.name !== 'TypeTransaction'
                )
                return CommonActions.reset({ ...state, routes, index: routes.length - 1 })
            })
        } catch {
            // Toast already shown by context
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <SafeAreaView style={styles.root}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={navigation.goBack} hitSlop={12}>
                    <Ionicons name="caret-back" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <View style={styles.headerCenter}>
                    <Text weight="bold" color="primary" size="l">{strings.title}</Text>
                    <Text color="placeholder" size="s">
                        {strings.subtitle(rows.length, accountName)}
                    </Text>
                </View>
                <View style={{ width: 24 }} />
            </View>

            {/* Net total */}
            <View style={styles.totalRow}>
                <Text color="primary" size="s">{strings.totalLabel} </Text>
                <Text weight="bold" size="s" style={{ color: netTotal >= 0 ? Colors.secondary : Colors.accent }}>
                    {netTotal < 0 ? '-' : '+'}${formatNumberWithCommas(Math.abs(netTotal).toFixed(2))}
                </Text>
            </View>

            {rows.length === 0 ? (
                <View style={styles.emptyWrap}>
                    <MaterialCommunityIcons name="file-search-outline" size={48} color={Colors.placeholder} />
                    <Text color="placeholder" style={styles.emptyText}>{strings.emptyState}</Text>
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={styles.listContent}
                    keyboardShouldPersistTaps="handled"
                    automaticallyAdjustKeyboardInsets
                >
                    {rows.map((row) => {
                        const amountValid = !Number.isNaN(parseFloat(row.amountText)) && parseFloat(row.amountText) > 0
                        return (
                            <View key={row.localKey} style={styles.card}>
                                {/* Row 1: amount + type + delete */}
                                <View style={styles.cardTopRow}>
                                    <TouchableOpacity
                                        style={[styles.typeChip, { backgroundColor: row.type === 'i' ? Colors.secondary : Colors.accent }]}
                                        onPress={() => toggleType(row.localKey)}
                                        activeOpacity={0.7}
                                    >
                                        <MaterialCommunityIcons
                                            name={row.type === 'i' ? 'arrow-down-bold' : 'arrow-up-bold'}
                                            size={14}
                                            color={Colors.white}
                                        />
                                        <Text size="xs" color="white" weight="bold">
                                            {row.type === 'i' ? strings.typeIncome : strings.typeExpense}
                                        </Text>
                                    </TouchableOpacity>

                                    <View style={[styles.amountWrap, !amountValid && styles.amountInvalid]}>
                                        <Text color="primary" weight="bold">$</Text>
                                        <TextInput
                                            style={styles.amountInput}
                                            value={row.amountText}
                                            onChangeText={(v) => handleAmountChange(row.localKey, v)}
                                            keyboardType="decimal-pad"
                                            placeholder={strings.amountPlaceholder}
                                            placeholderTextColor={Colors.placeholder}
                                        />
                                    </View>

                                    <TouchableOpacity onPress={() => removeRow(row.localKey)} hitSlop={8}>
                                        <MaterialCommunityIcons name="trash-can-outline" size={22} color={Colors.accent} />
                                    </TouchableOpacity>
                                </View>

                                {/* Row 2: description */}
                                <TextInput
                                    style={styles.descInput}
                                    value={row.description}
                                    onChangeText={(v) => updateRow(row.localKey, { description: v })}
                                    placeholder={strings.descriptionPlaceholder}
                                    placeholderTextColor={Colors.placeholder}
                                    autoCapitalize="sentences"
                                />

                                {/* Row 3: date + category chips */}
                                <View style={styles.chipsRow}>
                                    <TouchableOpacity
                                        style={styles.chip}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            setEditingRowKey(row.localKey)
                                            setDateModalVisible(true)
                                        }}
                                    >
                                        <MaterialCommunityIcons name="calendar-outline" size={16} color={Colors.primary} />
                                        <Text size="s" color="primary">{row.date || '—'}</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={styles.chip}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            setEditingRowKey(row.localKey)
                                            setCategoryModalVisible(true)
                                        }}
                                    >
                                        <MaterialCommunityIcons
                                            name={row.category?.icon ?? 'shape-outline'}
                                            size={16}
                                            color={Colors.primary}
                                        />
                                        <Text size="s" color="primary" numberOfLines={1}>
                                            {categoryLabel(row)}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        )
                    })}
                </ScrollView>
            )}

            {/* Footer confirm button */}
            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                <TouchableOpacity
                    style={[styles.confirmBtn, (!allValid || isSaving) && styles.confirmBtnDisabled]}
                    disabled={!allValid || isSaving}
                    onPress={() => setConfirmVisible(true)}
                    activeOpacity={0.8}
                >
                    <Text weight="bold" color="white">
                        {isSaving ? '...' : strings.confirmBtn(rows.length)}
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Shared modals */}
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
        </SafeAreaView>
    )
}

export default BatchReviewScreen

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: Colors.light,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 10,
    },
    headerCenter: {
        flex: 1,
        alignItems: 'center',
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingBottom: 8,
    },
    listContent: {
        paddingHorizontal: 16,
        paddingBottom: 16,
        gap: 10,
    },
    card: {
        backgroundColor: Colors.white,
        borderRadius: 14,
        padding: 12,
        borderWidth: 1,
        borderColor: Colors.sheetBorder,
        gap: 8,
    },
    cardTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    typeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
    },
    amountWrap: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 0.5,
        borderColor: Colors.sheetBorder,
        borderRadius: 8,
        paddingHorizontal: 10,
        backgroundColor: Colors.white,
    },
    amountInvalid: {
        borderColor: Colors.error,
    },
    amountInput: {
        flex: 1,
        fontFamily: 'Poppins-SemiBold',
        fontSize: 16,
        color: Colors.primary,
        paddingVertical: 8,
        marginLeft: 4,
    },
    descInput: {
        fontFamily: 'Poppins-Light',
        fontSize: 14,
        color: Colors.primary,
        borderWidth: 0.5,
        borderColor: Colors.sheetBorder,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
    },
    chipsRow: {
        flexDirection: 'row',
        gap: 8,
    },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: Colors.light,
        borderWidth: 0.5,
        borderColor: Colors.sheetBorder,
        maxWidth: '60%',
    },
    emptyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 40,
        gap: 12,
    },
    emptyText: {
        textAlign: 'center',
    },
    footer: {
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: Colors.light,
    },
    confirmBtn: {
        backgroundColor: Colors.secondary,
        borderRadius: 14,
        paddingVertical: 14,
        alignItems: 'center',
    },
    confirmBtnDisabled: {
        opacity: 0.4,
    },
})
