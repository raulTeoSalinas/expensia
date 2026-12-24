import { use, useEffect, useRef, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { Button, Screen } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { authErrorMessage, MIN_PASSWORD_LENGTH, register } from '../../services/apiService'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { AuthField, FieldStack, useAuthFinish, useAuthLanguage, useAuthStrings } from './flow'
import { getAuthName } from '@utils/authLanguage'
import { ProviderButtons, useProviderSignIn } from './providers'

// Which field shows a failed sign-up's message (it replaces that field's label)
const fieldFor = (message, t) => (message === t.errorEmailInUse ? 'email' : message === t.errorPasswordShort(MIN_PASSWORD_LENGTH) ? 'password' : 'confirm')

const RegisterScreen = () => {
  const t = useAuthStrings().authScreen
  const { user } = use(ExpensiaContext)
  const language = useAuthLanguage()
  const { begin } = useAuthFinish()
  const params = useLocalSearchParams()
  const emailRef = useRef(null)
  const passwordRef = useRef(null)
  const confirmRef = useRef(null)

  const [name, setName] = useState(user?.name ?? getAuthName() ?? '')
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  // Apple or Google found an account with a password for that email: back to the sign-in step,
  // which asks for it and links the token once signed in
  const { passwordAsk, appleAvailable, googleAvailable } = useProviderSignIn()
  const askOnOpen = useRef(passwordAsk)
  const providers = [appleAvailable && 'Apple', googleAvailable && 'Google'].filter(Boolean)
  useEffect(() => {
    if (passwordAsk && passwordAsk !== askOnOpen.current && router.canGoBack()) router.back()
  }, [passwordAsk])

  // Only once the second field is as long as the first, so it doesn't turn red while typing
  const mismatch = confirm.length >= password.length && confirm !== password
  const ready = name.trim() && email.trim() && password.length >= MIN_PASSWORD_LENGTH && confirm === password
  const errorAt = error ? fieldFor(error, t) : mismatch ? 'confirm' : null
  const message = error ?? (mismatch ? t.errorMismatch : null)

  const submit = async () => {
    if (busy || !ready) return
    setError(null)
    setBusy(true)
    try {
      const session = await register({ name: name.trim(), email: email.trim(), password, locale: language })
      if (!(await begin(session))) return
      haptics.success()
      // The API just emailed a code, so the resend button starts on its cooldown
      router.replace({ pathname: '/auth/verify', params: { sent: '1' } })
    } catch (e) {
      haptics.error()
      setError(authErrorMessage(e, t))
    } finally {
      setBusy(false)
    }
  }

  const clearError = (set) => (v) => {
    set(v)
    setError(null)
  }

  return (
    <Screen contentStyle={{ gap: space.xl }} footer={<Button title={t.registerBtn} loading={busy} disabled={!ready || busy} onPress={submit} />}>
      <OnboardingHeading step={t.registerStep} title={t.registerTitleH} accent={t.registerAccent} subtitle={providers.length ? t.registerSubProviders(providers) : t.registerSub} />

      <ProviderButtons disabled={busy} showError />

      <FieldStack>
        <AuthField
          index={1}
          label={t.name}
          value={name}
          onChangeText={clearError(setName)}
          placeholder={t.namePlaceholder}
          autoCapitalize="words"
          textContentType="name"
          autoComplete="name"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
        />
        <AuthField
          ref={emailRef}
          index={2}
          label={t.email}
          error={errorAt === 'email' ? message : null}
          value={email}
          onChangeText={clearError(setEmail)}
          placeholder={t.emailPlaceholder}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <AuthField
          ref={passwordRef}
          index={3}
          label={`${t.password} · ${t.minChars(MIN_PASSWORD_LENGTH)}`}
          error={errorAt === 'password' ? message : null}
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
          index={4}
          label={t.confirmPassword}
          error={errorAt === 'confirm' ? message : null}
          value={confirm}
          onChangeText={clearError(setConfirm)}
          placeholder="••••••"
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </FieldStack>
    </Screen>
  )
}

export default RegisterScreen
