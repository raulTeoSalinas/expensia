import { use, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, Stack } from 'expo-router'
import Text from '@components/Text'
import AccountTile from '@components/AccountTile'
import ModalDelete from '@components/ModalDelete'
import SyncStatusRow from '@components/SyncStatusRow'
import { HapticPressable, Icon, MoneyHero, Screen } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { accountColorMap, accountInk } from '@theme/colors'
import { space } from '@theme/tokens'
import { formatDayHeader } from '@utils/dates'
import haptics from '@utils/haptics'
import { useToolbarIcon } from '@utils/toolbarIcon'

function Row({ label, children }) {
  const colors = useColors()
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.l }}>
        <Text variant="caption2" color="secondaryLabel" style={{ width: 64, letterSpacing: 1.6, textTransform: 'uppercase' }}>
          {label}
        </Text>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, minWidth: 0 }}>{children}</View>
      </View>
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }} />
    </>
  )
}

/**
 * A balance adjustment, opened from its row: read only, since it only stands for "the balance was
 * squared with the bank that day" (Editar cuenta makes it). Shows the signed amount, the account and
 * the date, and one button that deletes it, which puts the balance back the usual way.
 */
export default function AdjustmentDetail({ tx, accounts, strings, lang }) {
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const t = strings.transactionScreen.adjustment
  const { removeTransaction } = use(ExpensiaContext)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const account = accounts.find((a) => a.id === tx.accountId) ?? null
  const color = account ? accountColorMap(accounts).get(account.id) : null
  const title = tx.description?.trim() || t.label
  const signed = tx.type === 'i' ? Math.abs(Number(tx.amount)) : -Math.abs(Number(tx.amount))

  const onDelete = async () => {
    try {
      await removeTransaction(tx.id)
      haptics.warning()
      router.back()
    } catch {
      // The toast already said it failed
    }
  }

  return (
    <Screen contentStyle={{ gap: space.xxl, paddingTop: space.l }}>
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel="Close" onPress={() => { haptics.light(); router.back() }} />
      </Stack.Toolbar>

      <View style={{ gap: space.m }}>
        {/* The eyebrow only when the title says something else (an edited description) */}
        {title !== t.label ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Icon name="plusminus" md="exposure" size={12} color={colors.secondaryLabel} weight="bold" />
            <Text variant="caption2" color="secondaryLabel" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>
              {t.label}
            </Text>
          </View>
        ) : null}
        <Text variant="title1" weight="bold" numberOfLines={2}>{title}</Text>
        <MoneyHero amount={signed} size={56} />
        <Text variant="footnote" color="secondaryLabel">{t.explain}</Text>
      </View>

      <View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }} />
        {account ? (
          <Row label={t.account}>
            <AccountTile icon={account.icon} color={color ?? colors.surfaceStrong} size={30} iconSize={16} ink={accountInk(account)} />
            <Text variant="title3" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{account.name}</Text>
          </Row>
        ) : null}
        <Row label={t.date}>
          <Text variant="title3" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{formatDayHeader(tx.date, lang)}</Text>
        </Row>
      </View>

      <SyncStatusRow entity="transaction" localId={tx.id} syncStatus={tx.syncStatus} />

      <HapticPressable
        haptic="none"
        pressScale={0.97}
        onPress={() => setConfirmVisible(true)}
        accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', paddingVertical: space.s }}
      >
        <Icon name="trash" md="delete" size={15} color={colors.danger} />
        <Text variant="callout" weight="medium" color="danger">{t.delete}</Text>
      </HapticPressable>

      <ModalDelete
        modalVisible={confirmVisible}
        setModalVisible={setConfirmVisible}
        title={t.deleteTitle}
        description={t.deleteBody(account?.name ?? '—')}
        confirmButtonLabel={t.delete}
        onPressDelete={onDelete}
      />
    </Screen>
  )
}
