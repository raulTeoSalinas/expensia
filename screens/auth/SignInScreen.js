import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as AppleAuthentication from 'expo-apple-authentication'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Button, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { authErrorMessage, login, signInWithApple, signInWithGoogle } from '../../services/apiService'
import { getGoogleIdToken, isGoogleSignInAvailable } from '@utils/googleSignIn'
import { makeNonce } from '@utils/nonce'
import { forgetAppleName, recallAppleName, rememberAppleName } from '../../services/authService'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { OnboardingHeading } from '../CreateAccountsScreen'
import { AuthField, FieldStack, FormLink, GoogleButton, OrDivider, useAuthFinish, useAuthLanguage, useAuthStrings, useCloseAuth } from './flow'

const SignInScreen = () => {
  const colors = useColors()
  const strings = useAuthStrings()
  const t = strings.authScreen
  const language = useAuthLanguage()
  const close = useCloseAuth()
  const { begin, leave } = useAuthFinish()
  const params = useLocalSearchParams()
  const passwordRef = useRef(null)

  const [appleAvailable, setAppleAvailable] = useState(false)
  const [googleSignInAvailable, setGoogleAvailable] = useState(false)
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(null) // 'apple' | 'google' | 'email' while a request is out
  const [error, setError] = useState(null)

  useEffect(() => {
    AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => {})
    isGoogleSignInAvailable().then(setGoogleAvailable)
  }, [])

  // An account that never confirmed its email gets a session too: it goes on to the code step.
  const finish = async (session) => {
    await begin(session)
    haptics.success()
    if (session.user?.emailVerified === false) router.replace('/auth/verify')
    else leave(session.user?.name)
  }

  const signInApple = async () => {
    if (busy) return
    setError(null)
    setBusy('apple')
    try {
      const nonce = await makeNonce()
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: nonce.hashed,
      })
      // Apple shares the name only the first time someone signs in to the app: keep it until
      // the API has it, so a retry after a failed call still sends it
      const given = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ')
      if (given) await rememberAppleName(credential.user, given).catch(() => {})
      const name = given || (await recallAppleName(credential.user).catch(() => null)) || undefined
      const session = await signInWithApple({
        identityToken: credential.identityToken,
        authorizationCode: credential.authorizationCode ?? undefined,
        name,
        nonce: nonce.raw,
        locale: language,
      })
      await forgetAppleName(credential.user).catch(() => {})
      await finish(session)
    } catch (e) {
      if (e?.code === 'ERR_REQUEST_CANCELED') return
      haptics.error()
      setError(e?.errorType ? authErrorMessage(e, t, { provider: 'apple' }) : t.errorApple)
    } finally {
      setBusy(null)
    }
  }

  const signInGoogle = async () => {
    if (busy) return
    setError(null)
    setBusy('google')
    try {
      const idToken = await getGoogleIdToken()
      if (!idToken) return // closed the account picker
      await finish(await signInWithGoogle({ idToken, locale: language }))
    } catch (e) {
      haptics.error()
      // An API error has its own message; anything else came from Google's sheet
      setError(e?.errorType ? authErrorMessage(e, t, { provider: 'google' }) : t.errorGoogle)
    } finally {
      setBusy(null)
    }
  }

  const signInEmail = async () => {
    if (busy || !email.trim() || !password) return
    setError(null)
    setBusy('email')
    try {
      await finish(await login(email.trim(), password))
    } catch (e) {
      haptics.error()
      setError(authErrorMessage(e, t))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      footer={
        <>
          <Button title={t.signInBtn} loading={busy === 'email'} disabled={!email.trim() || !password || !!busy} onPress={signInEmail} />
          <FormLink lead={t.noAccount} strong={t.createAccount} onPress={() => router.push({ pathname: '/auth/register', params: { email: email.trim() } })} />
        </>
      }
    >
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel={strings.settingsScreen.cancelBtn} onPress={close} />
      </Stack.Toolbar>

      <OnboardingHeading step={t.signInStep} title={t.signInTitle} accent={t.signInAccent} subtitle={t.intro} />

      {appleAvailable || googleSignInAvailable ? (
        <View style={{ gap: space.xl }}>
          <View style={{ gap: space.m }}>
            {appleAvailable ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={
                  colors.scheme === 'dark'
                    ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                    : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={26}
                style={{ height: 52, opacity: busy === 'apple' ? 0.6 : 1 }}
                onPress={signInApple}
              />
            ) : null}
            {googleSignInAvailable ? (
              <GoogleButton title={t.googleBtn} onPress={signInGoogle} busy={busy === 'google'} disabled={!!busy && busy !== 'google'} />
            ) : null}
          </View>
          <OrDivider label={t.or} />
        </View>
      ) : null}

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
            error={error}
            value={password}
            onChangeText={(v) => {
              setPassword(v)
              setError(null)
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
