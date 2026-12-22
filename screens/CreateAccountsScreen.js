import { Children, cloneElement, isValidElement, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Animated, { Easing, FadeOut, interpolate, LinearTransition, useAnimatedStyle, useReducedMotion, withDelay, withTiming } from 'react-native-reanimated'
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { AmountInput, parseAmountInput, Button, Chip, FieldLabel, HapticPressable, Icon, MappedIcon, Screen, Sheet } from '@components/ui'
import { ACCOUNT_ICON_OPTIONS } from '@constants/accountIcons'
import { stash } from '@utils/routeHandoff'
import { useColors } from '@context/themeContext'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { accountColor, accountEdge, accountInk, colorInPalette, palette } from '@theme/colors'
import AccountTile, { BankTile } from '@components/AccountTile'
import BankPickerSheet, { BankField } from '@components/BankPicker'
import { bankIcon, bankOf } from '@utils/banks'
import ColorSwatches from '@components/ColorSwatches'
import { font, radius, space } from '@theme/tokens'

// Rows cascade in once the push transition is under way: each rises 14pt and grows from 96%
// while it fades in, then its icon follows a beat later. Ease-out only, nothing overshoots.
const CASCADE_START = 160
const CASCADE_STEP = 70

function rowEnter(delay) {
  return () => {
    'worklet'
    const t = { duration: 520, easing: Easing.out(Easing.poly(4)) }
    return {
      initialValues: {
        opacity: 0,
        transform: [{ translateY: 14 }, { scale: 0.96 }],
      },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: 360, easing: Easing.out(Easing.quad) })),
        transform: [{ translateY: withDelay(delay, withTiming(0, t)) }, { scale: withDelay(delay, withTiming(1, t)) }],
      },
    }
  }
}

function iconEnter(delay) {
  return () => {
    'worklet'
    const t = { duration: 460, easing: Easing.out(Easing.cubic) }
    return {
      initialValues: { opacity: 0, transform: [{ scale: 0.6 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, t)),
        transform: [{ scale: withDelay(delay, withTiming(1, t)) }],
      },
    }
  }
}

export { accountColor }

const rowLayout = LinearTransition.duration(300).easing(Easing.out(Easing.cubic))

const headlineStyle = {
  ...font('600'),
  fontSize: 36,
  lineHeight: 41,
  letterSpacing: -1.2,
}

/**
 * Editorial heading shared by both onboarding steps: a small step counter and a large question
 * with one word in lime, like the welcome screen.
 */
export function OnboardingHeading({ step, title, accent, after, subtitle }) {
  const colors = useColors()
  return (
    <View style={{ gap: space.m }}>
      <Text variant="subhead" color="tertiaryLabel">
        {step}
      </Text>
      <Text style={[headlineStyle, { color: colors.label }]} accessibilityRole="header">
        {title}
        <Text style={[headlineStyle, { color: colors.tint }]}>{accent}</Text>
        {after}
      </Text>
      {subtitle ? (
        <Text variant="callout" color="secondaryLabel" style={{ lineHeight: 22 }}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  )
}

/**
 * Hairline list of onboarding rows. Rows present when the screen opens cascade in one after
 * another; rows added later animate in right away.
 */
export function OnboardingRowList({ children }) {
  const colors = useColors()
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
  }, [])
  let i = 0
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.separator }}>
      {Children.map(children, (child) =>
        isValidElement(child)
          ? cloneElement(child, {
              enterDelay: mounted.current ? 0 : CASCADE_START + CASCADE_STEP * i++,
            })
          : child
      )}
    </View>
  )
}

// Rows are transparent over the screen gradient, so the action stays invisible until the row moves.
function DeleteAction({ label, onPress, progress }) {
  const colors = useColors()
  const reveal = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.2], [0, 1], 'clamp'),
  }))
  return (
    <Animated.View style={[{ width: 92 }, reveal]}>
      <HapticPressable
        haptic="medium"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          backgroundColor: colors.danger,
        }}
      >
        <Icon name="trash" md="delete" size={18} color={palette.white} />
        <Text variant="caption" weight="medium" style={{ color: palette.white }}>
          {label}
        </Text>
      </HapticPressable>
    </Animated.View>
  )
}

/**
 * Onboarding account row: tap the icon or name to edit it in a sheet, type the amount inline,
 * swipe left to delete. Shared with CreateCCScreen.
 */
