import { use, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import Text from '@components/Text'
import ModalDelete from '@components/ModalDelete'
import SyncStatusRow from '@components/SyncStatusRow'
import {
  AmountInput,
  Button,
  Card,
  FieldLabel,
  GlassIconButton,
  HapticPressable,
  Icon,
  MappedIcon,
  Sheet,
  TextField,
  formatAmountInput,
  formatMoney,
  parseAmountInput,
} from '@components/ui'
import ColorSwatches from '@components/ColorSwatches'
import AccountTile from '@components/AccountTile'
import { useBankChoice } from '@components/BankPicker'
import { CUTOFF_IN_USE, ExpensiaContext } from '@context/expensiaContext'
import CutoffSheet from '@components/installments/CutoffSheet'
import CardInstallments, { useCardInstallments } from '@components/installments/CardInstallments'
import { hasPendingPayments } from '@utils/installments'
import { activeCount, cardReminderOf, getCardReminderSettings } from '@utils/cardReminders'
import getCurrentDate from '@utils/getCurrentDay'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import { ACCOUNT_ICON_OPTIONS } from '@constants/accountIcons'
import { accountFallbackIcon } from '@utils/banks'
import haptics from '@utils/haptics'
import { formatLocalDate } from '@utils/dates'
import { showAlert } from '@utils/keyboard'
import { accountColorMap, accountInk, accountPalette, colorInPalette, pickedColor } from '@theme/colors'
import { radius, space } from '@theme/tokens'

// What the balance field shows when editing: the balance, or a card's debt as a positive number.
// The field takes no minus, so a balance on the other side (a liquid account below zero, a card in
// credit) starts empty: empty means "as it is".
function balanceText(account) {
  const shown = account.isCC ? -Number(account.amount || 0) : Number(account.amount || 0)
  if (!(shown >= 0)) return ''
  const cents = Math.round(shown * 100)
  return formatAmountInput(cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)) ?? ''
}

// "+$330.00" / "−$330.00", with a real minus sign, and a word joiner so a line never breaks after it
/** "+$500.00" / "−$120.00": an adjustment as the alert says it (also the chat's adjust drafts) */
export const signedAmount = (n) => `${n > 0 ? '+' : '\u2212'}\u2060${formatMoney(Math.abs(n))}`

// The adjustment a typed balance asks for, to the cent: real balance − balance in Expensia (a card's
// real balance is minus its debt). 0 when the field is empty or matches.
export function adjustmentFor(account, current, typed) {
  if (!String(typed ?? '').trim()) return 0
  const value = parseAmountInput(typed)
  const real = account.isCC ? -Math.abs(value) : value
  return Math.round((real - current) * 100) / 100
}

/**
 * The sheet that adds or edits an account (or a card), with its bank picker and delete prompt.
 * Wallet opens it from its rows; a picker with no accounts yet opens it to add the first one.
 *   const sheet = useAccountSheet({ onCreated: (id) => ... })
 *   sheet.openAdd(asCard) / sheet.openEdit(account), and render {sheet.element}
 * `onCreated` gets the new account's local id once it is saved.
 * Editing shows the balance (a card's debt): a different value records a balance adjustment, an
 * income or expense in the adjustment categories, so the balance moves the usual way and the
 * transactions stay as they are. The account's amount is never overwritten.
 */
