import { use, useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import Text from '@components/Text'
import ModalSelect from '@components/ModalSelect'
import ModalDate from '@components/ModalDate'
import AccountTile from '@components/AccountTile'
import { AmountInput, Button, Chip, HapticPressable, Icon, Money, Screen, formatAmountInput, formatMoney, parseAmountInput } from '@components/ui'
import { ExpensiaContext, ID_ALREADY_SAVED } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useAccounts } from '@hooks/queries'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { accountColorMap, accountInk } from '@theme/colors'
import { space } from '@theme/tokens'
import { formatDayHeader } from '@utils/dates'
import getCurrentDate from '@utils/getCurrentDay'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { useCardInstallments } from '@components/installments/CardInstallments'
import { useToolbarIcon } from '@utils/toolbarIcon'

// The source account of the last payment or transfer, offered first the next time
const LAST_FROM_KEY = 'expensia_last_account_payment'

// Shrinks the amount as digits are added so it never wraps (as in the transaction form). Set on the
// left like there: a centered field keeps the width it had when it was empty and cuts the digits.
const amountSize = (v) => {
  const n = String(v ?? '').length
  return n > 10 ? 44 : n > 8 ? 52 : n > 6 ? 60 : 72
}

const debtOf = (account) => (account?.isCC ? Math.max(0, -Number(account.amount) || 0) : 0)

// Amount as the input shows it: "8,420.50", "1,180"
const asInput = (n) => formatAmountInput((Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '')) ?? ''

// One account row of the sheet: small-caps label, the account's tile, its name and balance
function AccountRow({ label, account, color, onPress }) {
  const colors = useColors()
  return (
    <HapticPressable
      onPress={onPress}
      pressScale={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${account?.name ?? '—'}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.l }}
    >
      <Text variant="caption2" color="secondaryLabel" style={{ width: 64, letterSpacing: 1.6, textTransform: 'uppercase' }}>
        {label}
      </Text>
      {account ? <AccountTile icon={account.icon} color={color ?? colors.surfaceStrong} size={30} iconSize={16} ink={accountInk(account)} /> : null}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
        <Text variant="body" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>{account?.name ?? '—'}</Text>
        {account ? (
          <>
            <Text variant="body" color="tertiaryLabel">·</Text>
            <Money amount={account.amount} variant="amountS" tone={account.amount < 0 ? 'expense' : 'secondary'} />
          </>
        ) : null}
      </View>
      <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
    </HapticPressable>
  )
}

// The date row: same look as the account rows, the day as the transaction form writes it
function DateRow({ label, value, onPress }) {
  const colors = useColors()
  return (
    <HapticPressable
      onPress={onPress}
      pressScale={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.l }}
    >
      <Text variant="caption2" color="secondaryLabel" style={{ width: 64, letterSpacing: 1.6, textTransform: 'uppercase' }}>
        {label}
      </Text>
      <Text variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{value}</Text>
      <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
    </HapticPressable>
  )
}

/**
 * Pays a credit card from a liquid account, or moves money between two accounts. Opened from the
 * card's "Pagar" in Cartera (`toId`, `fixed`: the card is set), from the + chooser, from Cartera's
 * row, and from the card payment hint of the expense form (`amount`, `fromId`, `toId` if it named a
 * card). `date` (YYYY-MM-DD) sets the day, today by default. From the chat's Editar on a transfer
 * draft: `draftId` (the transfer is saved with it as its transferId, so the chat sees it saved), and
 * `fromId` may be a card (a draft can move money out of one). A destination card reads as a payment everywhere: title, button, confirmation and the two
 * rows' descriptions. Neither half counts as income or expense.
 */
