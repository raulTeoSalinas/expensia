import { use, useEffect, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { router, Stack } from 'expo-router'
import Constants from 'expo-constants'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import Flag from '@components/Flag'
import ModalDelete from '@components/ModalDelete'
import { Button, Card, ColorTile, HapticPressable, Icon, ListRow, Panel, Screen, Separator, Sheet, TextField, Toggle } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useAuth } from '@context/authContext'
import { useColors, useTheme } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { countUnsynced, syncAll } from '../services/syncService'
import haptics from '@utils/haptics'
import { DEFAULT_REMINDER, disableDailyReminder, enableDailyReminder, getReminderTime } from '@utils/reminders'
import { es, en } from '@utils/languages'
import { brandGradient, inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

function Badge({ icon, md, color }) {
  return (
    <ColorTile color={color} size={30}>
      <Icon name={icon} md={md} size={15} color={inkOn(color)} weight="semibold" />
    </ColorTile>
  )
}

const atTime = ({ hour, minute }) => {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d
}

const reminderContent = (language) => {
  const r = (language === 'en' ? en : es).reminderScreen
  return { title: r.notificationTitle, body: r.notificationBody }
}

// A sheet of choices: tapping one applies it right away and closes, with a check on the current one
function ChoiceSheet({ visible, onClose, title, options, value, onSelect }) {
  const colors = useColors()
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scrollable={false}>
      <Card style={{ paddingHorizontal: space.l, paddingVertical: 0 }}>
        {options.map((o, i) => (
          <View key={o.value}>
            {i > 0 ? <Separator inset={44} /> : null}
            <ListRow
              leading={o.leading}
              title={o.label}
              haptic="selection"
              onPress={() => {
                onSelect(o.value)
                onClose()
              }}
              trailing={
                o.value === value ? <Icon name="checkmark" md="check" size={16} color={colors.tint} weight="bold" /> : null
              }
            />
          </View>
        ))}
      </Card>
    </Sheet>
  )
}

function Group({ title, children }) {
  return (
    <Panel label={title} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: title ? space.l : 0 }}>
      {children}
    </Panel>
  )
}

