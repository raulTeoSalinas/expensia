import { use, useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import SettingsButton from '@components/SettingsButton'
import TabTitle from '@components/TabTitle'
import { useHeaderNewTransaction } from '@components/NewTransactionButton'
import SyncStatusIcon from '@components/SyncStatusIcon'
import { Columns, HapticPressable, Icon, Money, Panel, Screen, Separator } from '@components/ui'
import NoAccounts from '@components/NoAccounts'
import { useAccountSheet } from '@components/AccountSheet'
import { ExpensiaContext } from '@context/expensiaContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import { sortAccountsByName } from '@utils/sortAccountsByName'
import haptics from '@utils/haptics'
import { accountColorMap, accountInk } from '@theme/colors'
import AccountTile from '@components/AccountTile'
import { useColors } from '@context/themeContext'
import { space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'
import { useToolbarIcon } from '@utils/toolbarIcon'

function AccountGroup({ title, accounts, colorOf, onEdit, onAdd, addLabel, onPay, payLabel, payA11y }) {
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
              {/* A card with debt gets "Pagar" next to it, in place of the chevron; with none, nothing to pay */}
              {onPay && account.amount < 0 ? (
                <HapticPressable
                  onPress={() => onPay(account)}
                  haptic="light"
                  pressScale={0.94}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={payA11y(account.name)}
                  style={{ paddingHorizontal: space.m, height: 30, justifyContent: 'center', borderRadius: 15, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
                >
                  <Text variant="subhead" weight="bold" style={{ color: colors.onTint }}>{payLabel}</Text>
                </HapticPressable>
              ) : (
                <Icon name="chevron.right" md="chevron_right" size={12} color={colors.tertiaryLabel} weight="bold" />
              )}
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
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const { user, togglePrivacy } = use(ExpensiaContext)
  const strings = useTranslation()
  const newTransaction = useHeaderNewTransaction()
  const t = strings.walletScreen
  const { columns } = useWindowLayout()
  const { data: accounts = [] } = useAccounts()
  const colorOf = accountColorMap(accounts)

  const sorted = useMemo(() => sortAccountsByName(accounts), [accounts])
  const liquid = useMemo(() => sorted.filter((a) => !a?.isCC), [sorted])
  const cards = useMemo(() => sorted.filter((a) => a?.isCC), [sorted])

  // Adds and edits accounts (components/AccountSheet)
  const { openAdd, openEdit, element: accountSheet } = useAccountSheet()

  // A tapped card reminder opens its card here (hooks/useCardReminders): once the card is listed
  const { card: cardParam, at } = useLocalSearchParams()
  useEffect(() => {
    if (!cardParam) return
    const card = accounts.find((a) => String(a.id) === String(cardParam))
    if (!card) return
    router.setParams({ card: undefined, at: undefined })
    openEdit(card)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardParam, at, accounts])

  const liquidGroup = (
    <AccountGroup title={t.liquidSection} accounts={liquid} colorOf={colorOf} onEdit={openEdit} onAdd={() => openAdd(false)} addLabel={t.addAccountBtn} />
  )
  const cardGroup = (
    <AccountGroup
      title={t.ccSection}
      accounts={cards}
      colorOf={colorOf}
      onEdit={openEdit}
      onAdd={() => openAdd(true)}
      addLabel={t.addCardBtn}
      onPay={(card) => router.push({ pathname: '/pay', params: { toId: String(card.id), fixed: '1' } })}
      payLabel={strings.payments.walletPay}
      payA11y={strings.payments.walletPayA11y}
    />
  )

  return (
    <Screen wide>
      <TabTitle>{t.title}</TabTitle>
      <SettingsButton />
      {/* Same hide-amounts eye as Summary, since balances are what this page shows */}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={user?.isPrivacyEnabled ? tbIcon('eye.slash', 'visibility_off') : tbIcon('eye', 'visibility')}
          accessibilityLabel={strings.mainScreen.privacy}
          onPress={() => {
            haptics.selection()
            togglePrivacy()
          }}
        />
        {newTransaction}
      </Stack.Toolbar>

      {accounts.length === 0 ? <NoAccounts /> : null}

      {/* Paying a card and moving money share one sheet (screens/PayScreen), also on the + button */}
      {accounts.length > 1 ? (
        <Panel padding={0} style={{ paddingHorizontal: space.xl }}>
          <HapticPressable
            onPress={() => router.push('/pay')}
            haptic="light"
            pressScale={0.98}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceStrong }}>
              <Icon name="arrow.left.arrow.right" md="swap_horiz" size={17} color={colors.label} weight="semibold" />
            </View>
            <Text variant="body" weight="medium" style={{ flex: 1 }}>{strings.payments.walletMove}</Text>
            <Icon name="chevron.right" md="chevron_right" size={12} color={colors.tertiaryLabel} weight="bold" />
          </HapticPressable>
        </Panel>
      ) : null}

      {/* Both sections always show, each ending in its own add row, so a card can be the first account */}
      {/* On a wide window (an iPad, an open Duo) accounts on one side and cards on the other, the
          same Columns as Resumen; on a phone, one after the other as always */}
      {columns > 1 ? <Columns left={liquidGroup} right={cardGroup} gap={space.xl} /> : (
        <>
          {liquidGroup}
          {cardGroup}
        </>
      )}

      {accountSheet}
    </Screen>
  )
}

export default WalletScreen
