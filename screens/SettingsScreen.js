import { use, useEffect, useRef, useState } from 'react'
import { Alert, Linking, Switch, View } from 'react-native'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { router, Stack } from 'expo-router'
import Constants from 'expo-constants'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import ModalDelete from '@components/ModalDelete'
import { Button, Card, FieldLabel, HapticPressable, Icon, IconBadge, ListRow, Screen, Separator, Sheet, TextField } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useAuth } from '@context/authContext'
import { useTranslation } from '@hooks/useTranslation'
import { loginErrorMessage } from '../services/apiService'
import haptics from '@utils/haptics'
import { DEFAULT_REMINDER, disableDailyReminder, enableDailyReminder, getReminderTime } from '@utils/reminders'
import { es, en } from '@utils/languages'
import { brandGradient, colors } from '@theme/colors'
import { space } from '@theme/tokens'

const TAPS_REQUIRED = 20
const TAP_RESET_MS = 3000

function Badge({ icon, md, color }) {
  return (
    <IconBadge color={color} size={32}>
      <Icon name={icon} md={md} size={16} color={color} weight="semibold" />
    </IconBadge>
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

function Group({ title, children }) {
  return (
    <View style={{ gap: space.s }}>
      {title ? <FieldLabel>{title}</FieldLabel> : null}
      <Card padding={0} style={{ paddingHorizontal: space.l }}>
        {children}
      </Card>
    </View>
  )
}

const SettingsScreen = () => {
  const { user, editUserLanguage, updateUserName, togglePrivacy, clearTransactions, deleteUser } = use(ExpensiaContext)
  const { isLoggedIn, backendUser, login, logout } = useAuth()
  const strings = useTranslation()
  const t = strings.settingsScreen

  const [nameVisible, setNameVisible] = useState(false)
  const [txtName, setTxtName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [deleteTxVisible, setDeleteTxVisible] = useState(false)
  const [deleteAllVisible, setDeleteAllVisible] = useState(false)
  const [logoutVisible, setLogoutVisible] = useState(false)

  const [loginVisible, setLoginVisible] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState(null)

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

  const tapCount = useRef(0)
  const tapTimer = useRef(null)

  // Hidden login: tap the profile card 20 times (3s max between taps)
  const handleProfileTap = () => {
    clearTimeout(tapTimer.current)
    tapCount.current += 1
    if (tapCount.current >= TAPS_REQUIRED) {
      tapCount.current = 0
      haptics.success()
      setLoginVisible(true)
      return
    }
    tapTimer.current = setTimeout(() => {
      tapCount.current = 0
    }, TAP_RESET_MS)
  }

  const chooseLanguage = () => {
    haptics.light()
    Alert.alert(t.changeLanguage, undefined, [
      { text: 'Español', onPress: () => setLanguage('es') },
      { text: 'English', onPress: () => setLanguage('en') },
      { text: t.cancelBtn, style: 'cancel' },
    ])
  }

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

  const handleLogin = async () => {
    if (!email || !password) return
    setLoginLoading(true)
    setLoginError(null)
    try {
      await login(email, password)
      setLoginVisible(false)
      setEmail('')
      setPassword('')
    } catch (e) {
      haptics.error()
      setLoginError(loginErrorMessage(e))
    } finally {
      setLoginLoading(false)
    }
  }

  const initial = (user?.name ?? '?').trim().charAt(0).toUpperCase()

  return (
    <Screen>
      <Stack.Screen.Title large>{t.title}</Stack.Screen.Title>

      <HapticPressable haptic="none" pressScale={0.98} onPress={handleProfileTap}>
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
                name={isLoggedIn ? 'checkmark.icloud.fill' : 'iphone'}
                md={isLoggedIn ? 'cloud_done' : 'smartphone'}
                size={13}
                color={isLoggedIn ? colors.positive : colors.secondaryLabel}
              />
              <Text variant="footnote" color="secondaryLabel" numberOfLines={1} style={{ flex: 1 }}>
                {isLoggedIn ? backendUser?.email : t.localOnly}
              </Text>
            </View>
          </View>
        </Card>
      </HapticPressable>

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
          onPress={chooseLanguage}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="person.fill" md="person" color={colors.income} />}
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
          leading={<Badge icon="bell.fill" md="notifications" color={colors.tint} />}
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
            <Switch
              value={!!user?.isPrivacyEnabled}
              onValueChange={() => {
                haptics.selection()
                togglePrivacy()
              }}
              trackColor={{ true: colors.tint }}
            />
          }
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="square.grid.2x2.fill" md="category" color={colors.expense} />}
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

      {isLoggedIn ? (
        <Group title={t.sectionAccount}>
          <ListRow
            leading={<Badge icon="rectangle.portrait.and.arrow.right" md="logout" color={colors.danger} />}
            title={t.logout}
            subtitle={backendUser?.email}
            haptic="none"
            onPress={() => setLogoutVisible(true)}
          />
        </Group>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 }}>
        <Wordmark size={15} color={colors.tertiaryLabel} role="text" />
        <Text variant="footnote" color="tertiaryLabel" style={{ marginBottom: 2 }}>
          · {t.version} {Constants.expoConfig?.version ?? ''}
        </Text>
      </View>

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
          themeVariant="dark"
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

      <Sheet
        visible={loginVisible}
        onClose={() => {
          setLoginVisible(false)
          setLoginError(null)
        }}
        title={t.loginTitle}
        footer={<Button title={t.loginBtn} loading={loginLoading} disabled={!email || !password} onPress={handleLogin} />}
      >
        <TextField
          inSheet
          value={email}
          onChangeText={setEmail}
          placeholder={t.email}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          leading={<Icon name="envelope" md="mail" size={16} color={colors.tertiaryLabel} />}
        />
        <TextField
          inSheet
          value={password}
          onChangeText={setPassword}
          placeholder={t.password}
          secureTextEntry
          textContentType="password"
          autoComplete="password"
          onSubmitEditing={handleLogin}
          leading={<Icon name="lock" md="lock" size={16} color={colors.tertiaryLabel} />}
        />
        {loginError ? (
          <Text variant="footnote" color="danger">
            {loginError}
          </Text>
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
        description={t.logoutModalDesc}
        confirmButtonLabel={t.logout}
        onPressDelete={() => logout()}
      />
    </Screen>
  )
}

export default SettingsScreen