export function OnboardingAccountRow({ account, isCC = false, onChangeAmount, onEdit, onDelete, deleteLabel, editHint, enterDelay = 0 }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  // Entering animations only run on mount, so build them once.
  const [enter] = useState(() => (reduce ? {} : { row: rowEnter(enterDelay), icon: iconEnter(enterDelay + 110) }))
  const remove = () => onDelete(account.id)

  return (
    <Animated.View entering={enter.row} exiting={FadeOut.duration(160)} layout={rowLayout}>
      <ReanimatedSwipeable
        friction={1.6}
        rightThreshold={40}
        overshootRight={false}
        renderRightActions={(progress, _t, methods) => (
          <DeleteAction
            progress={progress}
            label={deleteLabel}
            onPress={() => {
              methods.close()
              remove()
            }}
          />
        )}
      >
        <View
          accessibilityActions={[{ name: 'delete', label: deleteLabel }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && remove()}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            minHeight: 64,
            borderBottomWidth: 1,
            borderBottomColor: colors.separator,
          }}
        >
          <HapticPressable
            haptic="light"
            pressScale={0.97}
            onPress={() => onEdit(account)}
            accessibilityRole="button"
            accessibilityHint={editHint}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, alignSelf: 'stretch' }}
          >
            <Animated.View entering={enter.icon}>
              <AccountTile icon={account.icon} color={accountColor(account)} size={40} iconSize={20} ink={accountInk(account)} />
            </Animated.View>
            <Text variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>
              {account.name}
            </Text>
          </HapticPressable>
          <View style={{ minWidth: 90, maxWidth: 170, alignItems: 'flex-end' }}>
            <AmountInput
              value={account.amount}
              onChangeText={(v) => onChangeAmount(account.id, v)}
              size={22}
              align="left"
              prefix={isCC ? '-$' : '$'}
              color={isCC ? colors.expense : colors.label}
              style={{ justifyContent: 'flex-end' }}
            />
          </View>
        </View>
      </ReanimatedSwipeable>
    </Animated.View>
  )
}

/**
 * Running total with a bar split by account, in each account's color. Before any amount is typed
 * the slices show evenly and dimmed, so the colors are there from the start.
 */
export function SplitBar({ label, accounts, isCC = false }) {
  const colors = useColors()
  if (accounts.length === 0) return null
  const amounts = accounts.map((a) => parseAmountInput(a.amount))
  const total = amounts.reduce((sum, x) => sum + x, 0)
  const empty = total === 0
  const formatted = total.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text variant="subhead" color="tertiaryLabel">
          {label}
        </Text>
        <Text
          style={{ ...font('600'), fontSize: 24, letterSpacing: -0.6, fontVariant: ['tabular-nums'], color: empty ? colors.tertiaryLabel : isCC ? colors.expense : colors.label }}
          accessibilityLabel={`${label} ${isCC ? '-' : ''}$${formatted}`}
        >
          {isCC ? '-$' : '$'}
          {formatted}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', height: 10, gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {accounts.map((a, i) => (
          <Animated.View
            key={a.id}
            layout={rowLayout}
            style={{
              flex: empty ? 1 : Math.max(amounts[i], total * 0.02),
              borderRadius: 5,
              backgroundColor: accountColor(a),
              borderWidth: accountEdge(a) ? 1 : 0,
              borderColor: accountEdge(a) ?? 'transparent',
              opacity: empty || amounts[i] === 0 ? 0.35 : 1,
            }}
          />
        ))}
      </View>
    </View>
  )
}

/**
 * Quick-add chips: one tap adds a common account. Suggestions already in the list are hidden;
 * the last chip opens the sheet to name any other account. A suggestion whose icon is `bank:<id>`
 * carries that bank's logo, on the chip and on the account it adds.
 */
export function QuickAddChips({ label, suggestions, existing, onAdd, otherLabel, onOther }) {
  const colors = useColors()
  const taken = new Set(existing.map((a) => a.name.trim().toLowerCase()))
  const open = suggestions.filter((s) => !taken.has(s.name.toLowerCase()))
  const plus = <Icon name="plus" md="add" size={13} color={colors.secondaryLabel} />
  return (
    <View style={{ gap: space.s }}>
      <Text variant="subhead" color="tertiaryLabel">
        {label}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {open.map((s) => {
          // A suggestion that is a catalog institution shows its logo, and adds the account with it
          const bank = bankOf(s.icon)
          return (
            <Animated.View key={s.name} exiting={FadeOut.duration(140)} layout={rowLayout}>
              <Chip label={s.name} leading={bank ? <BankTile bank={bank} size={20} /> : plus} onPress={() => onAdd(s)} style={bank ? { paddingLeft: space.s } : null} />
            </Animated.View>
          )
        })}
        <Animated.View layout={rowLayout}>
          <Chip label={otherLabel} leading={plus} onPress={onOther} />
        </Animated.View>
      </View>
    </View>
  )
}

