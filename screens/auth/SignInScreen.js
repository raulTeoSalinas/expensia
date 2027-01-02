import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Button, Screen } from '@components/ui'
import { authErrorMessage, login } from '../../services/apiService'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { AuthField, FieldStack, FormLink, useAuthStrings, useCloseAuth } from './flow'
import { ProviderButtons, useProviderSignIn } from './providers'
import { useToolbarIcon } from '@utils/toolbarIcon'

const SignInScreen = () => {
  const tbIcon = useToolbarIcon()
  const strings = useAuthStrings()
  const t = strings.authScreen
  const close = useCloseAuth()
  const params = useLocalSearchParams()
  const passwordRef = useRef(null)
  const provider = useProviderSignIn()

  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [error, setError] = useState(null)
  const busy = signingIn ? 'email' : provider.busy

  // An Apple or Google sign-in (here or on the sign-up step) found an account with a password:
  // its email goes in and the password is asked for, to link the token once signed in
  const { passwordAsk } = provider
  useEffect(() => {
    if (!passwordAsk) return
    if (passwordAsk.email) setEmail(passwordAsk.email)
    setPassword('')
    setError(null)
    passwordRef.current?.focus()
  }, [passwordAsk])

  const signInEmail = async () => {
    if (busy || !email.trim() || !password) return
    setError(null)
    provider.clearError()
    setSigningIn(true)
    try {
      const session = await login(email.trim(), password)
      await provider.afterSignIn(session, 'password')
    } catch (e) {
      haptics.error()
      setError(authErrorMessage(e, t))
    } finally {
      setSigningIn(false)
    }
  }

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      avoidKeyboard
      footer={
        <>
          <Button title={t.signInBtn} loading={busy === 'email'} disabled={!email.trim() || !password || !!busy} onPress={signInEmail} />
          <FormLink lead={t.noAccount} strong={t.createAccount} onPress={() => router.push({ pathname: '/auth/register', params: { email: email.trim() } })} />
        </>
      }
    >
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel={strings.settingsScreen.cancelBtn} onPress={close} />
      </Stack.Toolbar>

      <OnboardingHeading step={t.signInStep} title={t.signInTitle} accent={t.signInAccent} subtitle={t.intro} />

      <ProviderButtons disabled={signingIn} />

      <View style={{ gap: space.s }}>
        <FieldStack>
          <AuthField
            index={1}
            label={t.email}
            value={email}
            onChangeText={setEmail}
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
            index={2}
            label={t.password}
            error={error ?? provider.error}
            value={password}
            onChangeText={(v) => {
              setPassword(v)
              setError(null)
              provider.clearError()
            }}
            placeholder="••••••"
            secureTextEntry
            textContentType="password"
            autoComplete="password"
            returnKeyType="go"
            onSubmitEditing={signInEmail}
          />
        </FieldStack>
        <FormLink lead={t.forgot} align="right" onPress={() => router.push({ pathname: '/auth/forgot', params: { email: email.trim() } })} />
      </View>
    </Screen>
  )
}

export default SignInScreen
