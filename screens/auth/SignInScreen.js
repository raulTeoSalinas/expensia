import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as AppleAuthentication from 'expo-apple-authentication'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import Toast from 'react-native-toast-message'
import Text from '@components/Text'
import { Button, Screen } from '@components/ui'
import { useColors } from '@context/themeContext'
import { authErrorMessage, linkIdentity, login, PROVIDER_NAMES, signInWithApple, signInWithGoogle, tokenEmail } from '../../services/apiService'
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
  const [notice, setNotice] = useState(null)
  // An Apple or Google sign-in refused because that email's account has a password: its token,
  // kept in memory only (never stored), until the password sign-in links it to the account.
  // { provider, credential } before; { provider, session } once signed in, if the token expired.
  const [link, setLink] = useState(null)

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

  // The Apple or Google sign-in goes on with the password: same email, the token kept for later
  const askForPassword = (provider, credential) => {
    setLink({ provider, credential })
    const fromToken = tokenEmail(credential.idToken)
    if (fromToken) setEmail(fromToken)
    setPassword('')
    setError(null)
    setNotice(t.linkNotice(PROVIDER_NAMES[provider]))
    passwordRef.current?.focus()
  }

  // Signed in with the password: add the Apple or Google identity, then go in. A token that
  // expired meanwhile keeps the session here and asks for the button again; any other failure
  // goes in anyway and says why the link didn't happen.
  const linkAndFinish = async (session, provider, credential) => {
    const name = PROVIDER_NAMES[provider]
    try {
      const { user } = await linkIdentity({ provider, ...credential }, session.accessToken)
      setLink(null)
      await finish({ ...session, user: user ?? session.user })
      Toast.show({ type: 'success', text1: t.linkedTitle(name), text2: t.linkedSub(name) })
    } catch (e) {
      if (e?.code === 'invalid_token') {
        setLink({ provider, session })
        setNotice(t.linkExpired(name))
        haptics.warning()
        return
      }
      setLink(null)
      await finish(session)
      Toast.show({ type: 'info', text1: t.linkFailedTitle(name), text2: authErrorMessage(e, t, { provider }) })
    }
  }

  const skipLink = async () => {
    const session = link?.session
    if (!session || busy) return
    setLink(null)
    setNotice(null)
    await finish(session)
  }

  const signInApple = async () => {
    if (busy) return
    setError(null)
    setBusy('apple')
    let linkCredential = null
    try {
      // null in a binary without expo-crypto: the sign-in goes on without a nonce
      const nonce = await makeNonce()
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce: nonce?.hashed,
      })
      linkCredential = {
        idToken: credential.identityToken,
        nonce: nonce?.raw,
        authorizationCode: credential.authorizationCode ?? undefined,
      }
      if (link?.session) return await linkAndFinish(link.session, 'apple', linkCredential)
      // Apple shares the name only the first time someone signs in to the app: keep it until
      // the API has it, so a retry after a failed call still sends it
      const given = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ')
      if (given) await rememberAppleName(credential.user, given).catch(() => {})
      const name = given || (await recallAppleName(credential.user).catch(() => null)) || undefined
      const session = await signInWithApple({
        identityToken: credential.identityToken,
        authorizationCode: credential.authorizationCode ?? undefined,
        name,
        nonce: nonce?.raw,
        locale: language,
      })
      await forgetAppleName(credential.user).catch(() => {})
      await finish(session)
    } catch (e) {
      if (e?.code === 'ERR_REQUEST_CANCELED') return
      if (e?.code === 'account_exists_link_required' && e.methods?.includes('password') && linkCredential) {
        return askForPassword('apple', linkCredential)
      }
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
    let linkCredential = null
    try {
      const idToken = await getGoogleIdToken()
      if (!idToken) return // closed the account picker
      linkCredential = { idToken }
      if (link?.session) return await linkAndFinish(link.session, 'google', linkCredential)
      await finish(await signInWithGoogle({ idToken, locale: language }))
    } catch (e) {
      if (e?.code === 'account_exists_link_required' && e.methods?.includes('password') && linkCredential) {
        return askForPassword('google', linkCredential)
      }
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
      const session = await login(email.trim(), password)
      if (link?.credential) await linkAndFinish(session, link.provider, link.credential)
      else await finish(session)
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
        {notice ? (
          <Text variant="footnote" color="secondaryLabel" accessibilityLiveRegion="polite">
            {notice}
          </Text>
        ) : null}
        {link?.session ? <FormLink lead={t.linkSkip} onPress={skipLink} /> : null}
      </View>
    </Screen>
  )
}

export default SignInScreen
