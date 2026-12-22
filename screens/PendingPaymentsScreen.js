import { use, useEffect, useState } from 'react'
import { View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import Text from '@components/Text'
import { HapticPressable, Icon, IconBadge, Money, Panel, Screen, Separator } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import haptics from '@utils/haptics'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { QK, useAccounts, usePendingPayments } from '@hooks/queries'
import { queryOneSQL } from '../services/db'
import { deletePendingPayment, importCapturedPayments, openPendingPayment } from '../services/applePayCapture'
import { formatDayHeader } from '@utils/dates'
import { space } from '@theme/tokens'

/** The "por completar" inbox: Apple Pay payments that need an account or a category. */
const PendingPaymentsScreen = () => {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.applePay
  const lang = useLanguage()
  const qc = useQueryClient()
  const { data: pending, isSuccess } = usePendingPayments()
  const { data: accounts = [] } = useAccounts()
  // Discard asks on the row itself: the trash turns into a Discard button and a second tap removes
  // it. No system alert, so discarding several in a row never stacks one alert window on another.
  const [confirmingId, setConfirmingId] = useState(null)
  useEffect(() => {
    if (!confirmingId) return
    const timer = setTimeout(() => setConfirmingId(null), 4000)
    return () => clearTimeout(timer)
  }, [confirmingId])
  const discard = async (id) => {
    setConfirmingId(null)
    haptics.warning()
    await deletePendingPayment(id).catch(() => {})
    qc.invalidateQueries({ queryKey: QK.pendingPayments })
  }
  const { addTransaction } = use(ExpensiaContext)
  // expensia://pending?id=... (a tap on the Live Activity): bring the payment in, then open it in
  // the form. With a category chosen on the activity it's already a transaction: nothing to open.
  const { id: openId } = useLocalSearchParams()
  const [opening, setOpening] = useState(!!openId)
  useEffect(() => {
    if (!openId) return
    let cancelled = false
    ;(async () => {
      await importCapturedPayments({ addTransaction }).catch(() => 0)
      const row = await queryOneSQL('SELECT * FROM pending_payments WHERE id = ?', [String(openId)]).catch(() => null)
      qc.invalidateQueries({ queryKey: QK.pendingPayments })
      if (cancelled) return
      if (row) openPendingPayment(row, { replace: true })
      else setOpening(false)
    })()
    return () => {
      cancelled = true
    }
    // Once per link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId])

  // The last one finished or discarded: nothing left to show
  useEffect(() => {
    if (!opening && isSuccess && pending.length === 0) router.back()
  }, [opening, isSuccess, pending?.length])

  const accountName = (id) => accounts.find((a) => String(a.id) === String(id))?.name

  return (
    <Screen contentStyle={{ gap: space.l }}>
      <Stack.Screen.Title>{t.listTitle}</Stack.Screen.Title>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel={strings.settingsScreen.cancelBtn} onPress={() => router.back()} />
      </Stack.Toolbar>

      <Text variant="subhead" color="secondaryLabel">
        {t.listHint}
      </Text>

      <Panel padding={0} gap={0} style={{ paddingHorizontal: space.l }}>
        {(pending ?? []).map((p, i) => {
          const detail = [accountName(p.accountId) ?? p.cardName ?? t.noAccount, formatDayHeader(p.date, lang)].join(' · ')
          return (
            <View key={p.id}>
              {i > 0 ? <Separator inset={48} /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                <HapticPressable
                  pressScale={0.98}
                  onPress={() => (confirmingId ? setConfirmingId(null) : openPendingPayment(p))}
                  accessibilityRole="button"
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m }}
                >
                  <IconBadge icon="creditcard.fill" md="credit_card" color={colors.tint} size={36} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="body" weight="medium" numberOfLines={1}>
                      {p.merchant || t.untitled}
                    </Text>
                    <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>
                      {detail}
                    </Text>
                  </View>
                  <Money amount={p.amount} variant="amountS" style={{ fontSize: 16 }} />
                </HapticPressable>
                {confirmingId === p.id ? (
                  <HapticPressable
                    haptic="none"
                    hitSlop={8}
                    onPress={() => discard(p.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t.discard}
                    accessibilityHint={t.discardDesc}
                    style={{ backgroundColor: colors.danger, borderRadius: 999, paddingHorizontal: space.m, paddingVertical: 6 }}
                  >
                    <Text variant="footnote" weight="semibold" style={{ color: '#ffffff' }}>
                      {t.discard}
                    </Text>
                  </HapticPressable>
                ) : (
                  <HapticPressable
                    haptic="selection"
                    hitSlop={10}
                    onPress={() => setConfirmingId(p.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t.discard}
                  >
                    <Icon name="trash" md="delete" size={17} color={colors.danger} />
                  </HapticPressable>
                )}
              </View>
            </View>
          )
        })}
      </Panel>

    </Screen>
  )
}

export default PendingPaymentsScreen