/**
 * One sheet to create or edit an account: a large preview of its tile, the name, and the icon grid.
 * `account` null means a new account; `previewId` then gives it the color it will get once added.
 * Shared with CreateCCScreen.
 */
export function AccountSheet({ visible, onClose, onSave, onDelete, account, previewId, strings, isCC = false }) {
  const colors = useColors()
  const t = strings.createAccountsScreen
  const editing = !!account
  const fallbackIcon = isCC ? 'credit-card-outline' : 'bank'
  const [name, setName] = useState('')
  const [icon, setIcon] = useState(fallbackIcon)
  const [color, setColor] = useState(null) // a picked color's name, null = automatic
  const kind = isCC ? 'credit' : 'liquid'
  const [nameError, setNameError] = useState(false)
  const [bankVisible, setBankVisible] = useState(false)
  const bank = bankOf(icon) // a bank logo instead of an icon: its brand color replaces the swatches

  // Start from the tapped account each time the sheet opens.
  useEffect(() => {
    if (!visible) return
    setName(account?.name ?? '')
    setIcon(account?.icon ?? fallbackIcon)
    setColor(colorInPalette(account?.color, kind))
    setNameError(false)
  }, [visible, account, fallbackIcon, kind])

  const autoTone = accountColor({ id: account?.id ?? previewId ?? 1, isCC })
  const tone = accountColor({ id: account?.id ?? previewId ?? 1, isCC, color: bank ? null : color })
  const ink = accountInk({ color, isCC })
  const title = editing ? (isCC ? t.editCardTitle : t.editAccountTitle) : isCC ? t.newCardTitle : t.modalAddAccountTitle

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError(true)
      haptics.error()
      return
    }
    haptics.success()
    onSave({ name: trimmed, icon, color: bank ? null : color })
  }

  return (
    <>
    <Sheet visible={visible} onClose={onClose} title={title} footer={<Button title={editing ? t.saveBtn : t.createBtnTxt} onPress={submit} />}>
      <View style={{ alignItems: 'center', gap: space.l, paddingTop: space.s }}>
        {bank ? (
          <BankTile bank={bank} size={76} />
        ) : (
          <View
            style={{
              width: 76,
              height: 76,
              borderRadius: 22,
              borderCurve: 'continuous',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: tone,
            }}
          >
            <MappedIcon name={icon} size={36} color={ink} />
          </View>
        )}
        <BottomSheetTextInput
          value={name}
          onChangeText={(v) => {
            setName(v)
            setNameError(false)
          }}
          placeholder={isCC ? t.cardName : t.accountName}
          placeholderTextColor={colors.tertiaryLabel}
          maxLength={50}
          returnKeyType="done"
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus={!editing}
          selectionColor={colors.tint}
          cursorColor={colors.tint}
          onSubmitEditing={submit}
          accessibilityLabel={isCC ? t.cardName : t.accountName}
          style={{
            alignSelf: 'stretch',
            textAlign: 'center',
            ...font('600'),
            fontSize: 26,
            lineHeight: 37, // or iOS clips the top of the placeholder (see CreateUserScreen)
            letterSpacing: -0.6,
            color: colors.label,
            paddingBottom: space.s,
            borderBottomWidth: 1.5,
            borderBottomColor: nameError ? colors.danger : colors.tint,
          }}
        />
      </View>

      <BankField icon={icon} strings={strings.bankPicker} onPress={() => setBankVisible(true)} onClear={() => setIcon(fallbackIcon)} />

      <View style={{ gap: space.m }}>
        <FieldLabel>{t.chooseIconTxt}</FieldLabel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
          {ACCOUNT_ICON_OPTIONS.map((option) => {
            const active = icon === option
            return (
              <View key={option} style={{ width: '20%', padding: 4 }}>
                <HapticPressable
                  haptic="selection"
                  pressScale={0.88}
                  onPress={() => setIcon(option)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    aspectRatio: 1,
                    borderRadius: radius.l,
                    borderCurve: 'continuous',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? tone : colors.surface,
                  }}
                >
                  <MappedIcon name={option} size={24} color={active ? ink : colors.secondaryLabel} />
                </HapticPressable>
              </View>
            )
          })}
        </View>
      </View>

      {bank ? null : <ColorSwatches value={color} onChange={setColor} autoColor={autoTone} palette={kind} />}

      {editing ? (
        <HapticPressable
          haptic="medium"
          pressScale={0.97}
          onPress={() => onDelete(account.id)}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.m }}
        >
          <Icon name="trash" md="delete" size={16} color={colors.danger} />
          <Text variant="body" weight="medium" color="danger">
            {isCC ? t.deleteCard : t.deleteAccount}
          </Text>
        </HapticPressable>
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
    </>
  )
}