const SettingsScreen = () => {
  const colors = useColors()
  const { preference, setPreference } = useTheme()
  const { user, editUserLanguage, updateUserName, togglePrivacy, clearTransactions, deleteUser } = use(ExpensiaContext)
  const { isLoggedIn, backendUser, logout } = useAuth()
  const needsVerification = isLoggedIn && backendUser?.emailVerified === false
  const strings = useTranslation()
  const t = strings.settingsScreen

  const [nameVisible, setNameVisible] = useState(false)
  const [languageVisible, setLanguageVisible] = useState(false)
  const [appearanceVisible, setAppearanceVisible] = useState(false)
  const [txtName, setTxtName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [deleteTxVisible, setDeleteTxVisible] = useState(false)
  const [deleteAllVisible, setDeleteAllVisible] = useState(false)
  const [logoutVisible, setLogoutVisible] = useState(false)
  const [unsyncedCount, setUnsyncedCount] = useState(0)

  // Daily reminder: null when off
  const [reminderTime, setReminderTime] = useState(null)
  const [reminderVisible, setReminderVisible] = useState(false)
  const [draftTime, setDraftTime] = useState(() => atTime(DEFAULT_REMINDER))
  const [reminderSaving, setReminderSaving] = useState(false)
  const locale = user?.language === 'en' ? 'en-US' : 'es-MX'
  const formatTime = (date) => date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

  useEffect(() => {
    getReminderTime().then(setReminderTime)
  }, [])

  const openReminder = () => {
    setDraftTime(atTime(reminderTime ?? DEFAULT_REMINDER))
    setReminderVisible(true)
  }

  const saveReminder = async () => {
    setReminderSaving(true)
    const next = { hour: draftTime.getHours(), minute: draftTime.getMinutes() }
    try {
      const ok = await enableDailyReminder(next, reminderContent(user?.language))
      if (!ok) {
        haptics.error()
        Alert.alert(t.notificationsOffTitle, t.notificationsOffDesc, [
          { text: t.cancelBtn, style: 'cancel' },
          { text: t.openSettings, onPress: () => Linking.openSettings() },
        ])
        return
      }
      setReminderTime(next)
      haptics.success()
      setReminderVisible(false)
    } catch (e) {
      haptics.error()
      console.log('Error scheduling reminder:', e)
    } finally {
      setReminderSaving(false)
    }
  }

  const turnOffReminder = async () => {
    await disableDailyReminder()
    setReminderTime(null)
    setReminderVisible(false)
  }

  const setLanguage = (language) => {
    editUserLanguage(language)
    // The scheduled notification keeps its text, so re-schedule it in the new language.
    if (reminderTime) enableDailyReminder(reminderTime, reminderContent(language)).catch(() => {})
  }

  const appearanceLabel = { system: t.appearanceSystem, light: t.appearanceLight, dark: t.appearanceDark }
  const appearanceOptions = [
    { value: 'system', label: t.appearanceSystem, leading: <Badge icon="circle.lefthalf.filled" md="contrast" color={colors.highlight} /> },
    { value: 'light', label: t.appearanceLight, leading: <Badge icon="sun.max.fill" md="light_mode" color={colors.warning} /> },
    { value: 'dark', label: t.appearanceDark, leading: <Badge icon="moon.fill" md="dark_mode" color={colors.accent} /> },
  ]
  const languageOptions = [
    { value: 'es', label: 'Español', leading: <Flag code="mx" /> },
    { value: 'en', label: 'English', leading: <Flag code="us" /> },
  ]

  const saveName = () => {
    if (!txtName.trim()) {
      setNameError(true)
      haptics.error()
      return
    }
    updateUserName(txtName.trim())
    haptics.success()
    setNameVisible(false)
  }

  // Logging out removes the account's data from the device, so first try to upload
  // what is still waiting and warn about whatever could not go up.
  const openLogout = () => {
    setUnsyncedCount(0)
    setLogoutVisible(true)
    countUnsynced()
      .then(setUnsyncedCount)
      .then(() => syncAll())
      .then(() => countUnsynced())
      .then(setUnsyncedCount)
      .catch(() => {})
  }

  // Signed out: the profile card opens sign-in. Signed in but unverified: the code step.
  const openAuth = () => router.push(needsVerification ? '/auth/verify' : '/auth')

  const initial = (user?.name ?? '?').trim().charAt(0).toUpperCase()

  // Who is using the app and where their data lives (this phone, or the account's email)
  const profileCard = (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', experimental_backgroundImage: brandGradient }}>
        <Text variant="title2" color="onTint">
          {initial}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="title3" numberOfLines={1}>
          {user?.name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon
            name={needsVerification ? 'exclamationmark.icloud.fill' : isLoggedIn ? 'checkmark.icloud.fill' : 'iphone'}
            md={needsVerification ? 'sync_problem' : isLoggedIn ? 'cloud_done' : 'smartphone'}
            size={13}
            color={needsVerification ? colors.warning : isLoggedIn ? colors.positive : colors.secondaryLabel}
          />
          <Text variant="footnote" color="secondaryLabel" numberOfLines={1} style={{ flex: 1 }}>
            {isLoggedIn ? backendUser?.email : t.localOnly}
          </Text>
        </View>
      </View>
    </Card>
  )

  return (
    <Screen>
      <Stack.Screen.Title large>{t.title}</Stack.Screen.Title>
      {/* Settings is a sheet over the tabs (opened from the gear at the top left) */}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel={t.cancelBtn} onPress={() => router.back()} />
      </Stack.Toolbar>

      {/* Signed in and verified there is nothing to open, so it is a plain card: a disabled
          pressable would dim it as if the account were blocked. */}
      {isLoggedIn && !needsVerification ? (
        profileCard
      ) : (
        <HapticPressable haptic="light" pressScale={0.98} onPress={openAuth}>
          {profileCard}
        </HapticPressable>
      )}

      <Group title={t.sectionGeneral}>
        <ListRow
          leading={<Badge icon="globe" md="language" color={colors.highlight} />}
          title={t.language}
          trailing={
            <Text variant="body" color="secondaryLabel">
              {user?.language === 'en' ? 'English' : 'Español'}
            </Text>
          }
          chevron
          onPress={() => setLanguageVisible(true)}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="circle.lefthalf.filled" md="contrast" color={colors.label} />}
          title={t.appearance}
          trailing={
            <Text variant="body" color="secondaryLabel">
              {appearanceLabel[preference]}
            </Text>
          }
          chevron
          onPress={() => setAppearanceVisible(true)}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="person.fill" md="person" color={colors.incomeFill} />}
          title={t.name}
          trailing={
            <Text variant="body" color="secondaryLabel" numberOfLines={1} style={{ maxWidth: 140 }}>
              {user?.name}
            </Text>
          }
          chevron
          onPress={() => {
            setTxtName(user?.name ?? '')
            setNameError(false)
            setNameVisible(true)
          }}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="bell.fill" md="notifications" color={colors.tintFill} />}
          title={t.reminder}
          trailing={
            <Text variant="body" color="secondaryLabel">
              {reminderTime ? formatTime(atTime(reminderTime)) : t.reminderOff}
            </Text>
          }
          chevron
          onPress={openReminder}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="eye.slash.fill" md="visibility_off" color={colors.warning} />}
          title={t.privacy}
          trailing={
            <Toggle value={!!user?.isPrivacyEnabled} onValueChange={() => togglePrivacy()} accessibilityLabel={t.privacy} />
          }
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="square.grid.2x2.fill" md="category" color={colors.expenseFill} />}
          title={t.customCategories}
          chevron
          onPress={() => router.push('/settings/custom-categories')}
        />
      </Group>

      <Group title={t.sectionData}>
        <ListRow
          leading={<Badge icon="trash.fill" md="delete" color={colors.danger} />}
          title={t.deleteTransactions}
          subtitle={t.descriptionTransactions}
          haptic="none"
          onPress={() => setDeleteTxVisible(true)}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="arrow.counterclockwise" md="restart_alt" color={colors.danger} />}
          title={t.deleteAll}
          subtitle={t.descriptionAll}
          haptic="none"
          onPress={() => setDeleteAllVisible(true)}
        />
      </Group>

      <Group title={t.sectionAccount}>
        {!isLoggedIn ? (
          <ListRow
            leading={<Badge icon="person.crop.circle.badge.plus" md="person_add" color={colors.tintFill} />}
            title={strings.authScreen.signInRowTitle}
            subtitle={strings.authScreen.signInRowSub}
            chevron
            onPress={openAuth}
          />
        ) : null}
        {needsVerification ? (
          <>
            <ListRow
              leading={<Badge icon="envelope.badge.fill" md="mark_email_unread" color={colors.warning} />}
              title={strings.authScreen.verifyRowTitle}
              subtitle={backendUser?.email}
              chevron
              onPress={openAuth}
            />
            <Separator inset={44} />
          </>
        ) : null}
        {isLoggedIn ? (
          <ListRow
            leading={<Badge icon="rectangle.portrait.and.arrow.right" md="logout" color={colors.danger} />}
            title={t.logout}
            subtitle={needsVerification ? undefined : backendUser?.email}
            haptic="none"
            onPress={openLogout}
          />
        ) : null}
      </Group>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 }}>
        <Wordmark size={15} color={colors.tertiaryLabel} role="text" />
        <Text variant="footnote" color="tertiaryLabel" style={{ marginBottom: 2 }}>
          · {t.version} {Constants.expoConfig?.version ?? ''}
        </Text>
      </View>

      <ChoiceSheet
        visible={languageVisible}
        onClose={() => setLanguageVisible(false)}
        title={t.changeLanguage}
        options={languageOptions}
        value={user?.language === 'en' ? 'en' : 'es'}
        onSelect={(language) => {
          if (language !== user?.language) setLanguage(language)
        }}
      />

      <ChoiceSheet
        visible={appearanceVisible}
        onClose={() => setAppearanceVisible(false)}
        title={t.appearance}
        options={appearanceOptions}
        value={preference}
        onSelect={setPreference}
      />

      <Sheet visible={nameVisible} onClose={() => setNameVisible(false)} title={t.editName} footer={<Button title={t.acceptBtn} onPress={saveName} />}>
        <TextField
          inSheet
          value={txtName}
          onChangeText={(v) => {
            setTxtName(v)
            setNameError(false)
          }}
          placeholder={t.enterFName}
          error={nameError}
          maxLength={18}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={saveName}
        />
      </Sheet>

      <Sheet
        visible={reminderVisible}
        onClose={() => setReminderVisible(false)}
        title={t.reminder}
        scrollable={false}
        footer={
          <Button
            title={reminderTime ? t.saveBtn : strings.reminderScreen.enableBtn}
            icon={reminderTime ? undefined : 'bell'}
            iconMd={reminderTime ? undefined : 'notifications'}
            loading={reminderSaving}
            disabled={reminderSaving}
            onPress={saveReminder}
          />
        }
      >
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>
          {t.reminderHint}
        </Text>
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
          accessibilityLabel={t.reminder}
          style={{ alignSelf: 'stretch', height: 216 }}
        />
        {reminderTime ? (
          <HapticPressable
            haptic="medium"
            pressScale={0.97}
            onPress={turnOffReminder}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.m }}
          >
            <Icon name="bell.slash" md="notifications_off" size={16} color={colors.danger} />
            <Text variant="body" weight="medium" color="danger">
              {t.reminderTurnOff}
            </Text>
          </HapticPressable>
        ) : null}
      </Sheet>


      <ModalDelete
        modalVisible={deleteTxVisible}
        setModalVisible={setDeleteTxVisible}
        title={t.deleteTransactions}
        description={t.deleteTransactionsModal}
        onPressDelete={() => clearTransactions()}
      />
      <ModalDelete
        modalVisible={deleteAllVisible}
        setModalVisible={setDeleteAllVisible}
        title={t.deleteAll}
        description={t.deleteAllModal}
        onPressDelete={async () => {
          try {
            await disableDailyReminder()
            await deleteUser()
          } catch (error) {
            console.log('Error deleting user:', error)
          }
        }}
      />
      <ModalDelete
        modalVisible={logoutVisible}
        setModalVisible={setLogoutVisible}
        title={t.logoutModalTitle}
        description={unsyncedCount > 0 ? `${t.logoutModalUnsynced(unsyncedCount)} ${t.logoutModalDesc}` : t.logoutModalDesc}
        confirmButtonLabel={t.logout}
        onPressDelete={async () => {
          // Logging out leaves nothing behind, the profile included, so the app goes back to
          // the welcome screen (the root layout's guard) instead of an empty app with a name.
          await logout()
          try {
            await disableDailyReminder()
            await deleteUser()
          } catch (error) {
            console.log('Error clearing the profile on logout:', error)
          }
        }}
      />
    </Screen>
  )
}

export default SettingsScreen
