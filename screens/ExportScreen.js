import { useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { Stack } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import Text from '@components/Text'
import ModalDate from '@components/ModalDate'
import AccountTile from '@components/AccountTile'
import { useAccountBadges } from '@components/TransactionCard'
import { Button, Chip, ChipGroup, HapticPressable, Icon, ListRow, Panel, Screen, Separator, Toggle } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useSubscription } from '@context/subscriptionContext'
import { useAccounts } from '@hooks/queries'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { radius, space } from '@theme/tokens'
import { countExport, FORMATS, isoDay, loadExport, PERIODS, periodRange, PRO_FORMATS } from '../services/exportData'
import { longDay } from '../services/exportFiles'
import { shareExport, writeExport } from '../services/exportShare'

const FORMAT_ICONS = {
  csv: { name: 'doc.plaintext', md: 'description' },
  xlsx: { name: 'tablecells', md: 'table_chart' },
  pdf: { name: 'doc.richtext', md: 'picture_as_pdf' },
}

// A choice that is on or off: a filled checkmark or an empty circle
function Check({ on }) {
  const colors = useColors()
  return on ? (
    <Icon name="checkmark.circle.fill" md="check_circle" size={22} color={colors.tint} />
  ) : (
    <Icon name="circle" md="radio_button_unchecked" size={22} color={colors.tertiaryLabel} />
  )
}

function Tag({ label, strong }) {
  const colors = useColors()
  return (
    <View
      style={{
        paddingHorizontal: space.s,
        paddingVertical: 2,
        borderRadius: radius.capsule,
        backgroundColor: strong ? colors.tintFill : colors.surfaceStrong,
      }}
    >
      <Text variant="caption2" weight="bold" style={{ color: strong ? colors.onTint : colors.secondaryLabel, letterSpacing: 0.4 }}>
        {label}
      </Text>
    </View>
  )
}

/**
 * Ajustes > Exportar datos: a period, some or all accounts and a format, then the file goes to
 * the share sheet. The CSV is free; Excel and the PDF report open the Pro sheet when the plan
 * needs it (the same gate as the AI features). Reads only the phone's SQLite.
 */
