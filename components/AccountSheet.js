import { use, useMemo, useState } from 'react'
import { View } from 'react-native'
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
  parseAmountInput,
} from '@components/ui'
import ColorSwatches from '@components/ColorSwatches'
import AccountTile from '@components/AccountTile'
import { useBankChoice } from '@components/BankPicker'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import { ACCOUNT_ICON_OPTIONS } from '@constants/accountIcons'
import { accountFallbackIcon } from '@utils/banks'
import haptics from '@utils/haptics'
import { accountColorMap, accountInk, accountPalette, colorInPalette, pickedColor } from '@theme/colors'
import { radius, space } from '@theme/tokens'

/**
 * The sheet that adds or edits an account (or a card), with its bank picker and delete prompt.
 * Wallet opens it from its rows; a picker with no accounts yet opens it to add the first one.
 *   const sheet = useAccountSheet({ onCreated: (id) => ... })
 *   sheet.openAdd(asCard) / sheet.openEdit(account), and render {sheet.element}
 * `onCreated` gets the new account's local id once it is saved.
 */
export function useAccountSheet({ onCreated } = {}) {
  const colors = useColors()
  const { editAccount, addAccount, deleteAccount } = use(ExpensiaContext)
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

  // Each section adds its own kind: a liquid account or a credit card
  const openAdd = (asCard = false) => {
    setEditing(null)
    setName('')
    setIcon(accountFallbackIcon(asCard))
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
      editAccount(editing.id, name.trim(), icon, bankChoice.colorToSave)
    } else {
      const raw = parseAmountInput(balance)
      // A failed save already said so in a toast
      addAccount(name.trim(), icon, isCC, isCC ? -Math.abs(raw) : raw, bankChoice.colorToSave)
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
