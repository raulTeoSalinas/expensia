import { useRef, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { Button, Screen } from '@components/ui'
import { authErrorMessage, CODE_LENGTH, forgotPassword, MIN_PASSWORD_LENGTH, resetPassword } from '../../services/apiService'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { AuthField, FieldStack, useAuthFinish, useAuthLanguage, useAuthStrings } from './flow'


// Two steps on one screen: the email gets a code, then the code and a new password sign in.
const ForgotPasswordScreen = () => {
  const t = useAuthStrings().authScreen
  const language = useAuthLanguage()
  const { begin, leave } = useAuthFinish()
  const params = useLocalSearchParams()
  const passwordRef = useRef(null)
  const confirmRef = useRef(null)

  const [step, setStep] = useState('email')
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const run = async (fn) => {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      haptics.error()
      setError(authErrorMessage(e, t))
    } finally {
      setBusy(false)
    }
  }

  const sendCode = () =>
    run(async () => {
      await forgotPassword(email.trim(), language)
      setStep('reset')
    })

  const mismatch = confirm.length >= password.length && confirm !== password
  const resetReady = code.trim().length === CODE_LENGTH && password.length >= MIN_PASSWORD_LENGTH && confirm === password

  const reset = () =>
    resetReady &&
    run(async () => {
      const session = await resetPassword({ email: email.trim(), code: code.trim(), newPassword: password })
      if (!(await begin(session))) return
      haptics.success()
      leave(session.user?.name)
    })

  // A wrong code is shown on the code field; anything else on the last field
  const codeError = error === t.errorCode ? error : null
  const lastError = codeError ? null : error ?? (mismatch ? t.errorMismatch : null)
  const clearError = (set) => (v) => {
    set(v)
    setError(null)
  }

  if (step === 'email') {
    return (
      <Screen
        contentStyle={{ gap: space.xl }}
        footer={<Button title={t.sendCode} loading={busy} disabled={!email.trim() || busy} onPress={sendCode} />}
      >
        <OnboardingHeading step={t.forgotStep} title={t.forgotTitleH} accent={t.forgotAccent} subtitle={t.forgotIntro} />
        <FieldStack>
          <AuthField
            index={1}
            label={t.email}
            error={error}
            value={email}
            onChangeText={clearError(setEmail)}
            placeholder={t.emailPlaceholder}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            returnKeyType="send"
            onSubmitEditing={sendCode}
          />
        </FieldStack>
      </Screen>
    )
  }

  return (
    <Screen contentStyle={{ gap: space.xl }} footer={<Button title={t.resetBtn} loading={busy} disabled={!resetReady || busy} onPress={reset} />}>
      <OnboardingHeading step={t.forgotStep} title={t.forgotTitleH} accent={t.forgotAccent} subtitle={t.resetIntro(email.trim())} />
      <FieldStack>
        <AuthField
          index={1}
          label={t.code}
          error={codeError}
          value={code}
          onChangeText={clearError((v) => setCode(v.replace(/\D/g, '').slice(0, 6)))}
          placeholder={'0'.repeat(CODE_LENGTH)}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          autoFocus
        />
        <AuthField
          ref={passwordRef}
          index={2}
          label={`${t.newPassword} · ${t.minChars(MIN_PASSWORD_LENGTH)}`}
          value={password}
          onChangeText={clearError(setPassword)}
          placeholder="••••••"
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmRef.current?.focus()}
        />
        <AuthField
          ref={confirmRef}
          index={3}
          label={t.confirmPassword}
          error={lastError}
          value={confirm}
          onChangeText={clearError(setConfirm)}
          placeholder="••••••"
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="go"
          onSubmitEditing={reset}
        />
      </FieldStack>
    </Screen>
  )
}

export default ForgotPasswordScreen
