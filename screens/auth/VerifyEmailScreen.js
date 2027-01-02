import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, Screen } from '@components/ui'
import { useAuth } from '@context/authContext'
import { authErrorMessage, CODE_LENGTH, resendVerification, verifyEmail } from '../../services/apiService'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { CodeField, FormLink, useAuthFinish, useAuthLanguage, useAuthStrings, useCloseAuth } from './flow'
import { useToolbarIcon } from '@utils/toolbarIcon'

const RESEND_COOLDOWN_S = 30

const VerifyEmailScreen = () => {
  const tbIcon = useToolbarIcon()
  const strings = useAuthStrings()
  const t = strings.authScreen
  const language = useAuthLanguage()
  const { backendUser, refreshUser } = useAuth()
  const close = useCloseAuth()
  const { begin, leave } = useAuthFinish()
  const params = useLocalSearchParams()

  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  // Right after sign-up a code is already on its way, so resending waits a bit
  const [cooldown, setCooldown] = useState(params.sent === '1' ? RESEND_COOLDOWN_S : 0)

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [cooldown])

  // A ref, not the state: the keyboard's code suggestion and a tap on Verify can arrive in the
  // same frame, before `busy` re-renders, and the second request would spend the code again.
  const submitting = useRef(false)
  const resending = useRef(false)

  const submit = async (value = code) => {
    if (submitting.current || value.length !== CODE_LENGTH) return
    submitting.current = true
    setError(null)
    setBusy(true)
    try {
      // The verified session replaces the unverified one, and its sync uploads this device's data
      const session = await verifyEmail(value)
      if (!(await begin(session))) return
      haptics.success()
      leave(session.user?.name)
    } catch (e) {
      haptics.error()
      setError(authErrorMessage(e, t))
      setCode('')
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const onChange = (text) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH)
    setCode(digits)
    setError(null)
    // Filled from the keyboard's suggestion (or typed): submit without another tap
    if (digits.length === CODE_LENGTH) submit(digits)
  }

  const resend = async () => {
    if (cooldown > 0 || resending.current) return
    resending.current = true
    setError(null)
    setNotice(null)
    // The wait starts with the tap, so the link is off while the request is out
    setCooldown(RESEND_COOLDOWN_S)
    try {
      await resendVerification(language)
      setNotice(t.resent)
    } catch (e) {
      setCooldown(0) // nothing was sent: it can be tried again right away
      // Confirmed meanwhile (another device, or the code arrived and was used): take the
      // verified account as it is now and finish as if the code had just been entered.
      if (e?.status === 409 && (e.code === 'email_already_verified' || e.message === 'Email already verified')) {
        const fresh = await refreshUser()
        if (fresh?.emailVerified) {
          haptics.success()
          leave(fresh.name)
          return
        }
      }
      haptics.error()
      setError(authErrorMessage(e, t))
    } finally {
      resending.current = false
    }
  }

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      footer={
        <>
          <Button title={t.verifyBtn} loading={busy} disabled={code.length !== CODE_LENGTH || busy} onPress={() => submit()} />
          <FormLink lead={cooldown > 0 ? t.resendIn(cooldown) : t.resend} disabled={cooldown > 0} onPress={resend} />
        </>
      }
    >
      {/* Signed in already (unverified): going back to the sign-in form would make no sense */}
      <Stack.Screen options={{ headerBackVisible: false, gestureEnabled: false }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel={strings.settingsScreen.cancelBtn} onPress={close} />
      </Stack.Toolbar>

      <OnboardingHeading
        step={t.verifyStep}
        title={t.verifyTitleH}
        accent={t.verifyAccent}
        subtitle={t.verifySent(backendUser?.pendingEmail ?? backendUser?.email ?? '', CODE_LENGTH)}
      />

      <View style={{ gap: space.s }}>
        <CodeField
          label={t.code}
          error={error}
          value={code}
          onChangeText={onChange}
          autoFocus
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          editable={!busy}
          placeholder={'0'.repeat(CODE_LENGTH)}
        />
        {notice ? (
          <Text variant="footnote" color="secondaryLabel" accessibilityLiveRegion="polite">
            {notice}
          </Text>
        ) : null}
      </View>
    </Screen>
  )
}

export default VerifyEmailScreen
