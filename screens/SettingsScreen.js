import { use, useEffect, useState } from 'react'
import { ActivityIndicator, Linking, View } from 'react-native'
import TimeWheel from '@components/ui/TimeWheel'
import { router, Stack } from 'expo-router'
import BarTitle from '@components/BarTitle'
import Constants from 'expo-constants'
import Text from '@components/Text'
import Wordmark, { baselineWithWordmark } from '@components/Wordmark'
import Flag from '@components/Flag'
import { APPEARANCES, AppearanceBadge } from '@components/Appearance'
import ChoiceSheet from '@components/ChoiceSheet'
import ModalDelete from '@components/ModalDelete'
import { Button, Card, Chip, ChipGroup, ColorTile, HapticPressable, Icon, ListRow, Panel, Screen, Separator, Sheet, TextField, Toggle } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useColors, useTheme } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import useSyncing from '@hooks/useSyncing'
import { countUnsynced, syncAll } from '../services/syncService'
import { deleteAccount, ErrorType } from '../services/apiService'
import haptics from '@utils/haptics'
import { DEFAULT_REMINDER, disableDailyReminder, enableDailyReminder, getReminderTime } from '@utils/reminders'
import { clearCardReminders } from '@utils/cardReminders'
import { isPrivateRelay, primarySignIn, providerEmail, signInMethodsOf } from '@utils/signInMethods'
import { PROVIDER_NAMES } from '../services/apiService'
import { GoogleG } from './auth/flow'
import { brandGradient, inkOn } from '@theme/colors'
import { space } from '@theme/tokens'
import { showAlert } from '@utils/keyboard'
import { captureSupported } from '../services/applePayCapture'
import { hasPro, planState, showCredits } from '../services/subscriptionService'
import { managesSource } from '../services/store'
import { openProSheet, planLabel, showStoreOutcome } from '@utils/plan'
import { LOCK_DELAYS, lockMethod, methodName, setLockDelay, setLockEnabled, useAppLock } from '../services/appLock'
import { MCP_ENABLED } from '../constants/features'
import { useOpenConnections } from '@hooks/useMcp'
import { useToolbarIcon } from '@utils/toolbarIcon'

function Badge({ icon, md, color }) {
  return (
    <ColorTile color={color} size={30}>
      <Icon name={icon} md={md} size={15} color={inkOn(color)} weight="semibold" />
    </ColorTile>
  )
}

// How long to try uploading before logging out or deleting all data asks for confirmation
const SYNC_BEFORE_WIPE_MS = 10000

const atTime = ({ hour, minute }) => {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d
}

function Group({ title, children }) {
  return (
    <Panel label={title} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: title ? space.l : 0 }}>
      {children}
    </Panel>
  )
}