export default function PayScreen() {
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()
  const t = strings.payments
  const { addTransfer } = use(ExpensiaContext)
  const { data: accounts = [] } = useAccounts()
  const params = useLocalSearchParams()
  const colorOf = useMemo(() => accountColorMap(accounts), [accounts])
  // The sources: the liquid accounts, plus a card the chat's draft named as the source
  const liquid = useMemo(() => accounts.filter((a) => !a.isCC || (!!params.draftId && String(a.id) === String(params.fromId))), [accounts, params.draftId, params.fromId])
  const fixedTo = params.fixed === '1'

  const [toId, setToId] = useState(params.toId ?? null)
  const [fromId, setFromId] = useState(params.fromId ?? null)
  const [lastFromId, setLastFromId] = useState(undefined) // undefined until read
  // 'all' = the card's whole debt; 'installments' = its plans' payments on the latest statement
  const [mode, setMode] = useState(params.amount ? 'other' : params.mode === 'installments' ? 'installments' : 'all')
  const [amount, setAmount] = useState(params.amount ? asInput(parseFloat(params.amount)) : '')
  const [amountError, setAmountError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [fromVisible, setFromVisible] = useState(false)
  const [toVisible, setToVisible] = useState(false)
  const [date, setDate] = useState(params.date ?? getCurrentDate())
  const [dateVisible, setDateVisible] = useState(false)

  useEffect(() => {
    SecureStore.getItemAsync(LAST_FROM_KEY).then((v) => setLastFromId(v || null)).catch(() => setLastFromId(null))
  }, [])

  // Defaults, once the accounts and the last source are known. Destination: the card with the most
  // debt (a payment is what the + panel is for), else another account. Source: the last one used,
  // else the liquid account with the highest balance; never the destination.
  useEffect(() => {
    if (!accounts.length || lastFromId === undefined) return
    let to = accounts.find((a) => a.id === toId) ?? null
    if (!to) {
      const cards = accounts.filter((a) => a.isCC).sort((a, b) => debtOf(b) - debtOf(a))
      to = cards[0] ?? null
    }
    let from = liquid.find((a) => a.id === fromId && a.id !== to?.id) ?? null
    if (!from) {
      const options = liquid.filter((a) => a.id !== to?.id)
      from = options.find((a) => a.id === lastFromId) ?? [...options].sort((a, b) => Number(b.amount) - Number(a.amount))[0] ?? null
    }
    if (!to) to = accounts.find((a) => a.id !== from?.id) ?? null
    if (to?.id !== toId) setToId(to?.id ?? null)
    if (from?.id !== fromId) setFromId(from?.id ?? null)
  }, [accounts, liquid, lastFromId, toId, fromId])

  const to = accounts.find((a) => a.id === toId) ?? null
  const from = accounts.find((a) => a.id === fromId) ?? null
  const isPayment = !!to?.isCC
  const debt = debtOf(to)
  const showModes = isPayment && debt > 0
  // "Mensualidades del mes": what its plans ask on the latest statement, never more than the debt
  const { status: plans, ready: plansReady } = useCardInstallments(isPayment ? to : null)
  const installmentsDue = plans && plans.due > 0 ? Math.min(plans.due, debt) : 0

  // "Toda la deuda" and "Mensualidades del mes" keep the amount at theirs, also when the card changes
  useEffect(() => {
    if (mode === 'all' && showModes) setAmount(asInput(debt))
    else if (mode === 'installments' && showModes && installmentsDue > 0) setAmount(asInput(installmentsDue))
    // Nothing due from its plans (or another card picked): the whole debt
    else if (mode === 'installments' && showModes && plansReady) setMode('all')
  }, [mode, showModes, debt, installmentsDue, plansReady])

  const title = !to ? t.titleNone : isPayment ? t.titlePay(to.name) : t.titleTransfer(to.name)

  const submit = () => {
    const value = parseAmountInput(amount)
    if (!value) {
      setAmountError(false)
      requestAnimationFrame(() => setAmountError(true))
      return
    }
    if (!from || !to) {
      haptics.error()
      showAlert(t.needAccountsTitle, t.needAccounts)
      return
    }
    if (from.id === to.id) {
      haptics.error()
      showAlert(t.sameAccountTitle, t.sameAccount)
      return
    }
    haptics.light()
    const money = formatMoney(value)
    showAlert(
      isPayment ? t.confirmPay(money, to.name, from.name) : t.confirmTransfer(money, to.name, from.name),
      // A day other than today is said, so a wrong pick shows before saving
      [date !== getCurrentDate() ? t.confirmDate(formatDayHeader(date, lang)) : null, isPayment ? t.confirmPayBody : t.confirmTransferBody]
        .filter(Boolean).join(' '),
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: isPayment ? t.pay : t.transfer,
          isPreferred: true,
          onPress: async () => {
            setSaving(true)
            try {
              await addTransfer({
                fromAccountId: from.id,
                toAccountId: to.id,
                amount: String(value),
                outDescription: isPayment ? t.outPay(to.name) : t.outTransfer(to.name),
                inDescription: isPayment ? t.inPay(from.name) : t.inTransfer(from.name),
                date,
                ...(params.draftId ? { transferId: String(params.draftId) } : {}),
              })
              SecureStore.setItemAsync(LAST_FROM_KEY, String(from.id)).catch(() => {})
              haptics.success()
              router.back()
            } catch (e) {
              // Saved already with the chat draft's id (from its card meanwhile): nothing to add.
              // Else the toast already said it failed; the sheet stays open to try again
              if (e?.message === ID_ALREADY_SAVED) router.back()
            } finally {
              setSaving(false)
            }
          },
        },
      ]
    )
  }

  const rule = <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }} />

  return (
    <Screen contentStyle={{ gap: space.xl, paddingTop: space.l }}>
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel="Close" onPress={() => { haptics.light(); router.back() }} />
      </Stack.Toolbar>

      <Text variant="title1" weight="bold" numberOfLines={2}>{title}</Text>

      {showModes ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <Chip label={t.allDebt} selected={mode === 'all'} onPress={() => setMode('all')} />
          {installmentsDue > 0 ? (
            <Chip label={strings.installments.payOption} selected={mode === 'installments'} onPress={() => setMode('installments')} />
          ) : null}
          <Chip
            label={t.otherAmount}
            selected={mode === 'other'}
            onPress={() => {
              if (mode === 'other') return
              setMode('other')
              setAmount('')
            }}
          />
        </View>
      ) : null}

      {showModes && mode === 'installments' && plans ? (
        <Text variant="footnote" color="secondaryLabel">
          {[strings.installments.payOptionSub(plans.dueCount, plans.statement), plans.due > debt ? strings.installments.payCapped : null].filter(Boolean).join(' ')}
        </Text>
      ) : null}

      <AmountInput
        value={amount}
        onChangeText={(v) => {
          setAmount(v)
          setAmountError(false)
          if (showModes) setMode('other')
        }}
        error={amountError}
        size={amountSize(amount)}
        align="left"
        autoFocus={!showModes && !params.amount}
      />

      <View>
        {rule}
        {fixedTo ? null : (
          <>
            <AccountRow label={t.to} account={to} color={to ? colorOf.get(to.id) : undefined} onPress={() => setToVisible(true)} />
            {rule}
          </>
        )}
        <AccountRow label={t.from} account={from} color={from ? colorOf.get(from.id) : undefined} onPress={() => setFromVisible(true)} />
        {rule}
        <DateRow label={t.date} value={formatDayHeader(date, lang)} onPress={() => setDateVisible(true)} />
        {rule}
      </View>

      <View style={{ gap: space.m }}>
        <Button title={isPayment ? t.payBtn : t.transferBtn} loading={saving} onPress={submit} />
        <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center', paddingHorizontal: space.l }}>
          {isPayment ? t.payNote : t.transferNote}
        </Text>
      </View>

      <ModalSelect
        modalVisible={fromVisible}
        setModalVisible={setFromVisible}
        data={liquid.filter((a) => a.id !== to?.id)}
        selectedValue={from}
        handleSelectedModal={(a) => setFromId(a.id)}
        title={t.from}
      />
      <ModalSelect
        modalVisible={toVisible}
        setModalVisible={setToVisible}
        data={accounts.filter((a) => a.id !== from?.id)}
        selectedValue={to}
        handleSelectedModal={(a) => {
          setToId(a.id)
          if (a.isCC && debtOf(a) > 0 && !amount) setMode('all')
          // The debt it was showing is no amount for a transfer
          if (!(a.isCC && debtOf(a) > 0) && mode === 'all' && showModes) {
            setMode('other')
            setAmount('')
          }
        }}
        title={t.to}
      />
      <ModalDate modalVisible={dateVisible} setModalVisible={setDateVisible} selectedDate={date} setSelectedDate={setDate} title={t.date} />
    </Screen>
  )
}