export function useAccountSheet({ onCreated } = {}) {
  const colors = useColors()
  const { editAccount, addAccount, deleteAccount, addTransaction } = use(ExpensiaContext)
  const strings = useTranslation()
  const t = strings.walletScreen
  const { data: accounts = [] } = useAccounts()

  // Account sheet
  const [sheetVisible, setSheetVisible] = useState(false)
  const [editing, setEditing] = useState(null)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [icon, setIcon] = useState('bank')
  const [color, setColor] = useState(null) // a picked color's name, null = automatic
  const [isCC, setIsCC] = useState(false)
  const [balance, setBalance] = useState('')
  const [deleteVisible, setDeleteVisible] = useState(false)
  // A card's cutoff and due days (compras a meses), set in their own sheet
  const [days, setDays] = useState({ cutoffDay: null, dueDay: null })
  const [daysVisible, setDaysVisible] = useState(false)

  // Each section adds its own kind: a liquid account or a credit card
  const openAdd = (asCard = false) => {
    setEditing(null)
    setName('')
    setIcon(accountFallbackIcon(asCard))
    setColor(null)
    setIsCC(asCard)
    setBalance('')
    setDays({ cutoffDay: null, dueDay: null })
    setNameError(false)
    setSheetVisible(true)
  }

  const openEdit = (account) => {
    setEditing(account)
    setName(account.name)
    setIcon(account.icon)
    setColor(colorInPalette(account.color, accountPalette(account)))
    setBalance(balanceText(account))
    setDays({ cutoffDay: account.cutoffDay ?? null, dueDay: account.dueDay ?? null })
    setNameError(false)
    setSheetVisible(true)
  }

  // The open card as it is now (a save since the sheet opened may have moved it) and its plans
  const liveCard = editing ? accounts.find((a) => a.id === editing.id) ?? editing : null
  const { plans, status: planStatus } = useCardInstallments(liveCard?.isCC ? { ...liveCard, ...days } : null)
  // Its cutoff day can change but not go while a plan has payments to go on the day it has saved
  // (the API refuses it too); finished plans don't hold it
  const cutoffLocked = plans.some((p) => hasPendingPayments(p, liveCard?.cutoffDay, getCurrentDate()))
  const showDays = editing ? !!editing.isCC : isCC
  const daysChanged = editing && ((editing.cutoffDay ?? null) !== days.cutoffDay || (editing.dueDay ?? null) !== days.dueDay)
  // Its reminders (utils/cardReminders), for the row that opens them: only for a saved cutoff day
  const [reminders, setReminders] = useState(null)
  useEffect(() => {
    if (!sheetVisible || !editing?.isCC) return
    getCardReminderSettings().then((all) => setReminders(cardReminderOf(all, editing.id))).catch(() => {})
  }, [sheetVisible, editing?.id])
  const remindersOn = liveCard?.isCC && reminders ? activeCount(liveCard, reminders) : 0

  // The color the open account gets on its own ("Automatic"): its place on its ramp, or the next
  // place for a new one
  // The open sheet's palette: a card's or a liquid account's (an account keeps its kind when edited)
  const kind = accountPalette({ isCC: editing ? editing.isCC : isCC })
  const autoColor = useMemo(() => {
    const NEW = '__new'
    // Without picked colors or bank logos, so the open account's own slot shows even if its saved
    // version has a logo (switching it back to an icon)
    const auto = accounts.map((a) => ({ ...a, color: null, icon: null }))
    return accountColorMap(editing ? auto : [...auto, { id: NEW, isCC }]).get(editing ? editing.id : NEW)
  }, [accounts, editing, isCC])

  // A bank logo instead of an icon: its brand color replaces the swatches
  const bankChoice = useBankChoice({
    icon,
    setIcon,
    name,
    setName: (v) => {
      setName(v)
      setNameError(false)
    },
    isCC: kind === 'credit',
    color,
    strings: strings.bankPicker,
  })

  const saveAccount = () => {
    if (!name.trim() || name === '.') {
      setNameError(true)
      haptics.error()
      return
    }
    if (editing) {
      // From the live list: a sync or a save since the sheet opened may have moved it
      const current = Number((accounts.find((a) => a.id === editing.id) ?? editing).amount) || 0
      const delta = adjustmentFor(editing, current, balance)
      const saveDetails = () => editAccount(editing.id, name.trim(), icon, bankChoice.colorToSave, daysChanged ? days : undefined)
        .catch((e) => {
          if (e?.message === CUTOFF_IN_USE) showAlert(strings.installments.cutoffInUse)
        })
      if (!delta) {
        saveDetails()
        haptics.success()
        setSheetVisible(false)
        return
      }
      // Cancel leaves the sheet open, to fix the number
      haptics.warning()
      showAlert(
        t.adjustTitle,
        t.adjustBody(editing.isCC, formatMoney(editing.isCC ? -current : current), signedAmount(delta)),
        [
          { text: t.adjustCancel, style: 'cancel' },
          {
            text: t.adjustConfirm,
            onPress: () => {
              saveDetails()
              // A failed save already said so in a toast
              addTransaction({
                type: delta > 0 ? 'i' : 'e',
                amount: String(Math.abs(delta)),
                accountId: editing.id,
                date: formatLocalDate(),
                globalCategoryId: delta > 0 ? 'adjustment_in' : 'adjustment_out',
                customCategoryId: null,
                description: t.adjustmentDescription,
              }).catch(() => {})
              haptics.success()
              setSheetVisible(false)
            },
          },
        ],
      )
      return
    } else {
      const raw = parseAmountInput(balance)
      // A failed save already said so in a toast
      addAccount(name.trim(), icon, isCC, isCC ? -Math.abs(raw) : raw, bankChoice.colorToSave, days)
        .then((id) => onCreated?.(id))
        .catch(() => {})
    }
    haptics.success()
    setSheetVisible(false)
  }


  const element = (
    <>
        <Sheet
          visible={sheetVisible}
          onClose={() => setSheetVisible(false)}
          title={editing ? t.modalEditAccountTitle : isCC ? t.modalAddCardTitle : t.modalAddAccountTitle}
          leading={
            editing ? (
              <GlassIconButton icon="trash" md="delete" size={36} color={colors.danger} haptic="none" accessibilityLabel={t.deleteAccountTitle} onPress={() => setDeleteVisible(true)} />
            ) : null
          }
          footer={<Button title={editing ? t.saveBtnTxt : t.createBtnTxt} onPress={saveAccount} />}
        >
          <TextField
            inSheet
            value={name}
            onChangeText={(v) => {
              setName(v)
              setNameError(false)
            }}
            placeholder={t.accountNamePlaceholder}
            error={nameError}
            maxLength={50}
            returnKeyType="done"
            leading={<AccountTile color={pickedColor(bankChoice.colorToSave, kind) ?? autoColor} size={28} icon={icon} iconSize={16} ink={accountInk({ color: bankChoice.colorToSave, isCC: kind === 'credit' })} />}
          />

          {editing ? (
            <View style={{ gap: space.s }}>
              <FieldLabel>{editing.isCC ? t.currentDebt : t.currentBalance}</FieldLabel>
              <AmountInput inSheet value={balance} onChangeText={setBalance} size={36} align="left" prefix={editing.isCC ? '-$' : '$'} color={editing.isCC ? colors.expense : colors.label} />
              <Text variant="footnote" color="secondaryLabel">{editing.isCC ? t.debtHint : t.balanceHint}</Text>
            </View>
          ) : null}

          {!editing ? (
            <>
              {/* The section it was opened from decides account or card, so no toggle here */}
              {isCC ? (
                <Card padding={space.l} style={{ flexDirection: 'row', gap: space.s }}>
                  <Icon name="info.circle" md="info" size={16} color={colors.highlight} />
                  <Text variant="footnote" color="secondaryLabel" style={{ flex: 1 }}>{t.ccDebtBanner}</Text>
                </Card>
              ) : null}
              <View style={{ gap: space.s }}>
                <FieldLabel>{isCC ? t.currentDebt : t.initialBalance}</FieldLabel>
                <AmountInput inSheet value={balance} onChangeText={setBalance} size={36} align="left" prefix={isCC ? '-$' : '$'} color={isCC ? colors.expense : colors.label} />
              </View>
            </>
          ) : null}

          {showDays ? (
            <HapticPressable
              haptic="light"
              pressScale={0.98}
              onPress={() => setDaysVisible(true)}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <FieldLabel>{strings.installments.daysLabel}</FieldLabel>
                <Text variant="body" weight="medium">
                  {days.cutoffDay ? strings.installments.daysLine(days.cutoffDay, days.dueDay) : strings.installments.noCutoff}
                </Text>
                {!days.cutoffDay ? <Text variant="footnote" color="secondaryLabel">{strings.installments.noCutoffHint}</Text> : null}
              </View>
              <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
            </HapticPressable>
          ) : null}

          {editing && liveCard?.isCC && liveCard.cutoffDay ? (
            <HapticPressable
              haptic="light"
              pressScale={0.98}
              onPress={() => {
                setSheetVisible(false)
                router.push({ pathname: '/wallet/reminders/[id]', params: { id: String(liveCard.id) } })
              }}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}
            >
              <Icon name={remindersOn ? 'bell.fill' : 'bell'} md="notifications" size={18} color={remindersOn ? colors.tint : colors.secondaryLabel} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="body" weight="medium">{strings.cardDates.remindersRow}</Text>
                <Text variant="footnote" color="secondaryLabel">{remindersOn ? strings.cardDates.remindersOn(remindersOn) : strings.cardDates.remindersOff}</Text>
              </View>
              <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
            </HapticPressable>
          ) : null}

          {editing && liveCard?.isCC ? (
            <CardInstallments card={liveCard} status={planStatus} onOpen={() => setSheetVisible(false)} />
          ) : null}

          {bankChoice.field}

          <View style={{ gap: space.m }}>
            <FieldLabel>{t.chooseIconTxt}</FieldLabel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {ACCOUNT_ICON_OPTIONS.map((name) => {
                const active = icon === name
                return (
                  <HapticPressable
                    key={name}
                    haptic="selection"
                    pressScale={0.9}
                    onPress={() => setIcon(name)}
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: radius.l,
                      borderCurve: 'continuous',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: active ? colors.tintWash : colors.surface,
                      borderWidth: 1.5,
                      borderColor: active ? colors.tint : 'transparent',
                    }}
                  >
                    <MappedIcon name={name} size={24} color={active ? colors.label : colors.secondaryLabel} />
                  </HapticPressable>
                )
              })}
            </View>
          </View>

          {bankChoice.hasBank ? null : <ColorSwatches value={color} onChange={setColor} autoColor={autoColor} palette={kind} />}

          {/* Read from the live list so the status updates after a retry */}
          {editing ? (
            <SyncStatusRow entity="account" localId={editing.id} syncStatus={accounts.find(a => a.id === editing.id)?.syncStatus} />
          ) : null}
        </Sheet>

        {bankChoice.picker}

        <CutoffSheet
          visible={daysVisible}
          onClose={() => setDaysVisible(false)}
          cardName={name.trim() || (editing?.name ?? '')}
          cutoffDay={days.cutoffDay}
          dueDay={days.dueDay}
          saveLabel={strings.installments.saveDays}
          allowClear={!cutoffLocked}
          onSave={(next) => {
            setDays(next)
            setDaysVisible(false)
          }}
        />

        <ModalDelete
          modalVisible={deleteVisible}
          setModalVisible={setDeleteVisible}
          title={t.deleteAccountTitle}
          description={t.deleteAccountDesc}
          onPressDelete={() => {
            deleteAccount(editing.id)
            setSheetVisible(false)
          }}
        />
    </>
  )

  return { openAdd, openEdit, element }
}
