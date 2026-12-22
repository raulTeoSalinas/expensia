import { use, useEffect, useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import { Stack } from 'expo-router'
import Text from '@components/Text'
import SettingsButton from '@components/SettingsButton'
import ModalSelect from '@components/ModalSelect'
import ModalDelete from '@components/ModalDelete'
import SyncStatusRow from '@components/SyncStatusRow'
import SyncStatusIcon from '@components/SyncStatusIcon'
import {
  AmountInput,
  Button,
  Card,
  FieldLabel,
  GlassIconButton,
  HapticPressable,
  Icon,
  MappedIcon,
  Money,
  Panel,
  Screen,
  Separator,
  Sheet,
  TextField,
  parseAmountInput,
} from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import { ACCOUNT_ICON_OPTIONS } from '@constants/accountIcons'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import haptics from '@utils/haptics'
import { accountColorMap, accountInk, accountPalette, colorInPalette, pickedColor } from '@theme/colors'
import ColorSwatches from '@components/ColorSwatches'
import AccountTile from '@components/AccountTile'
import BankPickerSheet, { BankField } from '@components/BankPicker'
import { bankIcon, bankOf } from '@utils/banks'
import { useColors } from '@context/themeContext'
import { radius, space } from '@theme/tokens'

function AccountPickerField({ label, account, color, onPress }) {
  const colors = useColors()
  const fill = color ?? colors.surfaceStrong
  return (
    <HapticPressable
      onPress={onPress}
      pressScale={0.98}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface }}
    >
      <AccountTile icon={account?.icon} color={fill} size={38} iconSize={18} ink={color ? accountInk(account) : colors.secondaryLabel} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="caption" color="tertiaryLabel">{label}</Text>
        <Text variant="body" weight="medium" numberOfLines={1}>{account?.name ?? '—'}</Text>
      </View>
      <Icon name="chevron.up.chevron.down" md="unfold_more" size={14} color={colors.tertiaryLabel} />
    </HapticPressable>
  )
}

function AccountGroup({ title, accounts, colorOf, onEdit, onAdd, addLabel }) {
  const colors = useColors()
  if (!accounts.length && !onAdd) return null
  return (
    <Panel label={title} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: space.l }}>
      <View>
        {accounts.map((account, i) => (
          <View key={account.id}>
            {i > 0 ? <Separator inset={52} /> : null}
            <HapticPressable onPress={() => onEdit(account)} pressScale={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
              <AccountTile color={colorOf.get(account.id) ?? colors.surfaceStrong} size={40} icon={account.icon} iconSize={19} ink={accountInk(account)} />
              <Text variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{account.name}</Text>
              <SyncStatusIcon syncStatus={account.syncStatus} />
              <Money amount={account.amount} variant="amount" tone={account.amount < 0 ? 'expense' : 'label'} />
              <Icon name="chevron.right" md="chevron_right" size={12} color={colors.tertiaryLabel} weight="bold" />
            </HapticPressable>
          </View>
        ))}
        {/* Adding lives with the accounts it adds to, so the lime + stays the one way to add a transaction */}
        {onAdd ? (
          <>
            {accounts.length ? <Separator inset={52} /> : null}
            <HapticPressable
              onPress={onAdd}
              haptic="light"
              pressScale={0.98}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12, // same corner as the account tiles (ColorTile: size * 0.3)
                  borderCurve: 'continuous',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.surfaceStrong,
                }}
              >
                <Icon name="plus" md="add" size={17} color={colors.tint} weight="semibold" />
              </View>
              <Text variant="body" weight="medium" color="tint" style={{ flex: 1 }}>
                {addLabel}
              </Text>
            </HapticPressable>
          </>
        ) : null}
      </View>
    </Panel>
  )
}

