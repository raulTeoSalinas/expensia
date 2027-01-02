import { use, useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, StyleSheet, TextInput, View } from 'react-native'
import { router, Stack, useIsFocused, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated'
import * as SecureStore from 'expo-secure-store'
import { useQueryClient } from '@tanstack/react-query'
import Text from '@components/Text'
import Wordmark, { LogoMark } from '@components/Wordmark'
import ModalSelect from '@components/ModalSelect'
import ModalSelectCategory from '@components/ModalSelectCategory'
import ModalDate from '@components/ModalDate'
import ModalDelete from '@components/ModalDelete'
import SyncStatusRow from '@components/SyncStatusRow'
import {
    AmountInput,
    Glass,
    HapticPressable,
    Icon,
    LiquidOrb,
    MappedIcon,
    Screen,
    formatAmountInput,
    formatMoney,
    parseAmountInput,
    useKeyboardDoneVisible,
} from '@components/ui'
import getCurrentDate from '@utils/getCurrentDay'
import { es, en } from '@utils/languages'
import { formatDayHeader } from '@utils/dates'
import haptics from '@utils/haptics'
import { ExpensiaContext, ID_ALREADY_SAVED, PENDING_ALREADY_SAVED } from '@context/expensiaContext'
import { QK, useAccounts, useTransaction, useCustomCategories } from '@hooks/queries'
import { deletePendingPayment, pendingFormOpened } from '../services/applePayCapture'
import { matchesId } from '../services/aiContext'
import { endActivities } from '../modules/expensia-capture'
import Category, { PICKABLE_CATEGORIES, UNCATEGORIZED_ICON, isAdjustmentCategory } from '@utils/category'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import { sortCategoriesByDisplayName } from '@utils/sortCategoriesByDisplayName'
import { accountColorMap, accountInk, categoryColor, categoryInk, inkOn } from '@theme/colors'
import AccountTile from '@components/AccountTile'
import TransferDetail from '@components/TransferDetail'
import AdjustmentDetail from '@components/AdjustmentDetail'
import { cardPaymentHint, isTransferCategory } from '@utils/transfers'
import { useColors } from '@context/themeContext'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { countManualExpense, TENTH_EXPENSE_QUERY } from '@utils/tenthExpense'
import { hasPro } from '../services/subscriptionService'
import InstallmentsField, { draftMonths } from '@components/installments/InstallmentsField'
import CutoffSheet from '@components/installments/CutoffSheet'
import PlanCard from '@components/installments/PlanCard'
import PlanTag, { rowPlan } from '@components/installments/PlanTag'
import { showAlert } from '@utils/keyboard'
import {
    INSTALLMENT_CHOICES, baseInstallment, canHavePlan, hasPlan, interestOf, isValidInstallmentAmount, isValidInstallments,
    planSummary, storedInstallmentAmount,
} from '@utils/installments'
import { font, space } from '@theme/tokens'
import { useToolbarIcon } from '@utils/toolbarIcon'

// Editorial spec sheet: each field is a numbered small-caps label over a large value, set
// between hairlines instead of boxed into cards.
const Rule = ({ color, height = StyleSheet.hairlineWidth }) => {
    const colors = useColors()
    return <View style={{ height, backgroundColor: color ?? colors.separator }} />
}

function FieldLabel({ index, label }) {
    return (
        <View style={{ flexDirection: 'row', gap: space.s }}>
            <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 1.4, fontVariant: ['tabular-nums'] }}>
                {String(index).padStart(2, '0')}
            </Text>
            <Text variant="caption2" color="secondaryLabel" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>
                {label}
            </Text>
        </View>
    )
}

