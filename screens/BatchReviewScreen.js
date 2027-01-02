import { use, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, TextInput, View } from 'react-native'
import { HeaderHeightContext } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Easing, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import ModalDate from '@components/ModalDate'
import ModalSelectCategory from '@components/ModalSelectCategory'
import ModalConfirm from '@components/ModalConfirm'
import ModalSelect from '@components/ModalSelect'
import AccountTile from '@components/AccountTile'
import CutoffSheet from '@components/installments/CutoffSheet'
import PlanTag, { rowPlan } from '@components/installments/PlanTag'
import { signedAmount } from '@components/AccountSheet'
import { Button, ColorTile, Glass, HapticPressable, Icon, Money, formatMoney, screenBackground, useKeyboardDone } from '@components/ui'
import Category from '@utils/category'
import { peek, release } from '@utils/routeHandoff'
import haptics from '@utils/haptics'
import { ExpensiaContext } from '@context/expensiaContext'
import { useAccounts, useCustomCategories } from '@hooks/queries'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { formatDayHeader, formatLocalDate } from '@utils/dates'
import { canHavePlan, importedPlan, statementDays } from '@utils/installments'
import { showAlert } from '@utils/keyboard'
import { matchesId } from '../services/aiContext'
import { adjustmentDelta, freshLists } from '../services/chatDrafts'
import {
  closingFor,
  duplicateIds,
  hasPeriodEnd,
  importItems,
  isCardPayment,
  isChecked,
  keepPicks,
  localDuplicates,
  netAfter,
  savedIds,
  statementCheck,
  statementTarget,
} from '../services/chatBatch'
import { accountColorMap, accountInk, categoryColor, categoryInk, inkOn } from '@theme/colors'
import { useColors } from '@context/themeContext'
import { font, radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'
import { useToolbarIcon } from '@utils/toolbarIcon'

const NO_DRAFTS = []
// The account picker's target when it moves the whole batch (otherwise a row's localKey)
const WHOLE_BATCH = 'whole-batch'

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

// After the chat's batch is saved: when the statement's closing balance still doesn't match the
// account's balance at the period's end, the same adjustment as Editar cuenta (#30), dated today.
// Rows after the period (other than the batch's) don't count, so it never undoes them. Resolves
// once the user answers.
async function offerStatementAdjustment(statement, statementAccount, draftIds, addTransaction, ta) {
  if (!statement || !statementAccount || statement.closingBalance == null || !hasPeriodEnd(statement)) return
  const fresh = await freshLists().catch(() => null)
  const account = fresh?.accounts.find((a) => String(a.id) === String(statementAccount.id)) ?? statementAccount
  const current = Number(account.amount) || 0
  let later
  try {
    later = await netAfter(account.id, statement.periodEnd, draftIds)
  } catch {
    return
  }
  const isCC = !!account.isCC
  const delta = adjustmentDelta(statementTarget(statement, isCC), current - later)
  if (!delta) return
  await new Promise((resolve) => {
    showAlert(ta.adjustTitle, ta.adjustBody(isCC, formatMoney(isCC ? -current : current), signedAmount(delta)), [
      { text: ta.adjustCancel, style: 'cancel', onPress: resolve },
      {
        text: ta.adjustConfirm,
        onPress: async () => {
          try {
            await addTransaction({
              type: delta > 0 ? 'i' : 'e',
              amount: String(Math.abs(delta)),
              accountId: account.id,
              date: formatLocalDate(),
              globalCategoryId: delta > 0 ? 'adjustment_in' : 'adjustment_out',
              customCategoryId: null,
              description: ta.adjustmentDescription,
            })
            haptics.success()
          } catch {
            haptics.error()
          }
          resolve()
        },
      },
    ])
  })
}

// The review of several transactions at once. The IA screen's bank mode hands over the parsed rows
// and the statement's dates (`transactionsKey`: { rows, statement }) and an account; every row is
// saved to it. A statement's purchase a meses comes with its plan ("12 MSI", tap to save it without
// months); on a card without a cutoff day the statement's is offered, saved on the card with them.
//
// The chat hands over { drafts, statement, onSaved } instead (`batchKey`, services/chatBatch,
// contrato-chat-imagenes-lotes-pdf.md): each row has a check in place of the trash, and only the
// checked ones are saved, each in its draft's account and with the draft's id as the row's id (the
// server's clientId), so a second save adds nothing. What looks already recorded comes unchecked
// ("Ya registrado"); a card's payment is listed, to be recorded as a transfer, and can't be checked;
// a statement's closing balance is compared with the account's. onSaved gets the ids saved.
//
// Either way the account row at the top moves the whole batch to another account. From the chat that
// checks duplicates again against it, on this phone only (the server's flag was for the first
// account), and compares the statement with its balance.
const BatchReviewScreen = () => {
  const tbIcon = useToolbarIcon()
  // Android: no automatic inset under the transparent header, so its height is padding
  const headerPad = Platform.OS === 'android' ? use(HeaderHeightContext) ?? 0 : 0
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { addTransactionsBulk, addDraftRows, addTransaction } = use(ExpensiaContext)
  const { data: customCats = [] } = useCustomCategories()
  const { data: accounts = [] } = useAccounts()
  const translation = useTranslation()
  const strings = translation.batchReviewScreen
  const chatStrings = translation.chatScreen.batch
  const lang = useLanguage()
  const done = useKeyboardDone() // "Done" capsule over the decimal pad of every row's amount

  const { transactionsKey, batchKey, accountId: accountIdParam, accountName = '' } = useLocalSearchParams()
  const fromChat = batchKey != null
  const handoffKey = fromChat ? batchKey : transactionsKey
  // Read once (a refresh may release it early); drop the handed-off copy when this closes
  const [handoff] = useState(() => peek(handoffKey) ?? {})
  // The IA import's rows and its statement's dates (an older handoff was the bare rows)
  const importRows = fromChat ? NO_DRAFTS : Array.isArray(handoff) ? handoff : handoff.rows ?? NO_DRAFTS
  const importStatement = fromChat || Array.isArray(handoff) ? null : handoff.statement ?? null
  useEffect(() => () => release(handoffKey), [handoffKey])
  const accountId = accountIdParam != null && /^\d+$/.test(String(accountIdParam)) ? Number(accountIdParam) : accountIdParam
  // The IA import's account, until the user moves the batch to another
  const [batchAccountId, setBatchAccountId] = useState(accountId)
  const batchAccount = fromChat ? null : accounts.find((a) => String(a.id) === String(batchAccountId)) ?? null
  const batchAccountName = batchAccount?.name ?? accountName

  // Resolve backend category ids to local objects once on mount
  const [rows, setRows] = useState(() =>
    (fromChat ? handoff.drafts ?? NO_DRAFTS : importRows).map((d, i) => {
      const t = fromChat ? d.transaction ?? {} : d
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
        // The check when the user set it by hand. From the chat: the draft's id and account
        // (accountPick: a local one picked here), and whether it's a card's payment
        picked: null,
        // A statement's purchase a meses (the chat's drafts carry none); planOn: the user's choice
        plan: fromChat ? null : importedPlan(t, t.amount),
        planOn: true,
        ...(fromChat ? { draftId: String(d.id), accountRef: t.accountId ?? null, accountPick: null, payment: isCardPayment(d) } : {}),
      }
    })
  )

  // What looks already recorded, by each row's key: the chat's draft id, or the IA import's localKey.
  // Chat: the server's flag, then this phone's rows. IA import: this phone's rows in the batch's
  // account, again whenever the batch moves. And the chat's drafts already saved.
  const dupKey = (row) => (fromChat ? row.draftId : row.localKey)
  const drafts = fromChat ? handoff.drafts ?? NO_DRAFTS : null
  const [dupes, setDupes] = useState(() => new Set((drafts ?? []).filter((d) => d.possibleDuplicate).map((d) => String(d.id))))
  const [saved, setSaved] = useState(() => new Set())
  const [accountRowKey, setAccountRowKey] = useState(null)
  // Once the batch is moved, its duplicates are this phone's against the new account only
  const moved = useRef(false)
  const dupesNow = useRef(dupes)
  dupesNow.current = dupes
  const recheck = useRef(0)
  const rowsNow = useRef(rows)
  rowsNow.current = rows
  useEffect(() => {
    if (fromChat || !batchAccount) return
    const token = ++recheck.current
    localDuplicates(importItems(rowsNow.current, batchAccount.id))
      .then((found) => {
        if (token !== recheck.current) return
        setRows((prev) => keepPicks(prev, dupesNow.current, found, dupKey))
        setDupes(found)
      })
      .catch(() => {})
    // Once the accounts are there, and on every move of the batch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromChat, batchAccount?.id])
  useEffect(() => {
    if (!drafts || !accounts.length || moved.current) return
    let live = true
    duplicateIds(drafts, accounts)
      .then((ids) => live && setDupes(new Set([...ids].map(String))))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [drafts, accounts])
  useEffect(() => {
    if (!drafts) return
    let live = true
    savedIds(drafts.map((d) => String(d.id)))
      .then((ids) => live && setSaved(ids))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [drafts])

  const accountOf = (row) =>
    row.accountPick != null ? accounts.find((a) => a.id === row.accountPick) ?? null : accounts.find((a) => matchesId(a, row.accountRef)) ?? null
  const isSaved = (row) => fromChat && saved.has(row.draftId)
  const isOn = (row) => (fromChat ? !row.payment && !saved.has(row.draftId) && isChecked(row, dupes, row.draftId) : isChecked(row, dupes, row.localKey))
  // Chat: duplicates again once rows change account, against the rows' new accounts, on this
  // phone only. A check set by hand stays, unless that row's duplicate state changed.
  const recheckDupes = (next) => {
    moved.current = true
    const items = next
      .filter((r) => !r.payment)
      .map((r) => ({ id: r.draftId, type: r.type, amount: parseFloat(r.amountText), date: r.date, accountId: accountOf(r)?.id ?? null }))
    const token = ++recheck.current
    localDuplicates(items, drafts.map((d) => d.id))
      .then((found) => {
        if (token !== recheck.current) return
        setRows((prev) => keepPicks(prev, dupesNow.current, found, dupKey))
        setDupes(found)
      })
      .catch(() => {})
  }

  // The whole batch to another account (the IA import's, or every chat row's), or one chat row
  const moveRows = (account, key) => {
    haptics.selection()
    if (!fromChat) {
      setBatchAccountId(account.id)
      setDaysPick(undefined) // days picked here were for the other card
      return
    }
    const next = rows.map((r) => (key == null || r.localKey === key ? { ...r, accountPick: account.id } : r))
    setRows(next)
    recheckDupes(next)
  }

  const togglePick = (key) => {
    haptics.selection()
    setRows((prev) => prev.map((r) => (r.localKey === key ? { ...r, picked: !isOn(r) } : r)))
  }

  const [isSaving, setIsSaving] = useState(false)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [editingRowKey, setEditingRowKey] = useState(null)
  const [dateModalVisible, setDateModalVisible] = useState(false)
  const [categoryModalVisible, setCategoryModalVisible] = useState(false)

  const editingRow = rows.find((r) => r.localKey === editingRowKey) ?? null
  const updateRow = (key, patch) => setRows((prev) => prev.map((r) => (r.localKey === key ? { ...r, ...patch } : r)))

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
  // What gets saved: the checked rows (the chat's need their date and account too)
  const chosen = rows.filter(isOn)
  const rowValid = (r) => isValidAmount(r.amountText) && (!fromChat || (!!r.date && !!accountOf(r)))
  const allValid = chosen.length > 0 && chosen.every(rowValid)

  // Purchases a meses (IA import): the checked rows whose plan is on, when the batch goes to a card.
  // A card without a cutoff day gets the statement's (`daysPick` undefined), ones picked here, or
  // none (null): without one they're saved as regular expenses, as in the form.
  const [daysPick, setDaysPick] = useState(undefined)
  const [cutoffOpen, setCutoffOpen] = useState(false)
  const canPlan = (r) => !fromChat && !!r.plan && canHavePlan({ type: r.type, account: batchAccount, globalCategoryId: r.category?.isCustom ? null : r.category?.id })
  const planRows = chosen.filter((r) => canPlan(r) && r.planOn)
  const needsCutoff = !!batchAccount?.isCC && !batchAccount?.cutoffDay
  const newDays = needsCutoff ? (daysPick === undefined ? statementDays(importStatement) : daysPick) : null
  const plansSaved = planRows.length > 0 && (!needsCutoff || !!newDays)
  const plansOffCard = !fromChat && !!batchAccount && !batchAccount.isCC && chosen.some((r) => r.plan && r.type === 'e')

  const netTotal = chosen.reduce((sum, r) => {
    const n = parseFloat(r.amountText)
    return Number.isNaN(n) ? sum : sum + (r.type === 'i' ? n : -n)
  }, 0)

  // Chat: one account for every row is named at the top; otherwise each row shows its own
  const savableRows = rows.filter((r) => !r.payment)
  const rowAccountIds = fromChat ? [...new Set(savableRows.map((r) => accountOf(r)?.id ?? null))] : []
  const sharedAccount = rowAccountIds.length === 1 && rowAccountIds[0] != null ? accounts.find((a) => a.id === rowAccountIds[0]) : null
  // Chat: the statement's closing balance against the account once the checked rows are saved
  const statement = fromChat ? handoff.statement ?? null : null
  const statementHome = statement ? accounts.find((a) => matchesId(a, statement.accountId)) ?? null : null
  const statementAccount = statement ? sharedAccount ?? statementHome : null
  // Its closing balance as the batch's account reads it (a card's debt negative)
  const statementHere =
    statement && statementAccount
      ? { ...statement, closingBalance: closingFor(statement, statementAccount, statementHome?.isCC), isCreditCard: !!statementAccount.isCC }
      : statement
  // The net of the account's rows after the statement's period (not the batch's own), so the
  // closing balance is compared with the balance the account had then, not today's
  const [later, setLater] = useState(null)
  const laterKey =
    statementHere?.closingBalance != null && statementAccount && hasPeriodEnd(statement)
      ? `${statementAccount.id}|${statement.periodEnd}|${statementAccount.amount}`
      : null
  useEffect(() => {
    if (!laterKey) return
    let stale = false
    netAfter(statementAccount.id, statement.periodEnd, (drafts ?? []).map((d) => d.id))
      .then((net) => !stale && setLater({ key: laterKey, net }))
      .catch(() => {})
    return () => {
      stale = true
    }
    // laterKey holds the account, the period's end and the balance it depends on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laterKey])
  const check =
    laterKey && later?.key === laterKey
      ? statementCheck(
          statementHere,
          statementAccount,
          statementAccount?.amount,
          later.net,
          chosen.map((r) => ({ transaction: { type: r.type, amount: parseFloat(r.amountText) } })),
        )
      : null

  // The account row: the batch's account, or what to say when the chat's rows go to several (or none)
  const headerAccount = fromChat ? sharedAccount : batchAccount
  const headerFallback = !fromChat ? accountName : rowAccountIds.every((id) => id == null) ? chatStrings.pickAccount : strings.severalAccounts

  const categoryLabel = (row) => (row.category ? (lang === 'en' ? row.category.nameEN : row.category.nameES) : strings.noCategory)

  const handleConfirm = async () => {
    setConfirmVisible(false)
    setIsSaving(true)
    try {
      const items = chosen.map((r) => ({
        type: r.type,
        amount: parseFloat(r.amountText),
        date: r.date,
        description: r.description?.trim() || null,
        globalCategoryId: r.category && !r.category.isCustom ? r.category.id : null,
        customCategoryId: r.category?.isCustom ? r.category.id : null,
        plan: plansSaved && canPlan(r) && r.planOn ? r.plan : null,
      }))
      await addTransactionsBulk(items, batchAccountId, { days: plansSaved && needsCutoff ? newDays : null })
      haptics.success()
      router.dismissAll()
    } catch {
      // Toast already shown by context
    } finally {
      setIsSaving(false)
    }
  }

  const saveFromChat = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      const result = await addDraftRows(
        chosen.map((r) => ({
          id: r.draftId,
          type: r.type,
          amount: r.amountText,
          date: r.date,
          description: r.description?.trim() || null,
          accountId: accountOf(r).id,
          globalCategoryId: r.category && !r.category.isCustom ? r.category.id : null,
          customCategoryId: r.category?.isCustom ? r.category.id : null,
        })),
      )
      haptics.success()
      await offerStatementAdjustment(statementHere, statementAccount, (drafts ?? []).map((d) => d.id), addTransaction, translation.walletScreen)
      handoff.onSaved?.([...new Set([...saved, ...result.saved.map(String), ...result.existing.map(String)])])
      router.back()
    } catch {
      // Toast already shown by context
      haptics.error()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <View style={[{ flex: 1 }, screenBackground()]}>
      <Stack.Screen options={{ title: strings.title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={tbIcon('chevron.left', 'arrow_back')} accessibilityLabel="Back" onPress={() => router.back()} />
      </Stack.Toolbar>

      <ScrollView
        onLayout={layout.measure}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ ...sides, paddingTop: space.m + headerPad, paddingBottom: 120, gap: space.m }}
      >
        {/* Summary */}
        <View style={{ alignItems: 'center', gap: 4, paddingBottom: space.s }}>
          <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6, textAlign: 'center' }}>
            {fromChat ? chatStrings.subtitle(savableRows.length, sharedAccount?.name) : strings.subtitle(rows.length, batchAccountName)}
          </Text>
          <Money amount={netTotal} variant="display" tone="auto" signed style={{ fontSize: 44 }} />
          <Text variant="caption2" color="tertiaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>
            {chatStrings.checkedLabel(chosen.length)}
          </Text>
        </View>

        {/* The batch's account: moves every row to another */}
        <Glass radius={radius.xxl} style={{ paddingHorizontal: space.xl }}>
          <HapticPressable
            haptic="light"
            pressScale={0.98}
            onPress={() => setAccountRowKey(WHOLE_BATCH)}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}
          >
            {headerAccount ? (
              <AccountTile color={accountColorMap(accounts).get(headerAccount.id) ?? colors.surfaceStrong} size={36} icon={headerAccount.icon} iconSize={17} ink={accountInk(headerAccount)} />
            ) : (
              <ColorTile color={colors.surfaceStrong} size={36}>
                <Icon name="building.columns" md="account_balance" size={17} color={colors.secondaryLabel} />
              </ColorTile>
            )}
            <View style={{ flex: 1, gap: 1 }}>
              <Text variant="caption" color="secondaryLabel">{strings.accountLabel}</Text>
              <Text variant="body" weight="medium" numberOfLines={1}>{headerAccount?.name ?? headerFallback}</Text>
            </View>
            <Icon name="chevron.up.chevron.down" md="unfold_more" size={14} color={colors.tertiaryLabel} />
          </HapticPressable>
        </Glass>

        {check ? (
          <Glass radius={radius.xxl} style={{ padding: space.xl, gap: space.s }}>
            <Text variant="subhead">{chatStrings.statementLine(check.isCC, formatMoney(check.end), formatMoney(check.after))}</Text>
            <Text variant="caption" weight="bold" style={{ color: check.delta ? colors.warning : colors.positive }}>
              {check.delta ? chatStrings.statementOff(check.isCC, formatMoney(Math.abs(check.delta))) : chatStrings.statementMatches}
            </Text>
          </Glass>
        ) : null}

        {plansOffCard ? (
          <Glass radius={radius.xxl} style={{ padding: space.xl }}>
            <Text variant="subhead" color="secondaryLabel">{strings.plansNotCard}</Text>
          </Glass>
        ) : planRows.length && needsCutoff ? (
          <Glass radius={radius.xxl} style={{ padding: space.xl, gap: space.m }}>
            <View style={{ gap: space.xs }}>
              <Text variant="subhead" weight="bold">{strings.plansTitle(planRows.length)}</Text>
              <Text variant="subhead" color="secondaryLabel">
                {newDays ? (daysPick ? strings.plansPicked : strings.plansCutoff)(batchAccountName, newDays) : strings.plansNoCutoff(batchAccountName)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <MetaChip md={{ sf: 'calendar', md: 'event' }} onPress={() => setCutoffOpen(true)}>
                {newDays ? strings.plansChange : strings.plansSetCutoff}
              </MetaChip>
              {newDays ? (
                <MetaChip md={{ sf: 'xmark', md: 'close' }} onPress={() => setDaysPick(null)}>
                  {strings.plansSkip}
                </MetaChip>
              ) : null}
            </View>
          </Glass>
        ) : null}

        {rows.length === 0 ? (
          <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.xxxl }}>
            <Icon name="doc.text.magnifyingglass" md="find_in_page" size={44} color={colors.tertiaryLabel} weight="light" />
            <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{strings.emptyState}</Text>
          </View>
        ) : null}

        {rows.map((row, index) => {
          const on = isOn(row)
          const valid = !on || rowValid(row)
          const tone = row.type === 'i' ? colors.income : colors.expense
          const fill = row.type === 'i' ? colors.incomeFill : colors.expenseFill
          const entering = FadeInDown.delay(Math.min(index, 8) * 40).duration(260).easing(Easing.out(Easing.cubic))
          // Chat: a card's payment, or a row already saved, is only listed
          if (fromChat && (row.payment || isSaved(row))) {
            const ink = row.payment ? colors.secondaryLabel : colors.positive
            return (
              <Animated.View key={row.localKey} entering={entering}>
                <Glass radius={radius.xxl} style={{ padding: space.xl, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <ColorTile color={colors.surfaceStrong} size={40}>
                    <Icon name={row.payment ? 'arrow.left.arrow.right' : 'checkmark'} md={row.payment ? 'swap_horiz' : 'check'} size={17} color={ink} weight="bold" />
                  </ColorTile>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="subhead" weight="medium" numberOfLines={1}>{row.description || '—'}</Text>
                    <Text variant="caption" weight="bold" numberOfLines={2} style={{ color: ink }}>{row.payment ? chatStrings.cardPayment : chatStrings.saved}</Text>
                  </View>
                  <Text variant="subhead" weight="bold" style={{ color: colors.secondaryLabel, fontVariant: ['tabular-nums'] }}>{formatMoney(parseFloat(row.amountText) || 0)}</Text>
                </Glass>
              </Animated.View>
            )
          }
          return (
            <Animated.View key={row.localKey} entering={entering} exiting={FadeOut.duration(180)} layout={LinearTransition.duration(240).easing(Easing.out(Easing.cubic))}>
              <Glass radius={radius.xxl} style={{ padding: space.xl, gap: space.m, borderColor: valid ? colors.border : colors.danger, opacity: on ? 1 : 0.6 }}>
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
                  {canPlan(row) ? (() => {
                    const tagPlan = rowPlan({ amount: parseFloat(row.amountText) || 0, ...row.plan })
                    const tag = translation.installments.tag(tagPlan?.months ?? row.plan.installments, !!tagPlan?.withInterest)
                    return (
                      <HapticPressable
                        haptic="selection"
                        pressScale={0.95}
                        onPress={() => updateRow(row.localKey, { planOn: !row.planOn })}
                        accessibilityRole="button"
                        accessibilityLabel={strings.planToggleA11y(tag, row.planOn)}
                        style={{ justifyContent: 'center', opacity: row.planOn && on && !plansSaved ? 0.5 : 1 }}
                      >
                        {row.planOn ? (
                          <PlanTag months={tagPlan?.months ?? row.plan.installments} withInterest={!!tagPlan?.withInterest} size="m" />
                        ) : (
                          <View style={{ paddingVertical: 7, paddingHorizontal: space.m, borderRadius: radius.capsule, backgroundColor: colors.surfaceStrong }}>
                            <Text variant="footnote" weight="medium" color="secondaryLabel" numberOfLines={1}>{strings.planOff}</Text>
                          </View>
                        )}
                      </HapticPressable>
                    )
                  })() : null}
                  <HapticPressable
                    haptic="none"
                    hitSlop={10}
                    onPress={() => togglePick(row.localKey)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={row.description || row.amountText}
                  >
                    <Icon name={on ? 'checkmark.circle.fill' : 'circle'} md={on ? 'check_circle' : 'radio_button_unchecked'} size={24} color={on ? colors.tint : colors.tertiaryLabel} />
                  </HapticPressable>
                </View>
                {dupes.has(dupKey(row)) ? (
                  <Text variant="caption" weight="bold" style={{ color: colors.warning, marginTop: -space.s }}>{chatStrings.duplicate}</Text>
                ) : null}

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
                  {fromChat && !sharedAccount ? (
                    <MetaChip md={{ sf: 'creditcard', md: 'account_balance_wallet' }} tone={accountOf(row) ? undefined : colors.warning} onPress={() => setAccountRowKey(row.localKey)}>
                      {accountOf(row)?.name ?? chatStrings.pickAccount}
                    </MetaChip>
                  ) : null}
                </View>
              </Glass>
            </Animated.View>
          )
        })}
      </ScrollView>

      {/* Footer (from the chat it's disabled more often, so it sits on the app's footer fade) */}
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          ...sides,
          paddingTop: space.xxl,
          paddingBottom: Math.max(insets.bottom, space.l),
          experimental_backgroundImage: colors.footerFade,
        }}
      >
        <Button
          title={chosen.length ? (fromChat ? chatStrings.saveBtn(chosen.length) : strings.confirmBtn(chosen.length)) : chatStrings.saveNone}
          icon="checkmark"
          iconMd="check"
          loading={isSaving}
          disabled={!allValid || isSaving}
          onPress={fromChat ? saveFromChat : () => setConfirmVisible(true)}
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
      <ModalSelect
        modalVisible={accountRowKey != null}
        setModalVisible={(v) => {
          if (!v) setAccountRowKey(null)
        }}
        data={accounts}
        selectedValue={accountRowKey === WHOLE_BATCH ? headerAccount ?? {} : accountRowKey ? accountOf(rows.find((r) => r.localKey === accountRowKey) ?? {}) ?? {} : {}}
        handleSelectedModal={(a) => {
          if (accountRowKey) moveRows(a, accountRowKey === WHOLE_BATCH ? null : accountRowKey)
        }}
      />
      <CutoffSheet
        visible={cutoffOpen}
        onClose={() => setCutoffOpen(false)}
        cardName={batchAccountName}
        cutoffDay={newDays?.cutoffDay ?? null}
        dueDay={newDays?.dueDay ?? null}
        saveLabel={translation.installments.saveDays}
        onSave={(days) => {
          setDaysPick(days)
          setCutoffOpen(false)
        }}
      />
      <ModalConfirm
        modalVisible={confirmVisible}
        setModalVisible={setConfirmVisible}
        onPressConfirm={handleConfirm}
        title={strings.confirmModalTitle}
        description={strings.confirmModalBody(chosen.length, batchAccountName)}
        confirmButtonLabel={strings.confirmModalBtn}
      />
    </View>
  )
}

export default BatchReviewScreen
