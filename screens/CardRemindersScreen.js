import { use, useCallback, useEffect, useState } from 'react'
import { Linking, View } from 'react-native'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, Icon, ListRow, Panel, Screen, Separator, Sheet, Toggle } from '@components/ui'
import CutoffSheet from '@components/installments/CutoffSheet'
import { CUTOFF_IN_USE, ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { DUE_ALERT_CHOICES, isDueAlert } from '@utils/cardDates'
import {
  cardReminderOf,
  getCardReminderSettings,
  notificationsBlocked,
  setCardReminder,
  upcomingReminders,
} from '@utils/cardReminders'
import { radius, space } from '@theme/tokens'

const atTime = ({ hour, minute }) => {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d
}

/**
 * A card's reminders (utils/cardReminders): one choice for its due date (none, on the day, or 1, 3
 * or 5 days before) and a switch for when its statement closes, at one time of day (9:00 by
 * default). Each needs that date saved on the card: without it, the section offers to add it (the
 * dates sheet). Choosing a reminder asks for notifications the first time. At the bottom, the next
 * one that will fire.
 */
export default function CardRemindersScreen() {
  const { id } = useLocalSearchParams()
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.cardDates
  const { user, editAccount } = use(ExpensiaContext)
  const language = user?.language
  const { data: accounts = [] } = useAccounts()
  const card = accounts.find((a) => String(a.id) === String(id))
  const cards = accounts.filter((a) => a?.isCC)

  const [settings, setSettings] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [datesSheet, setDatesSheet] = useState(null) // null | 'cutoff' | 'due'
  const [timeVisible, setTimeVisible] = useState(false)
  const [draftTime, setDraftTime] = useState(new Date())

  useEffect(() => {
    getCardReminderSettings().then((all) => setSettings(cardReminderOf(all, id)))
  }, [id])
  // Notifications turned on or off in Settings while away
  useFocusEffect(useCallback(() => {
    notificationsBlocked().then(setBlocked).catch(() => {})
  }, []))

  if (!card || !settings) return <Screen><Stack.Screen.Title>{card ? t.remindersTitle(card.name) : ''}</Stack.Screen.Title></Screen>

  const locale = language === 'en' ? 'en-US' : 'es-MX'
  const timeText = atTime(settings).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

  // Saved at once; turning one on may ask for notifications first
  const update = async (patch, turningOn = false) => {
    const next = { ...settings, ...patch }
    setSettings(next)
    const ok = await setCardReminder(card, next, cards, language, { asking: turningOn }).catch(() => false)
    if (ok) return
    setSettings(settings)
    haptics.error()
    setBlocked(true)
    showAlert(strings.settingsScreen.notificationsOffTitle, t.denied, [
      { text: strings.settingsScreen.cancelBtn, style: 'cancel' },
      { text: t.openSettings, onPress: () => Linking.openSettings() },
    ])
  }
  const anyOn = isDueAlert(settings.dueAlert) || settings.cutoff
  const dueOptions = [null, ...DUE_ALERT_CHOICES]
  const dueLabel = (v) => (v === null ? t.dueAlertNone : v === 0 ? t.dueAlertOnDay : t.dueAlertBefore(v))

  const saveDates = ({ cutoffDay, dueDay }) => {
    setDatesSheet(null)
    editAccount(card.id, card.name, card.icon, card.color, { cutoffDay, dueDay }).catch((e) => {
      if (e?.message === CUTOFF_IN_USE) showAlert(strings.installments.cutoffInUse)
    })
  }

  const next = card.cutoffDay ? upcomingReminders(card, settings, language)[0] : null

  return (
    <Screen>
      <Stack.Screen.Title>{t.remindersTitle(card.name)}</Stack.Screen.Title>

      {blocked && anyOn ? (
        <Panel padding={space.l} gap={space.s}>
          <Text variant="footnote" style={{ color: colors.warningText }}>{t.denied}</Text>
          <Text variant="footnote" weight="semibold" color="tint" onPress={() => Linking.openSettings()} accessibilityRole="link">{t.openSettings}</Text>
        </Panel>
      ) : null}

      {!card.cutoffDay ? (
        <Panel gap={space.m}>
          <Text variant="body" color="secondaryLabel">{t.noCutoff}</Text>
          <Button title={t.addCutoff} variant="secondary" onPress={() => setDatesSheet('cutoff')} />
        </Panel>
      ) : (
        <>
          <Panel label={card.dueDay ? t.dueSection(card.dueDay) : t.dueTab} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: space.l }}>
            {card.dueDay ? (
              <View accessibilityRole="radiogroup" accessibilityLabel={t.dueAlertTitle}>
                <Text variant="subhead" weight="semibold" style={{ paddingTop: space.xs, paddingBottom: space.xs }}>{t.dueAlertTitle}</Text>
                {dueOptions.map((v, i) => {
                  const chosen = (isDueAlert(settings.dueAlert) ? Number(settings.dueAlert) : null) === v
                  return (
                    <View key={String(v)}>
                      {i > 0 ? <Separator /> : null}
                      <ListRow
                        title={dueLabel(v)}
                        haptic="selection"
                        selected={chosen}
                        onPress={() => {
                          if (!chosen) update({ dueAlert: v }, v !== null)
                        }}
                        trailing={chosen ? <Icon name="checkmark" md="check" size={16} color={colors.tint} weight="bold" /> : null}
                      />
                    </View>
                  )
                })}
              </View>
            ) : (
              <View style={{ gap: space.m, paddingVertical: space.m, paddingBottom: space.l }}>
                <Text variant="subhead" color="secondaryLabel">{t.noDue}</Text>
                <Button title={t.addDue} variant="secondary" onPress={() => setDatesSheet('due')} />
              </View>
            )}
          </Panel>

          <Panel label={t.cutoffSection(card.cutoffDay)} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: space.l }}>
            <ListRow
              title={t.onCutoff}
              subtitle={t.onCutoffSub}
              subtitleLines={2}
              trailing={<Toggle value={settings.cutoff} onValueChange={(v) => update({ cutoff: v }, v)} accessibilityLabel={t.onCutoff} />}
            />
          </Panel>

          <Panel gap={0} padding={0} style={{ paddingHorizontal: space.xl }}>
            <ListRow
              title={t.time}
              trailing={<Text variant="body" weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>{timeText}</Text>}
              chevron
              onPress={() => {
                setDraftTime(atTime(settings))
                setTimeVisible(true)
              }}
            />
            <Separator />
            <ListRow
              title={t.editDates}
              subtitle={strings.installments.daysLine(card.cutoffDay, card.dueDay)}
              chevron
              onPress={() => setDatesSheet('cutoff')}
            />
          </Panel>

          <View
            accessible
            style={{ gap: 3, padding: space.l, borderRadius: radius.l, borderCurve: 'continuous', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.quaternaryLabel }}
          >
            <Text variant="caption" color="secondaryLabel">{t.next}</Text>
            <Text variant="subhead" weight="semibold">
              {next ? t.nextLine(next.date, atTime(next).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }), next.title) : t.nextNone}
            </Text>
          </View>
        </>
      )}

      <CutoffSheet
        visible={!!datesSheet}
        onClose={() => setDatesSheet(null)}
        cardName={card.name}
        cutoffDay={card.cutoffDay}
        dueDay={card.dueDay}
        initialTab={datesSheet ?? 'cutoff'}
        saveLabel={strings.installments.saveDays}
        onSave={saveDates}
      />

      <Sheet
        visible={timeVisible}
        onClose={() => setTimeVisible(false)}
        title={t.timeSheetTitle}
        footer={
          <Button
            title={t.saveTime}
            onPress={() => {
              setTimeVisible(false)
              update({ hour: draftTime.getHours(), minute: draftTime.getMinutes() })
            }}
          />
        }
      >
        <DateTimePicker
          value={draftTime}
          mode="time"
          display="spinner"
          themeVariant={colors.scheme}
          accentColor={colors.tint}
          locale={locale}
          onValueChange={(_, date) => {
            haptics.selection()
            setDraftTime(date)
          }}
          accessibilityLabel={t.time}
          style={{ alignSelf: 'stretch', height: 216 }}
        />
      </Sheet>
    </Screen>
  )
}