const SettingsScreen = () => {
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const { preference, setPreference } = useTheme()
  const { user, editUserLanguage, updateUserName, togglePrivacy, deleteUser } = use(ExpensiaContext)
  const { isLoggedIn, backendUser, logout, guest, endGuestSession } = useAuth()
  const syncing = useSyncing() && isLoggedIn
  const needsVerification = isLoggedIn && backendUser?.emailVerified === false
  const strings = useTranslation()
  const t = strings.settingsScreen
  // Ajustes > Conexiones (the MCP): Pro and a saved account first
  const openConnections = useOpenConnections({ fromSettings: true })
  const tPro = strings.subscription
  const lang = user?.language === 'en' ? 'en' : 'es'
  const { subscription, loading: planLoading, canBuy, canManage, phase, restore, manage, syncPaused: syncPausedNow, hasCloudData, endsAt, isGuest } = useSubscription()
  const tGuest = strings.guest
  const verified = isLoggedIn && !needsVerification
  // Pay first, account later: Pro on an invisible account shows like an account's, "Sin cuenta"
  const owns = verified || isGuest
  const syncPaused = verified && syncPausedNow && !syncing
  const plan = planState(owns ? subscription : null)
  // No backup for now: the plan (/me) has no sync. Logging out then can't count on the cloud to
  // bring anything back. Once /me has answered it decides (a purchase just now ends the pause
  // before any sync does); until then, what the last request said.
  const backupPaused = verified && (subscription ? !!subscription.enforced && !hasPro(subscription) : syncPausedNow)
  const [logoutPaused, setLogoutPaused] = useState(false)

  // How the account signs in. An Apple "Hide My Email" address means nothing to its owner, so
  // it is never shown: the card says it is Apple's private email, which Apple forwards.
  const signIn = isLoggedIn ? primarySignIn(backendUser) : null
  const methods = isLoggedIn ? signInMethodsOf(backendUser) : []
  const shownEmail = (email) => (isPrivateRelay(email) ? t.applePrivateEmail : email)
  const viaProvider = signIn === 'apple' || signIn === 'google'
  const cardEmail = viaProvider ? providerEmail(backendUser, signIn) : backendUser?.email
  const relayEmail = isPrivateRelay(cardEmail)
  const methodNames = methods.map((m) => (m === 'password' ? t.methodPassword : PROVIDER_NAMES[m]))

  const [nameVisible, setNameVisible] = useState(false)
  const [languageVisible, setLanguageVisible] = useState(false)
  const [appearanceVisible, setAppearanceVisible] = useState(false)
  const [txtName, setTxtName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [startOverVisible, setStartOverVisible] = useState(false)
  const [logoutVisible, setLogoutVisible] = useState(false)
  const [unsyncedCount, setUnsyncedCount] = useState(0)
  const [checkingLogout, setCheckingLogout] = useState(false) // while counting what didn't upload
  const [deleteAccountVisible, setDeleteAccountVisible] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)

  // Face ID / Touch ID lock: named after what this phone has
  const tLock = strings.appLock
  const appLock = useAppLock()
  const [lockWith, setLockWith] = useState('face')
  const [lockBusy, setLockBusy] = useState(false)
  useEffect(() => {
    lockMethod().then(setLockWith)
  }, [])
  const toggleLock = async (next) => {
    if (lockBusy) return
    if (next && (await lockMethod()) === 'none') {
      haptics.warning()
      showAlert(tLock.unavailableTitle, tLock.unavailableBody)
      return
    }
    setLockBusy(true)
    const r = await setLockEnabled(next, tLock)
    setLockBusy(false)
    if (r.ok) haptics.success()
    else if (!r.cancelled) haptics.error()
  }
  const lockIcon = lockWith === 'fingerprint' ? ['touchid', 'fingerprint'] : lockWith === 'face' ? ['faceid', 'face'] : ['lock.fill', 'lock']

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
      const ok = await enableDailyReminder(next, user?.language)
      if (!ok) {
        haptics.error()
        showAlert(t.notificationsOffTitle, t.notificationsOffDesc, [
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
    if (reminderTime) enableDailyReminder(reminderTime, language).catch(() => {})
  }

  const appearanceLabel = { system: t.appearanceSystem, light: t.appearanceLight, dark: t.appearanceDark }
  const appearanceOptions = APPEARANCES.map((a) => ({ value: a.value, label: t[a.label], leading: <AppearanceBadge preference={a.value} /> }))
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

  // Logging out removes the account's data from the device. So before asking, try to upload
  // what is still waiting and count what could not go up: the confirmation is a native alert,
  // and its text can't change once it shows. Without a verified email nothing was ever
  // uploaded, so there is nothing to try.
  const confirmLogout = async () => {
    if (checkingLogout) return
    setCheckingLogout(true)
    let pending = 0
    const paused = backupPaused
    if (paused) {
      // The server would refuse the upload: count what only this iPhone has
      pending = await countUnsynced().catch(() => 0)
    } else if (!needsVerification) {
      // A stalled network must not keep the alert from showing: count what is left after a while
      await Promise.race([syncAll().catch(() => false), new Promise((r) => setTimeout(r, SYNC_BEFORE_WIPE_MS))])
      pending = await countUnsynced().catch(() => 0)
    }
    setUnsyncedCount(pending)
    setLogoutPaused(paused)
    setCheckingLogout(false)
    setLogoutVisible(true)
  }

  // What the alert says will happen to the data: kept in the cloud only when it all got there
  const logoutDescription = () => {
    const lead = t.logoutModalDesc
    if (needsVerification) return `${lead} ${t.wipeUnverified}`
    // Backup paused: what is in the cloud stays there but only Pro brings it back, and what was
    // saved here meanwhile goes with the device's copy
    // ("what's in the cloud stays there" only when there is something there)
    if (logoutPaused) return [lead, hasCloudData ? t.wipePaused : t.wipePausedLocal, unsyncedCount > 0 ? t.wipePausedUnsynced(unsyncedCount) : null].filter(Boolean).join(' ')
    if (unsyncedCount > 0) return `${lead} ${t.wipeUnsynced(unsyncedCount)}`
    return `${lead} ${t.logoutModalCloudKept}`
  }
  const checkingSpinner = <ActivityIndicator color={colors.secondaryLabel} />

  // Signed out: the profile card opens sign-in. Signed in but unverified: the code step.
  const openAuth = () =>
    router.push(needsVerification ? '/auth/verify' : isGuest ? { pathname: '/auth/save', params: { from: 'settings' } } : '/auth')

  const initial = (user?.name ?? '?').trim().charAt(0).toUpperCase()

  // Logging out, starting over (only without a session) and deleting the account end the same
  // way: nothing left on the device, the profile included, so the app goes back to the welcome
  // screen (the root layout's guard). With a session it is closed first.
  // Each step on its own, so one that fails (a keychain error, notifications) doesn't leave
  // the profile behind and the app stuck on an empty screen instead of the welcome.
  const resetDevice = async () => {
    const steps = [isLoggedIn ? logout : null, disableDailyReminder, clearCardReminders, deleteUser].filter(Boolean)
    for (const step of steps) {
      try {
        await step()
      } catch (error) {
        console.log('Error resetting the device:', error)
      }
    }
  }

  // Deleting the account (App Store rule 5.1.1(v)): the server first. Only once it is gone does
  // the device forget everything, as on logout; if the call fails nothing is touched.
  const deleteAccountNow = async () => {
    if (deletingAccount || !backendUser?.id) return
    setDeletingAccount(true)
    const { errorType } = await deleteAccount(backendUser.id)
    if (errorType) {
      setDeletingAccount(false)
      haptics.error()
      const reason =
        errorType === ErrorType.NETWORK || errorType === ErrorType.SERVER
          ? t.deleteAccountFailedNetwork
          : errorType === ErrorType.SESSION_EXPIRED
            ? t.deleteAccountFailedSession
            : t.deleteAccountFailed
      showAlert(t.deleteAccountFailedTitle, reason)
      return
    }
    haptics.success()
    await resetDevice()
  }

  // Deleting the invisible account (pay first, account later; App Store rule 5.1.1(v)). Apple keeps
  // charging the subscription, so the confirmation says so and offers to manage it. Once the server
  // has deleted it the session and the purchase token go; the data on this iPhone stays.
  const deleteGuestNow = async () => {
    if (deletingAccount || !guest?.id) return
    setDeletingAccount(true)
    const { errorType } = await deleteAccount(guest.id)
    if (errorType) {
      setDeletingAccount(false)
      haptics.error()
      const reason = errorType === ErrorType.NETWORK || errorType === ErrorType.SERVER ? t.deleteAccountFailedNetwork : t.deleteAccountFailed
      showAlert(t.deleteAccountFailedTitle, reason)
      return
    }
    await endGuestSession()
    setDeletingAccount(false)
    haptics.success()
  }
  const confirmGuestDelete = () => {
    if (deletingAccount) return
    haptics.warning()
    showAlert(t.deleteAccountModalTitle, tGuest.deleteBody, [
      { text: strings.modalDelete.cancelBtn, style: 'cancel' },
      { text: tPro.manage, onPress: () => manage().catch(() => {}) },
      { text: t.deleteAccount, style: 'destructive', onPress: () => void deleteGuestNow() },
    ])
  }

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
          {syncing ? (
            <ActivityIndicator size="small" color={colors.secondaryLabel} style={{ transform: [{ scale: 0.7 }] }} />
          ) : syncPaused ? (
            <Icon name="pause.circle.fill" md="pause_circle" size={13} color={colors.warning} />
          ) : viaProvider && !needsVerification ? (
            signIn === 'google' ? <GoogleG size={13} /> : <Icon name="apple.logo" md="account_circle" size={13} color={colors.label} />
          ) : (
            <Icon
              name={needsVerification ? 'exclamationmark.icloud.fill' : isLoggedIn ? 'checkmark.icloud.fill' : 'iphone'}
              md={needsVerification ? 'sync_problem' : isLoggedIn ? 'cloud_done' : 'smartphone'}
              size={13}
              color={needsVerification ? colors.warning : isLoggedIn ? colors.positive : colors.secondaryLabel}
            />
          )}
          <Text variant="footnote" color="secondaryLabel" numberOfLines={1} style={{ flex: 1 }}>
            {!isLoggedIn ? t.localOnly : syncing ? t.syncing : syncPaused ? tPro.syncPaused : viaProvider ? t.connectedWith(PROVIDER_NAMES[signIn]) : shownEmail(backendUser?.email)}
          </Text>
        </View>
        {/* Signed in with Apple or Google: the email under it, unless it is Apple's relay */}
        {isLoggedIn && viaProvider && cardEmail ? (
          <Text variant="footnote" color="tertiaryLabel" numberOfLines={1}>
            {shownEmail(cardEmail)}
          </Text>
        ) : null}
        {isLoggedIn && relayEmail ? (
          <Text variant="caption" color="tertiaryLabel">
            {t.applePrivateEmailHint}
          </Text>
        ) : null}
      </View>
    </Card>
  )

  return (
    <Screen>
      <BarTitle large>{t.title}</BarTitle>
      {/* Settings is a sheet over the tabs (opened from the gear at the top left) */}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel={t.cancelBtn} onPress={() => router.back()} />
      </Stack.Toolbar>

      {/* Signed in and verified there is nothing to open, so it is a plain card: a disabled
          pressable would dim it as if the account were blocked. */}
      {isLoggedIn && !needsVerification ? (
        syncPaused ? (
          // Sync paused for the plan: the card opens what Pro's backup does, on to the plans
          <HapticPressable haptic="light" pressScale={0.98} onPress={() => openProSheet('sync')}>
            {profileCard}
          </HapticPressable>
        ) : (
          profileCard
        )
      ) : (
        <HapticPressable haptic="light" pressScale={0.98} onPress={openAuth}>
          {profileCard}
        </HapticPressable>
      )}

      {/* Expensia Pro: the plan as the server has it, and the App Store's own controls. Buying
          (and restoring) needs an account: the paywall asks for one first. */}
      {/* Shown when this server sells Pro (it answered /config and enforces plans), or the account
          has a plan to show and manage; never an offer an old or failing server can't honor */}
      {canBuy || (owns && plan.kind !== 'free') ? (
        <Group title={tPro.section}>
          <ListRow
            leading={<Badge icon="sparkles" md="auto_awesome" color={plan.kind === 'problem' ? colors.warning : colors.tintFill} />}
            title={tPro.planRow}
            subtitle={
              owns && planLoading
                ? '…'
                : [
                    planLabel(owns ? subscription : null, lang, endsAt),
                    owns && showCredits(subscription) ? tPro.credits(subscription.credits.remaining) : null,
                    isGuest ? tGuest.noAccount : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
            }
            subtitleLines={2}
            chevron
            onPress={() => router.push({ pathname: '/paywall', params: { source: 'settings' } })}
          />
          {owns && canManage && plan.kind !== 'free' && managesSource(subscription?.source) ? (
            <>
              <Separator inset={44} />
              <ListRow
                leading={<Badge icon="creditcard.fill" md="credit_card" color={colors.highlight} />}
                title={tPro.manage}
                subtitle={plan.kind === 'problem' ? tPro.problemHint : endsAt ? tPro.endsHint : undefined}
                subtitleLines={2}
                chevron
                onPress={() => manage().catch(() => {})}
              />
            </>
          ) : null}
          {/* Without an account too: the purchase brings back its invisible account (claim) */}
          {(verified || !isLoggedIn) && canBuy ? (
            <>
              <Separator inset={44} />
              <ListRow
                leading={<Badge icon="arrow.clockwise" md="restore" color={colors.label} />}
                title={tPro.restore}
                trailing={phase === 'restoring' ? checkingSpinner : null}
                onPress={async () => {
                  if (phase) return
                  showStoreOutcome(await restore(), lang)
                }}
              />
            </>
          ) : null}
        </Group>
      ) : null}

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
        {/* Off by default; turning it on or off asks once (services/appLock) */}
        <ListRow
          leading={<Badge icon={lockIcon[0]} md={lockIcon[1]} color={colors.highlight} />}
          title={tLock.row(methodName(lockWith, tLock))}
          trailing={
            lockBusy ? (
              <ActivityIndicator color={colors.secondaryLabel} />
            ) : (
              <Toggle value={appLock.enabled} onValueChange={toggleLock} accessibilityLabel={tLock.row(methodName(lockWith, tLock))} />
            )
          }
        />
        {appLock.enabled ? (
          // Part of the row above, with no divider: when it asks
          <View style={{ paddingLeft: 44, paddingBottom: space.m, gap: space.s }}>
            <Text variant="footnote" color="secondaryLabel">
              {tLock.when}
            </Text>
            {/* One line, the three the same width */}
            <ChipGroup style={{ flexWrap: 'nowrap' }}>
              {LOCK_DELAYS.map((d) => (
                <Chip
                  key={d}
                  label={tLock.delays[d]}
                  selected={appLock.delay === d}
                  onPress={() => setLockDelay(d)}
                  style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, justifyContent: 'center', paddingHorizontal: space.s }}
                />
              ))}
            </ChipGroup>
          </View>
        ) : null}
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="square.grid.2x2.fill" md="category" color={colors.expenseFill} />}
          title={t.customCategories}
          chevron
          onPress={() => router.push('/settings/custom-categories')}
        />
        <Separator inset={44} />
        <ListRow
          leading={<Badge icon="square.and.arrow.up.fill" md="ios_share" color={colors.highlight} />}
          title={t.exportData}
          subtitle={t.exportDataSub}
          chevron
          onPress={() => router.push('/settings/export')}
        />
        {/* The Shortcuts action exists only in iOS builds that include it */}
        {captureSupported() ? (
          <>
            <Separator inset={44} />
            <ListRow
              leading={<Badge icon="creditcard.fill" md="credit_card" color={colors.incomeFill} />}
              title={strings.applePay.settingsRow}
              subtitle={strings.applePay.settingsRowSub}
              chevron
              onPress={() => router.push('/settings/apple-pay')}
            />
          </>
        ) : null}
        {/* Expensia in Claude and ChatGPT, behind its switch (constants/features) */}
        {MCP_ENABLED ? (
          <>
            <Separator inset={44} />
            <ListRow
              leading={<Badge icon="bubble.left.and.text.bubble.right.fill" md="forum" color={colors.tintFill} />}
              title={strings.connections.settingsRow}
              subtitle={strings.connections.settingsRowSub}
              chevron
              onPress={openConnections}
            />
          </>
        ) : null}
      </Group>

      {/* With a session there is nothing here: logging out already clears the phone */}
      {!isLoggedIn ? (
        <Group title={t.sectionData}>
          <ListRow
            leading={<Badge icon="arrow.counterclockwise" md="restart_alt" color={colors.danger} />}
            title={t.startOver}
            subtitle={t.startOverSub}
            subtitleLines={2}
            haptic="none"
            onPress={() => setStartOverVisible(true)}
          />
        </Group>
      ) : null}

      <Group title={t.sectionAccount}>
        {!isLoggedIn ? (
          <ListRow
            leading={<Badge icon="person.crop.circle.badge.plus" md="person_add" color={colors.tintFill} />}
            title={isGuest ? tGuest.createRow : strings.authScreen.signInRowTitle}
            subtitle={isGuest ? tGuest.createHint : strings.authScreen.signInRowSub}
            chevron
            onPress={openAuth}
          />
        ) : null}
        {needsVerification ? (
          <>
            <ListRow
              leading={<Badge icon="envelope.badge.fill" md="mark_email_unread" color={colors.warning} />}
              title={strings.authScreen.verifyRowTitle}
              subtitle={shownEmail(backendUser?.email)}
              chevron
              onPress={openAuth}
            />
            <Separator inset={44} />
          </>
        ) : null}
        {/* Every way in, so a linked Apple or Google account shows next to the password */}
        {isLoggedIn && !needsVerification && methodNames.length ? (
          <>
            <ListRow
              leading={<Badge icon="key.fill" md="key" color={colors.highlight} />}
              title={t.signInMethods}
              subtitle={methodNames.join(' · ')}
              trailing={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  {methods.includes('apple') ? <Icon name="apple.logo" md="account_circle" size={17} color={colors.label} /> : null}
                  {methods.includes('google') ? <GoogleG size={16} /> : null}
                </View>
              }
            />
            <Separator inset={44} />
          </>
        ) : null}
        {isLoggedIn ? (
          <ListRow
            leading={<Badge icon="rectangle.portrait.and.arrow.right" md="logout" color={colors.danger} />}
            title={t.logout}
            subtitle={needsVerification ? undefined : shownEmail(backendUser?.email)}
            trailing={checkingLogout ? checkingSpinner : null}
            haptic="none"
            onPress={confirmLogout}
          />
        ) : null}
      </Group>

      {isGuest ? (
        <Group>
          <ListRow
            leading={<Badge icon="person.crop.circle.badge.xmark" md="person_remove" color={colors.danger} />}
            title={t.deleteAccount}
            subtitle={tGuest.deleteSub}
            destructive
            trailing={deletingAccount ? checkingSpinner : null}
            haptic="none"
            onPress={confirmGuestDelete}
          />
        </Group>
      ) : null}

      {isLoggedIn ? (
        <Group>
          <ListRow
            leading={<Badge icon="person.crop.circle.badge.xmark" md="person_remove" color={colors.danger} />}
            title={t.deleteAccount}
            subtitle={t.deleteAccountSub}
            destructive
            trailing={deletingAccount ? checkingSpinner : null}
            haptic="none"
            onPress={() => !deletingAccount && setDeleteAccountVisible(true)}
          />
        </Group>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 }}>
        <Wordmark size={15} color={colors.tertiaryLabel} role="text" />
        <Text variant="footnote" color="tertiaryLabel" style={baselineWithWordmark(15, 12.5) ?? { marginBottom: 2 }}>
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
        <TimeWheel
          value={draftTime}
          locale={locale}
          onChange={(date) => {
            haptics.selection()
            setDraftTime(date)
          }}
          accessibilityLabel={t.reminder}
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
        modalVisible={startOverVisible}
        setModalVisible={setStartOverVisible}
        title={t.startOver}
        description={t.startOverModal}
        onPressDelete={resetDevice}
      />
      <ModalDelete
        modalVisible={deleteAccountVisible}
        setModalVisible={setDeleteAccountVisible}
        title={t.deleteAccountModalTitle}
        description={t.deleteAccountModalDesc}
        confirmButtonLabel={t.deleteAccount}
        onPressDelete={deleteAccountNow}
      />
      <ModalDelete
        modalVisible={logoutVisible}
        setModalVisible={setLogoutVisible}
        title={logoutPaused ? t.logoutPausedTitle : t.logoutModalTitle}
        description={logoutDescription()}
        confirmButtonLabel={logoutPaused ? t.logoutPausedConfirm : t.logout}
        onPressDelete={resetDevice}
      />
    </Screen>
  )
}

export default SettingsScreen
