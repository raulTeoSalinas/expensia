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

// 503 busy: the API asks to try again. Twice more, a moment apart, before giving up.
const BUSY_RETRY_MS = [800, 1600]
async function withRetries(request) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request()
    } catch (e) {
      if (e?.code !== 'busy' || attempt >= BUSY_RETRY_MS.length) throw e
      await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS[attempt]))
    }
  }
}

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
  // An Apple or Google sign-in refused because that email already has an account: its token,
  // kept in memory only (never stored), until a sign-in to that same account links it. `email`
  // is the one in the token, the account the 409 was about.
  // { provider, email, credential } before that sign-in (the password or the account's other
  // button), and again when the API wants a fresh one (reauth_required, a revoked session);
  // { provider, email, session } once signed in, when the token expired or the API was busy:
  // the button again finishes it.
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

  // account_exists_link_required: can that account sign in some way here to link this token?
  const canLink = (e, provider, credential) =>
    e?.code === 'account_exists_link_required' &&
    !!credential &&
    Array.isArray(e.methods) &&
    (e.methods.includes('password') || e.methods.some((m) => m !== provider && PROVIDER_NAMES[m]))

  // The refused sign-in goes on with that account's own way in, the token kept for later:
  // the password (email filled in) when it has one, otherwise its Apple or Google button
  const askToSignIn = (provider, credential, methods) => {
    const name = PROVIDER_NAMES[provider]
    setLink({ provider, credential, email: tokenEmail(credential.idToken) })
    setError(null)
    haptics.warning()
    if (methods.includes('password')) {
      const fromToken = tokenEmail(credential.idToken)
      if (fromToken) setEmail(fromToken)
      setPassword('')
      setNotice(t.linkNotice(name))
      passwordRef.current?.focus()
      return
    }
    const others = methods.filter((m) => m !== provider).map((m) => PROVIDER_NAMES[m]).filter(Boolean)
    setNotice(t.linkUseProvider(others, name))
  }

  // Signed in with the password or a button (`via`): link the token waiting for that, or go in
  const afterSignIn = async (session, via) => {
    if (link?.credential && link.provider !== via) return linkAndFinish(session, link.provider, link.credential)
    setLink(null)
    await finish(session)
  }

  // Signed in: add the Apple or Google identity, then go in. Only to the account the token
  // belongs to: a sign-in to another one (another Google account, a changed email, a brand-new
  // account) goes in without it and says so. A token that expired, or a busy API, keeps the
  // session here and asks for the button again; a sign-in the API won't take (too old, revoked)
  // is dropped and a new one asked for, the token kept; any other failure goes in anyway and
  // says why the link didn't happen.
  const linkAndFinish = async (session, provider, credential) => {
    const name = PROVIDER_NAMES[provider]
    const tokenOwner = (tokenEmail(credential.idToken) ?? link?.email ?? '').trim().toLowerCase()
    const signedIn = (session.user?.email ?? '').trim().toLowerCase()
    if (session.created || !tokenOwner || tokenOwner !== signedIn) {
      setLink(null)
      await finish(session)
      Toast.show({ type: 'info', text1: t.linkFailedTitle(name), text2: t.linkOtherAccount(name) })
      return
    }
    const email = link?.email ?? tokenOwner
    try {
      const { user } = await withRetries(() => linkIdentity({ provider, ...credential, locale: language }, session.accessToken))
      setLink(null)
      await finish({ ...session, user: user ?? session.user })
      Toast.show({ type: 'success', text1: t.linkedTitle(name), text2: t.linkedSub(name) })
    } catch (e) {
      if (e?.code === 'invalid_token' || e?.code === 'busy') {
        setLink({ provider, email, session })
        setNotice(e.code === 'busy' ? t.linkBusy(name) : t.linkExpired(name))
        haptics.warning()
        return
      }
      if (e?.code === 'reauth_required' || e?.code === 'session_revoked' || e?.code === 'unauthorized') {
        // That sign-in can't add a way in (too old, or revoked meanwhile): never keep it, ask
        // for a new one. The token stays: if it expires first, the button is asked for again.
        setLink({ provider, email, credential })
        setPassword('')
        setNotice(t.linkReauth(name))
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
      if (link?.session && link.provider === 'apple') return await linkAndFinish(link.session, 'apple', linkCredential)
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
      await afterSignIn(session, 'apple')
    } catch (e) {
      if (e?.code === 'ERR_REQUEST_CANCELED') return
      if (canLink(e, 'apple', linkCredential)) return askToSignIn('apple', linkCredential, e.methods)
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
      if (link?.session && link.provider === 'google') return await linkAndFinish(link.session, 'google', linkCredential)
      await afterSignIn(await signInWithGoogle({ idToken, locale: language }), 'google')
    } catch (e) {
      if (canLink(e, 'google', linkCredential)) return askToSignIn('google', linkCredential, e.methods)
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
      await afterSignIn(session, 'password')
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
          {/* Right under the buttons it is about, where the footer never covers it */}
          {notice ? (
            <View style={{ gap: space.s }}>
              <Text variant="footnote" color="secondaryLabel" accessibilityLiveRegion="polite">
                {notice}
              </Text>
              {link?.session ? <FormLink lead={t.linkSkip} onPress={skipLink} /> : null}
            </View>
          ) : null}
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
