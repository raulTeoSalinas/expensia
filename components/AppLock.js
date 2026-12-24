import { use, useEffect, useRef, useState } from 'react'
import { AppState, Keyboard, Platform, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import { Button } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { dropLock, lockMethod, onAppStateChange, unlock, useAppLock } from '../services/appLock'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'
import { space } from '@theme/tokens'

const METHOD_ICON = {
  face: ['faceid', 'face'],
  fingerprint: ['touchid', 'fingerprint'],
  iris: ['opticid', 'visibility'],
  biometric: ['lock.fill', 'lock'],
  passcode: ['lock.fill', 'lock'],
}

/** The brand, full screen: the app's canvas and the wordmark. With `onUnlock`, its button too. */
function LockView({ method, busy, onUnlock }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const t = useTranslation().appLock
  const [icon, md] = METHOD_ICON[method] ?? METHOD_ICON.passcode
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { experimental_backgroundImage: colors.canvas }]} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s }}>
        <Wordmark size={44} role="none" />
        {onUnlock ? (
          <Text variant="subhead" color="secondaryLabel">
            {t.locked}
          </Text>
        ) : null}
      </View>
      {onUnlock ? (
        <View style={{ paddingHorizontal: space.xl, paddingBottom: Math.max(insets.bottom, space.l) + space.m }}>
          <Button title={t.unlock} icon={icon} iconMd={md} loading={busy} onPress={onUnlock} />
        </View>
      ) : null}
    </View>
  )
}

/**
 * The app lock over everything, native modals included (a FullWindowOverlay is added to the window
 * above whatever is presented when it mounts). Mounted in the root Shell. Before the animated
 * splash is gone the lock is drawn plainly under it instead: nothing is presented yet then, and the
 * prompt waits for the splash.
 */
export default function AppLockHost({ ready, splashDone }) {
  const lock = useAppLock()
  const { user } = use(ExpensiaContext)
  const strings = useTranslation()
  const t = strings.appLock
  const [method, setMethod] = useState('face')
  const [busy, setBusy] = useState(false)
  const hasUser = !!user

  useEffect(() => {
    const sub = AppState.addEventListener('change', onAppStateChange)
    return () => sub.remove()
  }, [])

  // No user: a fresh start (the keychain can outlive the app) has nothing to protect and no
  // Settings to turn it off from
  useEffect(() => {
    if (ready && !hasUser && lock.enabled) dropLock()
  }, [ready, hasUser, lock.enabled])

  const shown = lock.enabled && hasUser && (lock.locked || lock.covered)
  const asking = lock.enabled && hasUser && lock.locked

  // Nothing typed stays up above the lock (the keyboard has its own window)
  useEffect(() => {
    if (asking) Keyboard.dismiss()
  }, [asking])

  // What will unlock it. With neither biometrics nor a code left on the phone it can't ask, so it
  // turns itself off and says so, once (it is off after that).
  useEffect(() => {
    if (!asking || !ready) return
    let alive = true
    lockMethod().then((m) => {
      if (!alive) return
      if (m === 'none') return dropRemoved()
      setMethod(m)
    })
    return () => {
      alive = false
    }
  }, [asking, ready])

  // Off without asking, said once (it stays off after that)
  const dropRemoved = () => {
    dropLock()
    showAlert(t.removedTitle, t.removedBody)
  }

  const tryUnlock = async () => {
    if (busy) return
    setBusy(true)
    const r = await unlock(t)
    setBusy(false)
    if (r.ok) return haptics.success()
    // Cancelled: the screen stays, with its button. Failed because the phone can't ask any more
    // (Face ID and the code removed meanwhile): never shut out, off it goes.
    if (!r.cancelled && (await lockMethod()) === 'none') dropRemoved()
  }

  // The prompt opens by itself once per return to the app: on a cold start once the splash is gone,
  // and on each return from the background. Cancelling it bounces the app through inactive only,
  // so it doesn't ask again until the next time away.
  const asked = useRef(false)
  useEffect(() => {
    if (!asking) {
      asked.current = false
      return
    }
    const maybeAsk = () => {
      if (asked.current || !splashDone || AppState.currentState !== 'active') return
      asked.current = true
      tryUnlock()
    }
    maybeAsk()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') asked.current = false
      if (s === 'active') maybeAsk()
    })
    return () => sub.remove()
  }, [asking, splashDone])

  if (!shown) return null
  const view = <LockView method={method} busy={busy} onUnlock={asking && splashDone ? tryUnlock : undefined} />
  if (!splashDone || Platform.OS !== 'ios') return view
  return <FullWindowOverlay>{view}</FullWindowOverlay>
}