function Field({ index, label, value, icon, iconColor, iconInk, onPress }) {
    const colors = useColors()
    return (
        <HapticPressable
            onPress={onPress}
            pressScale={0.985}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${value}`}
            style={{ gap: space.s, paddingVertical: space.l }}
        >
            <FieldLabel index={index} label={label} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                {/* Same filled tile the pickers use, so the account/category keeps its color here too. */}
                {icon && iconColor ? (
                    <AccountTile icon={icon} color={iconColor} size={30} iconSize={16} ink={iconInk ?? inkOn(iconColor)} />
                ) : icon ? <MappedIcon name={icon} size={20} color={colors.label} /> : null}
                <Text variant="title2" weight="medium" numberOfLines={1} style={{ flex: 1, letterSpacing: -0.4 }}>{value}</Text>
                <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
            </View>
        </HapticPressable>
    )
}

// The nudge's brand mark: a touch larger than the 14 pt sentence so "xpens" matches its x-height,
// dropped so its baseline lines up with the text around it.
const NUDGE_MARK_SIZE = 15
const NUDGE_MARK_DROP = 4

/**
 * A quiet way into ExpensIA for a new transaction's form: the orb, one line, a chevron.
 * `pro`: the account can use the AI (to ExpensIA); otherwise it leads to the paywall.
 * `floating`: drawn as a glass capsule right above the keyboard (see KeyboardDone), where it is
 * rendered from the app's root, so it takes everything as props and uses no navigation hooks.
 */
function AiNudge({ copy, lang, pro, still, floating = false, onPress }) {
    const colors = useColors()
    const tag = lang === 'en' ? 'AI' : 'IA'
    const row = (
            <HapticPressable
                haptic="light"
                pressScale={0.98}
                onPress={onPress}
                accessibilityRole="button"
                accessibilityLabel={`${copy.lead}Expens${tag}${copy.end}`}
                accessibilityHint={pro ? copy.hintAi : copy.hintPro}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: floating ? space.m : space.s, paddingHorizontal: floating ? space.l : 0 }}
            >
                <LiquidOrb size={24} glow={false} still={still} />
                <Text variant="subhead" color="secondaryLabel" style={{ flex: 1 }}>
                    {copy.lead}
                    {/* The brand mark rides inline at the end of the sentence, so it wraps with the last
                        line; nudged down so "xpens" shares the sentence's baseline. */}
                    <View style={{ transform: [{ translateY: NUDGE_MARK_DROP }] }}>
                        <Wordmark ai size={NUDGE_MARK_SIZE} role="text" />
                    </View>
                </Text>
                <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
            </HapticPressable>
    )
    return (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)}>
            {floating ? <Glass interactive radius={22}>{row}</Glass> : row}
        </Animated.View>
    )
}

// Shrinks the hero amount as digits are added so it never wraps on a phone.
const amountSize = (v) => {
    const n = String(v ?? '').length
    return n > 10 ? 44 : n > 8 ? 52 : n > 6 ? 60 : 72
}

const LAST_ACCOUNT_KEYS = {
    i: 'expensia_last_account_income',
    e: 'expensia_last_account_expense',
}

const TransactionScreen = () => {
    const tbIcon = useToolbarIcon()
    const colors = useColors()
    const params = useLocalSearchParams()
    const route = { params }
    const { addTransaction, editTransaction, removeTransaction, settleInstallments, setCardDays, user } = use(ExpensiaContext)
    const { data: accounts = [] } = useAccounts()
    const { data: customCats = [], isSuccess: customCatsReady } = useCustomCategories()
    const qc = useQueryClient()

    // Guard to apply AI prefill exactly once (prevents re-applying when queries refresh)
    const prefillAppliedRef = useRef(false)
    // Last-used account IDs per type, loaded once from SecureStore on mount
    const lastUsedRef = useRef({ i: null, e: null })
    const [lastUsedLoaded, setLastUsedLoaded] = useState(false)
    const idTransactionClicked = route.params?.id ?? null
    const { data: existingTx } = useTransaction(idTransactionClicked)
    const strings = user?.language === 'en' ? en : es
    const { isLoggedIn } = useAuth()
    const { needsPro, canBuy, planReady, isGuest, subscription, lapsed } = useSubscription()
    const reduceMotion = useReducedMotion()
    const focused = useIsFocused()
    const headerHeight = useHeaderHeight()

    // The description, kept clear of the keyboard. The scroll view only brings its caret line right
    // to the keyboard's edge (automaticallyAdjustKeyboardInsets below); this lifts the whole field,
    // its padding included, once the keyboard is up and again as the text grows a line. Everything
    // is measured in the scroll content (the sheet's place on screen doesn't matter): the field's
    // bottom against the scroll offset plus the view's height, less the keyboard.
    const scrollRef = useRef(null)
    const noteInputRef = useRef(null)
    const box = useRef({ y: 0, view: 0, content: 0, fields: 0, note: 0, keyboard: 0 })
    const liftNote = () => {
        const { y, view, fields, note, keyboard } = box.current
        if (!keyboard || !noteInputRef.current?.isFocused()) return
        const overlap = fields + note + space.l - (y + view - keyboard)
        if (overlap > 0) scrollRef.current?.scrollTo({ y: y + overlap, animated: true })
    }
    useEffect(() => {
        const show = Keyboard.addListener('keyboardDidShow', (e) => {
            // Android: Screen already ends the scroll view at the keyboard and the system brings
            // the field into sight, so the keyboard covers none of what box.view measures
            box.current.keyboard = process.env.EXPO_OS === 'android' ? 0 : e.endCoordinates.height
            liftNote()
        })
        // Without the keyboard's room a short form can't stay scrolled that far: back to its end
        const hide = Keyboard.addListener('keyboardDidHide', () => {
            box.current.keyboard = 0
            const { y, view, content } = box.current
            const end = Math.max(0, content - view)
            if (y > end) scrollRef.current?.scrollTo({ y: end, animated: true })
        })
        return () => {
            show.remove()
            hide.remove()
        }
    }, []) // liftNote reads only refs
    const keyboardRow = useKeyboardDoneVisible()

    // Route params for AI prefill
    const prefillAmount          = route.params?.prefillAmount          ?? null
    const prefillAccountId       = route.params?.prefillAccountId       ?? null
    const prefillGlobalCategoryId = route.params?.prefillGlobalCategoryId ?? null
    const prefillCustomCategoryId = route.params?.prefillCustomCategoryId ?? null
    const prefillDescription     = route.params?.prefillDescription     ?? null
    const prefillDate            = route.params?.prefillDate            ?? null
    const prefillTranscript      = route.params?.prefillTranscript      ?? null
    // A chat draft a meses (services/chatDrafts formParams): its months ('0': the plan comes off)
    // and, with interest, its monthly payment
    const prefillInstallments    = route.params?.prefillInstallments    ?? null
    const prefillInstallmentAmount = route.params?.prefillInstallmentAmount ?? null
    // An Apple Pay payment from the "por completar" inbox: it carries local ids, not backend ones,
    // and saving it takes it out of the inbox
    const pendingId              = route.params?.pendingId              ?? null
    const prefillLocalAccountId  = route.params?.prefillLocalAccountId  ?? null
    const prefillLocalCustomCategoryId = route.params?.prefillLocalCustomCategoryId ?? null
    // Its currency when Wallet showed another one than pesos ("USD"): the amount came as it was
    const pendingCurrency        = route.params?.pendingCurrency        ?? null
    // A chat draft opened here (Editar): its id becomes the new row's, so saving it here and from
    // its card can't make two (services/chatDrafts)
    const draftId                = route.params?.draftId                ?? null
    const isFromIA               = prefillTranscript != null
    // True for both voice (has transcript) and image/PDF (no transcript but has other prefill data)
    const hasAIPrefill           = isFromIA || pendingId != null || prefillAmount != null || prefillGlobalCategoryId != null || prefillCustomCategoryId != null
    // Editing with values to lay on top of the row (a chat draft's changes): any of them counts
    const hasEditPrefill         = !!idTransactionClicked && (hasAIPrefill || prefillAccountId != null || prefillDate != null || prefillDescription != null || route.params?.typeTrans != null || prefillInstallments != null || prefillInstallmentAmount != null)
    // While this form shows an inbox payment, a second link to it comes back here (applePayCapture)
    useEffect(() => (pendingId ? pendingFormOpened(pendingId) : undefined), [pendingId])

    // Load last-used account IDs from SecureStore once on mount
    useEffect(() => {
        Promise.all([
            SecureStore.getItemAsync(LAST_ACCOUNT_KEYS.i),
            SecureStore.getItemAsync(LAST_ACCOUNT_KEYS.e),
        ]).then(([incomeId, expenseId]) => {
            // Account ids are TEXT (UUIDs) in SQLite — keep them as strings
            lastUsedRef.current = {
                i: incomeId || null,
                e: expenseId || null,
            }
            setLastUsedLoaded(true)
        }).catch(() => {
            setLastUsedLoaded(true)
        })
    }, [])

    const [modalDeleteTranVisible, setModalDeleteTranVisible] = useState(false)
    const [modalSelectVisible, setModalSelectVisible] = useState(false)
    const [modalSelectCategoryVisible, setModalSelectCategoryVisible] = useState(false)

    const [selectedValue, setSelectedValue] = useState(null)
    const [selectedCategory, setSelectedCategory] = useState(null)
    const [typeTrans, setTypeTrans] = useState(idTransactionClicked ? null : (route.params?.typeTrans ?? null))

    const [modalDateVisible, setModalDateVisible] = useState(false)
    const [selectedDate, setSelectedDate] = useState(prefillDate ?? route.params?.date ?? getCurrentDate())
    const [txtDescription, setTxtDescription] = useState(prefillDescription ?? '')
    const [text, setText] = useState('')
    const [isSaving, setIsSaving] = useState(false)
    const [txtEmpyLoad, setTxtEmptyLoad] = useState(true)
    const [prefilled, setPrefilled] = useState(false)
    // Whether the account, category or date was picked by hand (the ExpensIA row hides then)
    const [picked, setPicked] = useState(false)
    // Compras a meses: the form's plan (InstallmentsField), the cutoff sheet when the card has no
    // cutoff day yet (save waits on it), or when changing it from the plan's detail
    const [plan, setPlan] = useState({ on: false, months: 12, other: false, otherText: '', monthlyText: '' })
    const [planError, setPlanError] = useState(null)
    const [cutoffSheet, setCutoffSheet] = useState(null) // null | 'save' | 'edit'
    const changePlan = (patch) => {
        setPlanError(null)
        setPlan((p) => ({ ...p, ...patch }))
    }

    // Resolved last-used account object for the current type (null if deleted or not set)
    const lastUsedAccount = useMemo(() => {
        if (!lastUsedLoaded || !typeTrans || !accounts.length) return null
        const lastId = lastUsedRef.current[typeTrans]
        if (lastId == null) return null
        return accounts.find((a) => a.id === lastId) ?? null
    }, [accounts, typeTrans, lastUsedLoaded])

    // AI prefill — fires exactly once when all required data is ready.
    // Using a ref guard prevents re-applying if queries refresh in the background
    // (which used to reset the amount field mid-editing and cause category race conditions).
    // Editing with a prefill (a chat draft whose row changed since): it goes on top of the row,
    // once the row has filled the form
    useEffect(() => {
        if (!hasAIPrefill && !hasEditPrefill) return
        if (idTransactionClicked && !prefilled) return
        if (prefillAppliedRef.current) return
        if (!accounts.length) return  // wait for accounts
        // If the AI suggested a custom category, wait until customCats has finished loading
        if ((prefillCustomCategoryId || prefillLocalCustomCategoryId) && !customCatsReady) return

        prefillAppliedRef.current = true

        if (idTransactionClicked) {
            if (route.params?.typeTrans) setTypeTrans(route.params.typeTrans)
            if (prefillDate) setSelectedDate(prefillDate)
            if (prefillDescription != null) setTxtDescription(prefillDescription)
        }

        if (prefillAmount != null) {
            const formatted = String(prefillAmount).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
            setText(formatted)
        }

        if (prefillGlobalCategoryId) {
            // A transfer category isn't offered by hand: the form keeps no category, and the
            // card payment hint (below) offers the payment instead
            const cat = PICKABLE_CATEGORIES.find((c) => c.id === prefillGlobalCategoryId)
            if (cat) setSelectedCategory(cat)
        } else if (prefillCustomCategoryId || prefillLocalCustomCategoryId) {
            const cat = customCats.find((c) => (prefillLocalCustomCategoryId ? c.id === prefillLocalCustomCategoryId : matchesId(c, prefillCustomCategoryId)))
            if (cat) setSelectedCategory({ id: cat.id, nameEN: cat.name, nameES: cat.name, type: cat.type, icon: cat.icon, color: cat.color ?? null, isCustom: true })
        }

        if (prefillAccountId || prefillLocalAccountId) {
            const acc = accounts.find((a) => (prefillLocalAccountId ? a.id === prefillLocalAccountId : matchesId(a, prefillAccountId)))
            if (acc) setSelectedValue(acc)
        }

        // A draft a meses: "A meses" on with its months (and its monthly payment with interest),
        // or off when the draft takes the plan off. Only the monthly payment: on the row's plan.
        const monthlyText = prefillInstallmentAmount != null ? formatAmountInput(String(prefillInstallmentAmount)) ?? '' : ''
        if (prefillInstallments != null) {
            const n = Number(prefillInstallments)
            const listed = INSTALLMENT_CHOICES.includes(n)
            if (n >= 2) setPlan({ on: true, months: listed ? n : 12, other: !listed, otherText: listed ? '' : String(n), monthlyText })
            else setPlan((p) => ({ ...p, on: false }))
        } else if (prefillInstallmentAmount != null) {
            setPlan((p) => ({ ...p, monthlyText }))
        }
    }, [accounts, customCats, customCatsReady, hasAIPrefill, hasEditPrefill, idTransactionClicked, prefilled,
        prefillAmount, prefillGlobalCategoryId, prefillCustomCategoryId, prefillAccountId,
        prefillLocalAccountId, prefillLocalCustomCategoryId])

    // Default category for new non-AI transactions (first global alphabetically).
    useEffect(() => {
        if (!typeTrans || idTransactionClicked) return
        if (hasAIPrefill) return  // AI prefill effect handles category in that case

        const lang = user?.language === 'en' ? 'en' : 'es'
        const globalsSorted = sortCategoriesByDisplayName(
            PICKABLE_CATEGORIES.filter((c) => c.type === typeTrans),
            lang
        )
        const firstGlobal = globalsSorted[0] ?? null

        const customForType = customCats
            .filter((c) => c.type === typeTrans)
            .map((c) => ({
                id: c.id,
                nameEN: c.name,
                nameES: c.name,
                type: c.type,
                icon: c.icon,
                color: c.color ?? null,
                isCustom: true,
            }))

        setSelectedCategory((prev) => {
            if (!prev) return firstGlobal
            const prevStillValid =
                globalsSorted.some((c) => c.id === prev.id) ||
                customForType.some((c) => c.id === prev.id)
            if (prevStillValid) return prev
            return firstGlobal
        })
    }, [typeTrans, customCats, user?.language, idTransactionClicked, hasAIPrefill])

    // Pre-fill for edit mode — runs when existingTx loads from DB
    useEffect(() => {
        if (!existingTx || prefilled) return
        setPrefilled(true)

        setTypeTrans(existingTx.type)
        setText(formatAmountInput(String(existingTx.amount)) ?? String(existingTx.amount))
        setSelectedDate(existingTx.date)
        setTxtDescription(existingTx.description ?? '')
        if (hasPlan(existingTx)) {
            const n = Number(existingTx.installments)
            const typed = existingTx.installmentAmount != null ? Number(existingTx.installmentAmount) : null
            const withInterest = typed != null && interestOf(Number(existingTx.amount), n, typed) > 0
            setPlan({
                on: true,
                months: INSTALLMENT_CHOICES.includes(n) ? n : 12,
                other: !INSTALLMENT_CHOICES.includes(n),
                otherText: INSTALLMENT_CHOICES.includes(n) ? '' : String(n),
                monthlyText: withInterest ? formatAmountInput(String(typed)) ?? '' : '',
            })
        }

        const account = accounts.find(a => a.id === existingTx.accountId)
        if (account) setSelectedValue(account)

        if (existingTx.globalCategoryId) {
            const cat = Category.find(c => c.id === existingTx.globalCategoryId)
            setSelectedCategory(cat ?? null)
        } else if (existingTx.customCategoryId) {
            setSelectedCategory({
                id: existingTx.customCategoryId,
                nameEN: existingTx.customCategoryName ?? existingTx.customCategoryId,
                nameES: existingTx.customCategoryName ?? existingTx.customCategoryId,
                type: existingTx.customCategoryType ?? existingTx.type,
                icon: existingTx.customCategoryIcon ?? 'shape',
                color: existingTx.customCategoryColor ?? null,
                isCustom: true,
            })
        }

    }, [existingTx, accounts])

    // Default account: last-used for this type (or first alphabetically) for non-AI / non-edit.
    // AI prefill account is set in the unified AI prefill effect above and always wins.
    useEffect(() => {
        if (!accounts.length || idTransactionClicked) return
        if (hasAIPrefill && (prefillAccountId || prefillLocalAccountId)) return  // AI prefill effect handles this
        // An Apple Pay payment whose card matched no account: the user picks it, no guess
        if (pendingId) return
        if (!lastUsedLoaded) return  // wait for SecureStore read to avoid flickering

        setSelectedValue((prev) => {
            const sorted = sortAccountsByName(accounts)
            const first = sorted[0] ?? null
            if (!prev) {
                // Try last-used for this transaction type; fall back if deleted
                const lastId = typeTrans ? lastUsedRef.current[typeTrans] : null
                if (lastId != null) {
                    const lastAcc = accounts.find((a) => a.id === lastId)
                    if (lastAcc) return lastAcc
                }
                return first
            }
            if (!accounts.some((a) => a.id === prev.id)) return first
            return prev
        })
    }, [accounts, idTransactionClicked, hasAIPrefill, prefillAccountId, prefillLocalAccountId, pendingId, typeTrans, lastUsedLoaded])

    // Opened from the Lock Screen with the app closed, the form is the only screen: leave to Summary
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/(summary)'))

    const handleChangeText = (value) => {
        setTxtEmptyLoad(true)
        setText(value)
    }

    const onPressDelete = async () => {
        await removeTransaction(idTransactionClicked)
        haptics.warning()
        leave()
    }

    // An inbox payment can be discarded from its form too (with only one, Summary opens it here and
    // never shows the list's trash). Like the list, it asks on the button itself: the first tap turns
    // it into a red Discard, the second takes it out of the inbox and ends its Live Activity. Nothing
    // is saved, so no transaction is made and no balance moves. The X still keeps it pending.
    const [confirmDiscard, setConfirmDiscard] = useState(false)
    useEffect(() => {
        if (!confirmDiscard) return
        const timer = setTimeout(() => setConfirmDiscard(false), 4000)
        return () => clearTimeout(timer)
    }, [confirmDiscard])
    const discardPending = async () => {
        setConfirmDiscard(false)
        haptics.warning()
        await deletePendingPayment(pendingId).catch(() => {})
        qc.invalidateQueries({ queryKey: QK.pendingPayments })
        leave()
    }

    // A plan only on an expense in a credit card (not a transfer or an adjustment)
    const planAllowed = canHavePlan({
        type: typeTrans,
        account: selectedValue,
        globalCategoryId: selectedCategory && !selectedCategory.isCustom ? selectedCategory.id : null,
    })
    const planOn = plan.on && planAllowed
    const formatMoneyText = (n) => formatMoney(n)
    // The plan this row already has, left as it was, on the same card: it is kept as the server
    // keeps it, without asking for a cutoff day the card may no longer have (a finished plan whose
    // cutoff day was taken off shows only its tag)
    const keptPlanAsIs = (() => {
        if (!planOn || !idTransactionClicked || !existingTx || !hasPlan(existingTx)) return false
        if (existingTx.accountId !== selectedValue?.id) return false
        const n = Number(existingTx.installments)
        const stored = existingTx.installmentAmount != null ? Number(existingTx.installmentAmount) : null
        const shown = stored != null && interestOf(Number(existingTx.amount), n, stored) > 0 ? stored : null
        const typed = plan.monthlyText ? parseAmountInput(plan.monthlyText) : null
        return draftMonths(plan) === n && (typed ?? null) === shown
    })()

    // skipPlan: "Ahora no" on the cutoff sheet saves it as a regular expense; cutoffKnown: the
    // card's cutoff day was just saved there (the accounts query may not have it yet)
    const handleSaveAndGoBack = async ({ skipPlan = false, cutoffKnown = !!selectedValue?.cutoffDay } = {}) => {
        if (text === '' || text === '.' || !parseAmountInput(text)) {
            setTxtEmptyLoad(true)
            requestAnimationFrame(() => setTxtEmptyLoad(false))
            return
        }
        if (!selectedValue?.id) {
            // No account yet (an Apple Pay payment whose card matched none): ask for it
            haptics.warning()
            setModalSelectVisible(true)
            return
        }
        if (pendingId && !selectedCategory) {
            // An Apple Pay payment comes without a category: ask for it, never a silent default
            haptics.warning()
            setModalSelectCategoryVisible(true)
            return
        }
        const amount = text.replace(/,/g, '')

        const isGlobalCat = selectedCategory && Category.some(c => c.id === selectedCategory.id)
        const globalCategoryId = isGlobalCat ? selectedCategory.id : null
        const customCategoryId = !isGlobalCat && selectedCategory ? selectedCategory.id : null

        // The plan (compras a meses): checked here, and a card without a cutoff day asks for it
        // first (the cutoff sheet saves it and comes back here, or saves a regular expense)
        let planToSave = null
        if (planOn && !skipPlan) {
            const n = draftMonths(plan)
            const price = parseFloat(amount)
            if (!isValidInstallments(n)) {
                haptics.error()
                setPlanError(strings.installments.invalidMonths)
                return
            }
            const typed = plan.monthlyText ? parseAmountInput(plan.monthlyText) : null
            if (typed != null && !isValidInstallmentAmount(price, n, typed)) {
                haptics.error()
                setPlanError(strings.installments.invalidMonthly(formatMoneyText(baseInstallment(price, n)), formatMoneyText(price)))
                return
            }
            if (!cutoffKnown && keptPlanAsIs) {
                planToSave = undefined // kept as it is (editTransaction)
            } else if (!cutoffKnown) {
                haptics.light()
                setCutoffSheet('save')
                return
            } else {
                planToSave = { installments: n, installmentAmount: storedInstallmentAmount(price, n, typed) }
            }
        }
        setIsSaving(true)

        try {
            if (!idTransactionClicked) {
                try {
                    // An inbox payment leaves the inbox in the same SQLite transaction
                    await addTransaction({
                        id: draftId ?? undefined,
                        type: typeTrans,
                        amount,
                        accountId: selectedValue.id,
                        date: selectedDate,
                        globalCategoryId,
                        customCategoryId,
                        description: txtDescription,
                        pendingId,
                        plan: planToSave,
                    })
                } catch (e) {
                    // The chat draft was already saved from its card: nothing to add
                    if (e?.message === ID_ALREADY_SAVED) {
                        leave()
                        return
                    }
                    // Already saved from another form for the same payment: nothing to add
                    if (e?.message !== PENDING_ALREADY_SAVED) throw e
                    qc.invalidateQueries({ queryKey: QK.pendingPayments })
                    endActivities([String(pendingId)])
                    leave()
                    return
                }
                // An expense typed by hand (not ExpensIA's, not an Apple Pay payment) counts toward
                // the one-time "Dicta el siguiente" card on Home, for someone who never had Pro
                if (typeTrans === 'e' && !hasAIPrefill && !pendingId) {
                    void countManualExpense(!hasPro(subscription) && !lapsed)
                        .then((changed) => changed && qc.invalidateQueries({ queryKey: TENTH_EXPENSE_QUERY }))
                        .catch(() => {})
                }
            } else {
                await editTransaction(idTransactionClicked, {
                    type: typeTrans,
                    amount,
                    accountId: selectedValue.id,
                    date: selectedDate,
                    globalCategoryId,
                    customCategoryId,
                    description: txtDescription,
                    // Set, changed or taken off here; off too when the row can no longer carry it
                    plan: planToSave,
                })
            }
            // Persist last-used account for this type (fire-and-forget, never blocks save)
            if (typeTrans && selectedValue?.id) {
                SecureStore.setItemAsync(
                    LAST_ACCOUNT_KEYS[typeTrans],
                    String(selectedValue.id)
                ).catch(() => {})
            }
            if (pendingId) {
                qc.invalidateQueries({ queryKey: QK.pendingPayments })
                // Saved: its Live Activity is done
                endActivities([String(pendingId)])
            }
            haptics.success()
            leave()
        } finally {
            setIsSaving(false)
        }
    }

    const lang = user?.language === 'en' ? 'en' : 'es'
    const t = strings.transactionScreen
    const isIncome = typeTrans === 'i'
    const tone = isIncome ? colors.income : colors.expense
    const title = idTransactionClicked
        ? (isIncome ? t.editIncome : t.editExpense)
        : (isIncome ? t.newIncome : t.newExpense)
    // No category yet (saved by the MCP, ExpensIA's chat or the screenshot review, or an Apple Pay payment): says so
    const categoryName = selectedCategory ? (lang === 'en' ? selectedCategory.nameEN : selectedCategory.nameES) : strings.uncategorized.name

    // A transfer or card payment isn't edited here: its two halves go together (TransferDetail)
    if (existingTx && isTransferCategory(existingTx.globalCategoryId)) {
        return <TransferDetail tx={existingTx} accounts={accounts} strings={strings} lang={lang} />
    }
    // Nor a balance adjustment: it only says the balance was squared that day (deleting it undoes it)
    if (existingTx && isAdjustmentCategory(existingTx.globalCategoryId)) {
        return <AdjustmentDetail tx={existingTx} accounts={accounts} strings={strings} lang={lang} />
    }

    // A new expense that looks like paying a card (category "Deudas", "pago", "tarjeta", "tdc", a
    // card's name, or ExpensIA calling it a transfer) offers to record it as the payment instead
    const paymentHint = !idTransactionClicked
        ? cardPaymentHint({
            type: typeTrans,
            globalCategoryId: selectedCategory && !selectedCategory.isCustom ? selectedCategory.id : prefillGlobalCategoryId,
            description: txtDescription,
            accounts,
        })
        : null
    const recordAsPayment = () => {
        haptics.light()
        const value = parseAmountInput(text)
        const card = paymentHint?.card ?? (selectedValue?.isCC ? selectedValue : null)
        router.replace({
            pathname: '/pay',
            params: {
                ...(value ? { amount: String(value) } : {}),
                ...(selectedValue && !selectedValue.isCC ? { fromId: String(selectedValue.id) } : {}),
                ...(card ? { toId: String(card.id) } : {}),
            },
        })
    }

    // ExpensIA from the form: only for a new transaction typed by hand, while nothing has been
    // written or picked yet (leaving loses nothing), and for an account that can use the AI or
    // buy Pro. Without an account too (pay first, account later): no Pro leads to the paywall, Pro
    // on the invisible account to ExpensIA.
    const aiPro = (isLoggedIn || isGuest) && !needsPro
    const showAiNudge = !idTransactionClicked && !hasAIPrefill && !pendingId && planReady
        && (aiPro || canBuy) && !text && !txtDescription.trim() && !picked
    // While the amount's keyboard is up the row rides right above it (where the bottom of the form
    // is hidden); otherwise it sits at the end of the form. Never both.
    const aiNudge = (floating) => (
        <AiNudge copy={t.aiNudge} lang={lang} pro={aiPro} still={reduceMotion || !focused} floating={floating} onPress={openAi} />
    )
    const openAi = () => {
        Keyboard.dismiss()
        if (aiPro) router.replace('/ai-transactions')
        else router.push({ pathname: '/paywall', params: { source: 'form' } })
    }

    // The saved plan's detail (edit mode): from the row as stored, on its card's cutoff day now
    const planCard = idTransactionClicked && existingTx && hasPlan(existingTx)
        ? accounts.find((a) => a.id === existingTx.accountId) ?? null
        : null
    // A plan that saving would take off: the row moved to an account that isn't a card, or to income
    const planDropped = idTransactionClicked && existingTx && hasPlan(existingTx) && !planAllowed
    // (hidden while it's about to go: only the warning below speaks of it then)
    const savedPlan = planCard && !planDropped ? planSummary(existingTx, planCard.cutoffDay, getCurrentDate()) : null
    // Its tag needs no cutoff day: a plan on a card without one shows only this
    const tagPlan = planCard && !planDropped ? rowPlan(existingTx) : null
    const settle = () => {
        haptics.warning()
        showAlert(strings.installments.settleTitle, strings.installments.settleBody, [
            { text: strings.installments.cancel, style: 'cancel' },
            {
                text: strings.installments.settleConfirm,
                isPreferred: true,
                onPress: () => {
                    settleInstallments(existingTx.id, getCurrentDate()).then(() => haptics.success()).catch(() => {})
                },
            },
        ])
    }
    const saveCardDays = async (days) => {
        const mode = cutoffSheet
        const card = mode === 'edit' ? planCard : selectedValue
        if (!card) return
        try {
            await setCardDays(card.id, days)
        } catch {
            return // the toast said it failed; the sheet stays to try again
        }
        setCutoffSheet(null)
        if (mode === 'save') {
            setSelectedValue((v) => (v && v.id === card.id ? { ...v, ...days } : v))
            handleSaveAndGoBack({ cutoffKnown: !!days.cutoffDay })
        } else {
            haptics.success()
        }
    }

    return (
        // The scroll view makes room for the keyboard and brings the focused field above it (the
        // description, on a small phone too). The header's height goes in as padding rather than an
        // automatic inset: the keyboard's scroll clamps at offset 0, and with an automatic inset the
        // resting offset is negative, so every keyboard change pushed the form up under the header.
        <Screen
            ref={scrollRef}
            onScroll={(e) => { box.current.y = e.nativeEvent.contentOffset.y }}
            scrollEventThrottle={16}
            onLayout={(e) => { box.current.view = e.nativeEvent.layout.height }}
            onContentSizeChange={(_w, h) => { box.current.content = h }}
            automaticallyAdjustKeyboardInsets
            contentInsetAdjustmentBehavior="never"
            scrollIndicatorInsets={{ top: headerHeight }}
            contentStyle={{ gap: space.xxl, paddingTop: headerHeight + space.l }}
        >
            <Stack.Screen options={{ title: '' }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel="Close" onPress={() => { haptics.light(); leave() }} />
            </Stack.Toolbar>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    icon={tbIcon('checkmark', 'check')}
                    variant="prominent"
                    tintColor={isIncome ? colors.incomeStrong : colors.expenseStrong}
                    disabled={isSaving}
                    accessibilityLabel={t.saveBtn}
                    onPress={() => handleSaveAndGoBack()}
                />
            </Stack.Toolbar>

            {/* Masthead: what this is, then the amount set large */}
            <View style={{ gap: space.m }}>
                {typeTrans ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                        <Icon name={isIncome ? 'arrow.down.left' : 'arrow.up.right'} md={isIncome ? 'south_west' : 'north_east'} size={12} color={tone} weight="bold" />
                        <Text variant="caption2" style={{ color: tone, letterSpacing: 1.6, textTransform: 'uppercase' }}>{title}</Text>
                        {tagPlan ? <PlanTag months={tagPlan.months} withInterest={tagPlan.withInterest} style={{ marginLeft: space.xs }} /> : null}
                    </View>
                ) : null}
                <AmountInput
                    value={text}
                    onChangeText={handleChangeText}
                    error={!txtEmpyLoad}
                    color={tone}
                    autoFocus={!idTransactionClicked && !hasAIPrefill}
                    accessory={showAiNudge ? aiNudge(true) : null}
                    size={amountSize(text)}
                    align="left"
                />
                <Rule color={tone} height={2} />
                {pendingCurrency ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                        <Icon name="exclamationmark.triangle.fill" md="warning" size={14} color={colors.warning} />
                        <Text variant="footnote" weight="medium" style={{ flex: 1 }}>
                            {strings.applePay.foreignCurrency.replace('{currency}', pendingCurrency)}
                        </Text>
                    </View>
                ) : null}
            </View>

            {isFromIA ? (
                <View style={{ flexDirection: 'row', gap: space.m }}>
                    <View style={{ width: 2, borderRadius: 1, backgroundColor: colors.tint }} />
                    <View style={{ flex: 1, gap: space.s }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <LogoMark size={14} />
                            <Text variant="caption2" color="tint" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>{t.iaBannerLabel}</Text>
                        </View>
                        <Text variant="title3" weight="normal" style={{ fontStyle: 'italic', lineHeight: 26 }}>“{prefillTranscript}”</Text>
                    </View>
                </View>
            ) : null}

            {savedPlan ? (
                <PlanCard
                    summary={savedPlan}
                    cardName={planCard.name}
                    cutoffDay={planCard.cutoffDay}
                    onSettle={settle}
                    onUndoSettle={() => settleInstallments(existingTx.id, null).then(() => haptics.success()).catch(() => {})}
                    onEditCutoff={() => setCutoffSheet('edit')}
                />
            ) : null}

            <View onLayout={(e) => { box.current.fields = e.nativeEvent.layout.y }}>
                <Field
                    index={1}
                    label={t.accountLabel}
                    value={selectedValue?.name ?? '—'}
                    icon={selectedValue?.icon || 'bank'}
                    iconColor={selectedValue ? accountColorMap(accounts).get(selectedValue.id) : undefined}
                    iconInk={selectedValue ? accountInk(selectedValue) : undefined}
                    onPress={() => setModalSelectVisible(true)}
                />
                <Rule />
                <Field
                    index={2}
                    label={t.categoryLabel}
                    value={categoryName}
                    icon={selectedCategory ? selectedCategory.icon || 'shape-outline' : UNCATEGORIZED_ICON}
                    iconColor={selectedCategory ? categoryColor(selectedCategory) : colors.uncategorized}
                    iconInk={selectedCategory ? categoryInk(selectedCategory) : inkOn(colors.uncategorized)}
                    onPress={() => setModalSelectCategoryVisible(true)}
                />
                <Rule />
                <Field index={3} label={t.dateLabel} value={formatDayHeader(selectedDate, lang)} onPress={() => setModalDateVisible(true)} />
                <Rule />
                {planAllowed ? (
                    <>
                        <InstallmentsField
                            index={4}
                            draft={plan}
                            onChange={changePlan}
                            price={parseAmountInput(text) || 0}
                            date={selectedDate}
                            cutoffDay={selectedValue?.cutoffDay ?? null}
                            keptWithoutCutoff={keptPlanAsIs && !selectedValue?.cutoffDay}
                            error={planError}
                        />
                        <Rule />
                    </>
                ) : planDropped ? (
                    <>
                        <View style={{ flexDirection: 'row', gap: space.s, paddingVertical: space.l }}>
                            <Icon name="exclamationmark.triangle.fill" md="warning" size={14} color={colors.warning} />
                            <Text variant="footnote" weight="medium" style={{ flex: 1 }}>{strings.installments.planDropped}</Text>
                        </View>
                        <Rule />
                    </>
                ) : null}
                <View
                    onLayout={(e) => {
                        const { y, height } = e.nativeEvent.layout
                        box.current.note = y + height
                        liftNote()
                    }}
                    style={{ gap: space.s, paddingTop: space.l, paddingBottom: space.l }}
                >
                    <FieldLabel index={planAllowed ? 5 : 4} label={t.noteLabel} />
                    <TextInput
                        ref={noteInputRef}
                        value={txtDescription}
                        onChangeText={setTxtDescription}
                        placeholder={t.descriptionPlaceholder}
                        placeholderTextColor={colors.tertiaryLabel}
                        selectionColor={colors.tint}
                        multiline
                        maxLength={125}
                        blurOnSubmit
                        returnKeyType="done"
                        accessibilityLabel={t.noteLabel}
                        style={{ color: colors.label, fontSize: 19, lineHeight: 26, padding: 0, minHeight: 28, ...font('400') }}
                    />
                </View>
                <Rule />
            </View>

            {paymentHint ? (
                <View
                    style={{
                        gap: space.s,
                        padding: space.l,
                        borderRadius: 20,
                        borderCurve: 'continuous',
                        borderWidth: 1,
                        borderColor: colors.tint,
                        backgroundColor: colors.tintWash,
                    }}
                >
                    <Text variant="headline">{strings.payments.hintTitle}</Text>
                    <Text variant="subhead" color="secondaryLabel">{strings.payments.hintBody}</Text>
                    <HapticPressable
                        haptic="none"
                        pressScale={0.96}
                        onPress={recordAsPayment}
                        accessibilityRole="button"
                        style={{ alignSelf: 'flex-start', marginTop: space.xs, paddingHorizontal: space.l, height: 38, justifyContent: 'center', borderRadius: 19, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
                    >
                        <Text variant="subhead" weight="bold" style={{ color: colors.onTint }}>{strings.payments.hintBtn}</Text>
                    </HapticPressable>
                </View>
            ) : null}

            {showAiNudge && !keyboardRow ? aiNudge(false) : null}

            {idTransactionClicked && existingTx ? (
                <SyncStatusRow entity="transaction" localId={existingTx.id} syncStatus={existingTx.syncStatus} />
            ) : null}

            {idTransactionClicked ? (
                <HapticPressable
                    haptic="none"
                    pressScale={0.97}
                    onPress={() => setModalDeleteTranVisible(true)}
                    accessibilityRole="button"
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', paddingVertical: space.s }}
                >
                    <Icon name="trash" md="delete" size={15} color={colors.danger} />
                    <Text variant="callout" weight="medium" color="danger">{t.deleteBtn}</Text>
                </HapticPressable>
            ) : null}

            {pendingId && !idTransactionClicked ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, alignSelf: 'flex-start' }}>
                    {confirmDiscard ? (
                        <>
                            <HapticPressable
                                haptic="none"
                                pressScale={0.97}
                                hitSlop={8}
                                onPress={discardPending}
                                accessibilityRole="button"
                                accessibilityLabel={strings.applePay.discard}
                                accessibilityHint={strings.applePay.discardDesc}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, backgroundColor: colors.danger, borderRadius: 999, paddingHorizontal: space.m, paddingVertical: space.s }}
                            >
                                <Icon name="trash" md="delete" size={15} color="#ffffff" />
                                <Text variant="callout" weight="semibold" style={{ color: '#ffffff' }}>{strings.applePay.discard}</Text>
                            </HapticPressable>
                            <Text variant="footnote" color="secondaryLabel" style={{ flexShrink: 1 }}>{strings.applePay.discardDesc}</Text>
                        </>
                    ) : (
                        <HapticPressable
                            haptic="selection"
                            pressScale={0.97}
                            onPress={() => setConfirmDiscard(true)}
                            accessibilityRole="button"
                            accessibilityLabel={strings.applePay.discard}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.s }}
                        >
                            <Icon name="trash" md="delete" size={15} color={colors.danger} />
                            <Text variant="callout" weight="medium" color="danger">{strings.applePay.discard}</Text>
                        </HapticPressable>
                    )}
                </View>
            ) : null}

            <ModalSelectCategory
                modalVisible={modalSelectCategoryVisible}
                setModalVisible={setModalSelectCategoryVisible}
                selectedValue={selectedCategory}
                handleSelectedModal={(c) => { setPicked(true); setSelectedCategory(c) }}
                type={typeTrans}
            />
            <ModalSelect
                modalVisible={modalSelectVisible}
                setModalVisible={setModalSelectVisible}
                data={accounts}
                selectedValue={selectedValue ?? {}}
                handleSelectedModal={(a) => { setPicked(true); setSelectedValue(a) }}
                lastUsedAccount={lastUsedAccount}
            />
            <ModalDate
                modalVisible={modalDateVisible}
                setModalVisible={setModalDateVisible}
                selectedDate={selectedDate}
                setSelectedDate={(d) => { setPicked(true); setSelectedDate(d) }}
                title={t.dateLabel}
            />
            <CutoffSheet
                visible={cutoffSheet != null}
                onClose={() => setCutoffSheet(null)}
                cardName={(cutoffSheet === 'edit' ? planCard?.name : selectedValue?.name) ?? ''}
                cutoffDay={(cutoffSheet === 'edit' ? planCard?.cutoffDay : selectedValue?.cutoffDay) ?? null}
                dueDay={(cutoffSheet === 'edit' ? planCard?.dueDay : selectedValue?.dueDay) ?? null}
                saveLabel={cutoffSheet === 'edit' ? strings.installments.saveDays : undefined}
                onSave={saveCardDays}
                onSkip={cutoffSheet === 'save' ? () => { setCutoffSheet(null); handleSaveAndGoBack({ skipPlan: true }) } : undefined}
            />
            <ModalDelete
                title={strings.modalDelete.titleDeleteTran}
                description={strings.modalDelete.descriptionDeleteTran}
                modalVisible={modalDeleteTranVisible}
                setModalVisible={setModalDeleteTranVisible}
                onPressDelete={onPressDelete}
            />
        </Screen>
    )
}

export default TransactionScreen
