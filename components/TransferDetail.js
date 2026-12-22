import { use, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, Stack } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import Text from '@components/Text'
import AccountTile from '@components/AccountTile'
import ModalDate from '@components/ModalDate'
import ModalDelete from '@components/ModalDelete'
import SyncStatusRow from '@components/SyncStatusRow'
import { HapticPressable, Icon, MoneyHero, Screen } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { querySQL } from '../services/db'
import { accountColorMap, accountInk } from '@theme/colors'
import { space } from '@theme/tokens'
import { formatDayHeader } from '@utils/dates'
import haptics from '@utils/haptics'
import { findTransferPartner } from '@utils/transfers'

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

function AccountValue({ account, color }) {
  const colors = useColors()
  return (
    <>
      <AccountTile icon={account.icon} color={color ?? colors.surfaceStrong} size={30} iconSize={16} ink={accountInk(account)} />
      <Text variant="title3" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{account.name}</Text>
    </>
  )
}

/**
 * A transfer or card payment, opened from either of its rows: read only, since its two halves only
 * make sense together. Says what it was ("Pago a BBVA Oro"), the amount, from, to and the date,
 * a "Cambiar fecha" that moves both halves to another day (updateTransferDate), and one button
 * that deletes both halves (removeTransfer). A row without transferId (or whose
 * pair isn't here) shows only its own account, and the confirmation says only this half goes.
 */
export default function TransferDetail({ tx, accounts, strings, lang }) {
  const colors = useColors()
  const t = strings.payments
  const { removeTransfer, updateTransferDate } = use(ExpensiaContext)
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [dateVisible, setDateVisible] = useState(false)
  const colorOf = accountColorMap(accounts)

  const { data: partner = null, isFetched } = useQuery({
    queryKey: ['transferPartner', tx.id, tx.transferId ?? null],
    queryFn: async () => (await findTransferPartner(querySQL, tx)) ?? null,
    staleTime: 0,
  })

  const out = tx.globalCategoryId === 'transfer_out' ? tx : partner
  const inn = tx.globalCategoryId === 'transfer_in' ? tx : partner
  const from = out ? accounts.find((a) => a.id === out.accountId) ?? null : null
  const to = inn ? accounts.find((a) => a.id === inn.accountId) ?? null : null
  const isPayment = !!to?.isCC || !!tx.transferIsCard
  // Without its pair, the row's own description, whatever it says
  const title = partner && to ? (isPayment ? t.outPay(to.name) : t.outTransfer(to.name)) : tx.description || (isPayment ? t.cardPaymentLabel : t.transferLabel)
  const own = accounts.find((a) => a.id === tx.accountId)

  // Both halves move together (only this one without a pair); the detail refreshes from the query
  const onChangeDate = async (date) => {
    if (date === tx.date) return
    try {
      await updateTransferDate(tx.id, date)
      haptics.success()
    } catch {
      // The toast already said it failed
    }
  }

  const onDelete = async () => {
    try {
      await removeTransfer(tx.id)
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
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => { haptics.light(); router.back() }} />
      </Stack.Toolbar>

      <View style={{ gap: space.m }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Icon name="arrow.left.arrow.right" md="swap_horiz" size={12} color={colors.secondaryLabel} weight="bold" />
          <Text variant="caption2" color="secondaryLabel" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>
            {isPayment ? t.cardPaymentLabel : t.transferLabel}
          </Text>
        </View>
        <Text variant="title1" weight="bold" numberOfLines={2}>{title}</Text>
        <MoneyHero amount={Math.abs(Number(tx.amount))} size={56} />
      </View>

      <View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }} />
        {from ? (
          <Row label={t.from}>
            <AccountValue account={from} color={colorOf.get(from.id)} />
          </Row>
        ) : null}
        {to ? (
          <Row label={t.to}>
            <AccountValue account={to} color={colorOf.get(to.id)} />
          </Row>
        ) : null}
        <HapticPressable
          onPress={() => setDateVisible(true)}
          disabled={!isFetched}
          pressScale={0.985}
          accessibilityRole="button"
          accessibilityLabel={`${t.date}: ${formatDayHeader(tx.date, lang)}`}
          accessibilityHint={t.changeDate}
        >
          <Row label={t.date}>
            <Text variant="title3" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{formatDayHeader(tx.date, lang)}</Text>
            <Icon name="chevron.right" md="chevron_right" size={13} color={colors.tertiaryLabel} weight="semibold" />
          </Row>
        </HapticPressable>
      </View>

      <SyncStatusRow entity="transaction" localId={tx.id} syncStatus={tx.syncStatus} />

      <View style={{ gap: space.xs }}>
        <HapticPressable
          pressScale={0.97}
          disabled={!isFetched}
          onPress={() => setDateVisible(true)}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', paddingVertical: space.s }}
        >
          <Icon name="calendar" md="calendar_today" size={15} color={colors.tint} />
          <Text variant="callout" weight="medium" color="tint">{t.changeDate}</Text>
        </HapticPressable>
        <HapticPressable
          haptic="none"
          pressScale={0.97}
          disabled={!isFetched}
          onPress={() => setConfirmVisible(true)}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, alignSelf: 'flex-start', paddingVertical: space.s }}
        >
          <Icon name="trash" md="delete" size={15} color={colors.danger} />
          <Text variant="callout" weight="medium" color="danger">{isPayment ? t.deletePay : t.deleteTransfer}</Text>
        </HapticPressable>
      </View>

      <ModalDate modalVisible={dateVisible} setModalVisible={setDateVisible} selectedDate={tx.date} setSelectedDate={onChangeDate} title={t.changeDate} />
      <ModalDelete
        modalVisible={confirmVisible}
        setModalVisible={setConfirmVisible}
        title={isPayment ? t.deletePayTitle : t.deleteTransferTitle}
        description={partner && from && to ? t.deleteBoth(from.name, to.name) : t.deleteOneHalf(own?.name ?? '—')}
        confirmButtonLabel={isPayment ? t.deletePay : t.deleteTransfer}
        onPressDelete={onDelete}
      />
    </Screen>
  )
}