export default function ExportScreen() {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.exportScreen
  const lang = useLanguage() === 'en' ? 'en' : 'es'
  const { gate, needsPro } = useSubscription()
  const { data: accounts = [] } = useAccounts()

  const [period, setPeriod] = useState('thisMonth')
  const today = isoDay(new Date())
  const [custom, setCustom] = useState(() => ({ start: `${today.slice(0, 8)}01`, end: today }))
  const [picking, setPicking] = useState(null) // 'start' | 'end'
  // The date sheet's footer can keep an old render, so the pick goes by a ref
  const pickingRef = useRef(null)
  pickingRef.current = picking
  const [allAccounts, setAllAccounts] = useState(true)
  const accountBadge = useAccountBadges()
  const [picked, setPicked] = useState(() => new Set())
  const [format, setFormat] = useState('csv')
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => periodRange(period, new Date(), custom, lang), [period, custom, lang])
  // Accounts deleted since they were picked drop out
  const accountIds = allAccounts ? null : accounts.filter((a) => picked.has(a.id)).map((a) => a.id)
  const idsKey = accountIds ? accountIds.join(',') : 'all'

  const { data: count = null } = useQuery({
    queryKey: ['exportCount', range.start, range.end, idsKey],
    queryFn: () => countExport(range, accountIds),
    staleTime: 0,
  })

  const toggleAccount = (id) => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const noAccounts = !allAccounts && accountIds.length === 0
  const empty = count === 0
  const proLocked = needsPro && PRO_FORMATS.includes(format)

  const onExport = async () => {
    if (busy || noAccounts || empty) return
    if (PRO_FORMATS.includes(format) && gate('export')) return
    setBusy(true)
    try {
      const data = await loadExport(range, accountIds, lang, t.file.noCategory)
      data.accountsLabel = accountIds ? accounts.filter((a) => accountIds.includes(a.id)).map((a) => a.name).join(', ') : t.file.allAccounts
      const uri = await writeExport(data, format, t, lang, { generatedOn: longDay(isoDay(new Date()), lang) })
      haptics.success()
      await shareExport(uri, format, t.shareTitle)
    } catch (e) {
      console.log('Export failed:', e?.message)
      haptics.error()
      showAlert(t.errorTitle, t.errorBody)
    } finally {
      setBusy(false)
    }
  }

  const buttonTitle = noAccounts ? t.noAccountsBtn : empty ? t.emptyBtn : t.exportBtn[format]

  return (
    <Screen
      footer={
        <View style={{ gap: space.s }}>
          {count != null && !noAccounts ? (
            <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center' }}>
              {t.count(count)}
            </Text>
          ) : null}
          <Button
            title={buttonTitle}
            icon={proLocked ? 'lock.fill' : 'square.and.arrow.up'}
            iconMd={proLocked ? 'lock' : 'ios_share'}
            haptic="medium"
            loading={busy}
            disabled={noAccounts || empty}
            onPress={onExport}
          />
        </View>
      }
    >
      <Stack.Screen.Title>{t.title}</Stack.Screen.Title>

      <Panel label={t.period} gap={space.m}>
        <ChipGroup>
          {PERIODS.map((p) => (
            <Chip key={p} label={t.periods[p]} selected={period === p} onPress={() => setPeriod(p)} />
          ))}
        </ChipGroup>
        {period === 'custom' ? (
          <View>
            <ListRow
              title={t.from}
              trailing={
                <Text variant="body" color="secondaryLabel">
                  {longDay(range.start, lang)}
                </Text>
              }
              chevron
              onPress={() => setPicking('start')}
            />
            <Separator />
            <ListRow
              title={t.to}
              trailing={
                <Text variant="body" color="secondaryLabel">
                  {longDay(range.end, lang)}
                </Text>
              }
              chevron
              onPress={() => setPicking('end')}
            />
          </View>
        ) : null}
      </Panel>

      <Panel label={t.accounts} gap={space.xs}>
        <ListRow
          leading={<Icon name="wallet.bifold" md="account_balance_wallet" size={20} color={colors.secondaryLabel} style={{ width: 30 }} />}
          title={t.allAccounts}
          trailing={
            <Toggle
              value={allAccounts}
              onValueChange={(v) => {
                setAllAccounts(v)
                // Turning "all" off starts from every account checked: unchecking is quicker
                if (!v) setPicked(new Set(accounts.map((a) => a.id)))
              }}
              accessibilityLabel={t.allAccounts}
            />
          }
        />
        {!allAccounts
          ? accounts.map((a) => (
              <View key={a.id}>
                <Separator inset={44} />
                <HapticPressable
                  haptic="selection"
                  pressScale={0.98}
                  onPress={() => toggleAccount(a.id)}
                  accessibilityRole="checkbox"
                  accessibilityLabel={a.name}
                  accessibilityState={{ checked: picked.has(a.id) }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, minHeight: 52 }}>
                    {/* The account's logo or icon, as in Cartera */}
                    <View style={{ width: 30, alignItems: 'center' }}>
                      <AccountTile {...(accountBadge(a.id) ?? {})} size={28} iconSize={15} />
                    </View>
                    <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                      {a.name}
                    </Text>
                    <Check on={picked.has(a.id)} />
                  </View>
                </HapticPressable>
              </View>
            ))
          : null}
      </Panel>

      <Panel label={t.format} gap={space.xs}>
        {FORMATS.map((f, i) => {
          const pro = PRO_FORMATS.includes(f)
          return (
            <View key={f}>
              {i > 0 ? <Separator inset={44} /> : null}
              <HapticPressable
                haptic="selection"
                pressScale={0.98}
                onPress={() => setFormat(f)}
                accessibilityRole="radio"
                accessibilityLabel={`${t.formats[f].title}, ${pro ? t.pro : t.free}, ${t.formats[f].body}`}
                accessibilityState={{ selected: format === f }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, minHeight: 52 }}>
                  <Icon name={FORMAT_ICONS[f].name} md={FORMAT_ICONS[f].md} size={20} color={colors.secondaryLabel} style={{ width: 30 }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                      <Text variant="body">{t.formats[f].title}</Text>
                      <Tag label={pro ? t.pro : t.free} strong={pro} />
                    </View>
                    <Text variant="footnote" color="secondaryLabel" numberOfLines={2}>
                      {t.formats[f].body}
                    </Text>
                  </View>
                  <Check on={format === f} />
                </View>
              </HapticPressable>
            </View>
          )
        })}
      </Panel>

      <ModalDate
        modalVisible={picking !== null}
        setModalVisible={(v) => {
          if (!v) setPicking(null)
        }}
        selectedDate={picking === 'end' ? range.end : range.start}
        setSelectedDate={(d) => {
          const side = pickingRef.current ?? 'start'
          setCustom((prev) => ({ ...prev, [side]: d }))
        }}
        title={picking === 'end' ? t.toTitle : t.fromTitle}
      />
    </Screen>
  )
}