const WalletScreen = () => {
  const colors = useColors()
  const { user, togglePrivacy, addTransfer, editAccount, addAccount, deleteAccount } = use(ExpensiaContext)
  const strings = useTranslation()
  const t = strings.walletScreen
  const { data: accounts = [] } = useAccounts()
  const colorOf = accountColorMap(accounts)

  const sorted = useMemo(() => sortAccountsByName(accounts), [accounts])
  const liquid = useMemo(() => sorted.filter((a) => !a?.isCC), [sorted])
  const cards = useMemo(() => sorted.filter((a) => a?.isCC), [sorted])

  // Transfer
  const [amount, setAmount] = useState('')
  const [amountError, setAmountError] = useState(false)
  const [from, setFrom] = useState(null)
  const [to, setTo] = useState(null)
  const [fromVisible, setFromVisible] = useState(false)
  const [toVisible, setToVisible] = useState(false)
  const [transferring, setTransferring] = useState(false)

  useEffect(() => {
    if (!sorted.length) return
    const fromDefault = liquid[0] ?? null
    setFrom((prev) => sorted.find((a) => a.id === prev?.id) ?? fromDefault)
    setTo((prev) => sorted.find((a) => a.id === prev?.id) ?? (fromDefault && sorted.find((a) => a.id !== fromDefault.id)) ?? sorted[1] ?? null)
  }, [sorted, liquid])

  const handleTransfer = () => {
    if (!parseAmountInput(amount)) {
      setAmountError(false)
      requestAnimationFrame(() => setAmountError(true))
      return
    }
    if (!from?.id || !to?.id) return
    if (from.id === to.id) {
      haptics.error()
      Alert.alert(t.alertSameAccountTitle, t.alertSameAccountDesc)
      return
    }
    haptics.light()
    Alert.alert(
      strings.transferConfirm.title,
      `${strings.transferConfirm.body(from.name, to.name, amount)}\n\n${strings.transferConfirm.note}`,
      [
        { text: strings.transferConfirm.cancel, style: 'cancel' },
        {
          text: strings.transferConfirm.confirm,
          isPreferred: true,
          onPress: async () => {
            setTransferring(true)
            try {
              await addTransfer({ fromAccountId: from.id, toAccountId: to.id, amount: amount.replace(/,/g, ''), fromName: from.name, toName: to.name })
              haptics.success()
              setAmount('')
            } finally {
              setTransferring(false)
            }
          },
        },
      ]
    )
  }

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
  const [bankVisible, setBankVisible] = useState(false)
  const bank = bankOf(icon) // a bank logo instead of an icon: its brand color replaces the swatches

  // Each section adds its own kind: a liquid account or a credit card
  const openAdd = (asCard = false) => {
    setEditing(null)
    setName('')
    setIcon(asCard ? 'credit-card-outline' : 'bank')
    setColor(null)
    setIsCC(asCard)
    setBalance('')
    setNameError(false)
    setSheetVisible(true)
  }

  const openEdit = (account) => {
    setEditing(account)
    setName(account.name)
    setIcon(account.icon)
    setColor(colorInPalette(account.color, accountPalette(account)))
    setNameError(false)
    setSheetVisible(true)
  }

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

  const saveAccount = () => {
    if (!name.trim() || name === '.') {
      setNameError(true)
      haptics.error()
      return
    }
    if (editing) {
      editAccount(editing.id, name.trim(), icon, bank ? null : color)
    } else {
      const raw = parseAmountInput(balance)
      addAccount(name.trim(), icon, isCC, isCC ? -Math.abs(raw) : raw, bank ? null : color)
    }
    haptics.success()
    setSheetVisible(false)
  }

  return (
    <Screen>
      <Stack.Screen.Title large>{t.title}</Stack.Screen.Title>
      <SettingsButton />
      {/* Same hide-amounts eye as Summary, since balances are what this page shows */}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={user?.isPrivacyEnabled ? 'eye.slash' : 'eye'}
          accessibilityLabel={strings.mainScreen.privacy}
          onPress={() => {
            haptics.selection()
            togglePrivacy()
          }}
        />
      </Stack.Toolbar>

      {accounts.length === 0 ? (
        <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.xxxl }}>
          <Icon name="wallet.bifold" md="account_balance_wallet" size={44} color={colors.tertiaryLabel} weight="light" />
          <Text variant="headline">{t.emptyAccounts}</Text>
        </View>
      ) : null}

      {/* Both sections always show, each ending in its own add row, so a card can be the first account */}
      <AccountGroup title={t.liquidSection} accounts={liquid} colorOf={colorOf} onEdit={openEdit} onAdd={() => openAdd(false)} addLabel={t.addAccountBtn} />
      <AccountGroup title={t.ccSection} accounts={cards} colorOf={colorOf} onEdit={openEdit} onAdd={() => openAdd(true)} addLabel={t.addCardBtn} />

      {accounts.length > 1 ? (
        <Panel label={t.transferTitle}>
            <AmountInput value={amount} onChangeText={(v) => { setAmount(v); setAmountError(false) }} error={amountError} size={48} />
            <View>
              <AccountPickerField label={t.fromTxt.replace(':', '')} account={from} color={from ? colorOf.get(from.id) : undefined} onPress={() => setFromVisible(true)} />
              <View style={{ alignItems: 'center', marginVertical: -14, zIndex: 2 }}>
                <GlassIconButton
                  icon="arrow.up.arrow.down"
                  md="swap_vert"
                  size={36}
                  haptic="selection"
                  accessibilityLabel={t.swap}
                  disabled={!to || to.isCC}
                  onPress={() => {
                    setFrom(to)
                    setTo(from)
                  }}
                />
              </View>
              <AccountPickerField label={t.toTxt.replace(':', '')} account={to} color={to ? colorOf.get(to.id) : undefined} onPress={() => setToVisible(true)} />
            </View>
            <Button title={transferring ? t.btnTransfering : t.btnTransfer} icon="arrow.left.arrow.right" loading={transferring} onPress={handleTransfer} />
        </Panel>
      ) : null}

      <ModalSelect modalVisible={fromVisible} setModalVisible={setFromVisible} data={liquid} selectedValue={from} handleSelectedModal={setFrom} />
      <ModalSelect modalVisible={toVisible} setModalVisible={setToVisible} data={accounts} selectedValue={to} handleSelectedModal={setTo} />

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
          leading={<AccountTile color={pickedColor(color, kind) ?? autoColor} size={28} icon={icon} iconSize={16} ink={accountInk({ color, isCC: kind === 'credit' })} />}
        />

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

        <BankField icon={icon} strings={strings.bankPicker} onPress={() => setBankVisible(true)} onClear={() => setIcon(kind === 'credit' ? 'credit-card-outline' : 'bank')} />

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

        {bank ? null : <ColorSwatches value={color} onChange={setColor} autoColor={autoColor} palette={kind} />}

        {/* Read from the live list so the status updates after a retry */}
        {editing ? (
          <SyncStatusRow entity="account" localId={editing.id} syncStatus={accounts.find(a => a.id === editing.id)?.syncStatus} />
        ) : null}
      </Sheet>

      <BankPickerSheet
        visible={bankVisible}
        onClose={() => setBankVisible(false)}
        selectedIcon={icon}
        strings={strings.bankPicker}
        onPick={(picked) => {
          setIcon(bankIcon(picked.id))
          if (!name.trim()) {
            setName(picked.name)
            setNameError(false)
          }
          setBankVisible(false)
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
    </Screen>
  )
}

export default WalletScreen