/** Appends an account with the next local id (ids only key the list). */
export const appendAccount = (prev, account, firstId = 1) => [
  ...prev,
  {
    id: prev.length === 0 ? firstId : prev[prev.length - 1].id + 1,
    amount: '',
    ...account,
  },
]

const CreateAccountsScreen = () => {
  const { userName = '', language = 'en' } = useLocalSearchParams()
  const strings = language === 'en' ? en : es
  const t = strings.createAccountsScreen

  const [accounts, setAccounts] = useState([
    { id: 1, name: t.bank, icon: 'bank', amount: '', isCC: false },
    { id: 2, name: t.cash, icon: 'cash', amount: '', isCC: false },
    { id: 3, name: t.savings, icon: 'piggy-bank', amount: '', isCC: false },
  ])
  const [editing, setEditing] = useState(null) // null | 'new' | account
  const [showEmptyError, setShowEmptyError] = useState(false)

  const handleChangeAmount = (id, amount) => {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, amount } : a)))
  }

  const handleDeleteAccount = (id) => {
    setAccounts((prev) => prev.filter((a) => a.id !== id))
  }

  const handleAddAccount = ({ name, icon, color = null }) => {
    setAccounts((prev) => appendAccount(prev, { name, icon, color, isCC: false }))
    setShowEmptyError(false)
  }

  const handleSave = ({ name, icon, color }) => {
    if (editing === 'new') handleAddAccount({ name, icon, color })
    else setAccounts((prev) => prev.map((a) => (a.id === editing.id ? { ...a, name, icon, color } : a)))
    setEditing(null)
  }

  const handleNext = () => {
    if (accounts.length === 0) {
      setShowEmptyError(true)
      haptics.error()
      return
    }
    const accountsRightAmount = accounts.map((account) => {
      let amount = account.amount.replace(/,/g, '')
      if (amount === '' || amount === '.') amount = '0'
      return { ...account, amount }
    })
    haptics.medium()
    router.push({
      pathname: '/credit-cards',
      params: { accountsKey: stash(accountsRightAmount), userName, language },
    })
  }

  const name = String(userName).trim()

  return (
    <Screen contentStyle={{ gap: space.xl }} footer={<Button title={t.startBtn} icon="arrow.right" iconMd="arrow_forward" onPress={handleNext} />}>
      <OnboardingHeading step={t.step} title={t.titlePrefix} accent={t.titleAccent} after={name ? `, ${name}?` : '?'} subtitle={t.subtitle} />

      <View style={{ gap: space.m }}>
        <SplitBar label={t.total} accounts={accounts} />
        <OnboardingRowList>
          {accounts.map((account) => (
            <OnboardingAccountRow
              key={account.id}
              account={account}
              onChangeAmount={handleChangeAmount}
              onEdit={setEditing}
              onDelete={handleDeleteAccount}
              deleteLabel={t.deleteBtn}
              editHint={t.editAccountTitle}
            />
          ))}
        </OnboardingRowList>
        <Text variant="footnote" color={showEmptyError ? 'danger' : 'tertiaryLabel'}>
          {accounts.length === 0 ? t.noAccounts : t.swipeHint}
        </Text>
      </View>

      <QuickAddChips label={t.addLabel} suggestions={t.suggestions} existing={accounts} onAdd={handleAddAccount} otherLabel={t.other} onOther={() => setEditing('new')} />

      <AccountSheet
        visible={editing !== null}
        account={editing === 'new' ? null : editing}
        previewId={(accounts[accounts.length - 1]?.id ?? 0) + 1}
        onClose={() => setEditing(null)}
        onSave={handleSave}
        onDelete={(id) => {
          handleDeleteAccount(id)
          setEditing(null)
        }}
        strings={strings}
      />
    </Screen>
  )
}

export default CreateAccountsScreen
