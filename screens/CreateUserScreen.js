import { useState } from 'react'
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { router } from 'expo-router'
import Text from '@components/Text'
import WelcomeArt from '@components/welcome/WelcomeArt'
import Wordmark from '@components/Wordmark'
import Flag from '@components/Flag'
import { Button, HapticPressable, Icon, Sheet, TextField } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useColors } from '@context/themeContext'
import { loginErrorMessage } from '../services/apiService'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { font, gutter, radius, space } from '@theme/tokens'

const deviceLanguage = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale?.toLowerCase().startsWith('es') ? 'es' : 'en'
  } catch {
    return 'en'
  }
}

const LANGUAGES = [
  { code: 'es', label: 'Español', flag: 'mx' },
  { code: 'en', label: 'English', flag: 'us' },
]

const CreateUserScreen = () => {
  const colors = useColors()
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [focused, setFocused] = useState(false)
  const [language, setLanguage] = useState(deviceLanguage)
  const [showLanguages, setShowLanguages] = useState(false)

  const [showLogin, setShowLogin] = useState(false)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState(null)

  const { login } = useAuth()

  const strings = language === 'en' ? en : es
  const t = strings.createUserScreen
  const ts = strings.settingsScreen

  const handleLogin = async () => {
    if (!loginEmail || !loginPassword) return
    setLoginLoading(true)
    setLoginError(null)
    try {
      await login(loginEmail, loginPassword)
      setShowLogin(false)
      setLoginEmail('')
      setLoginPassword('')
    } catch (e) {
      haptics.error()
      setLoginError(loginErrorMessage(e))
    } finally {
      setLoginLoading(false)
    }
  }

  const handleStart = () => {
    const userName = name.trim()
    if (!userName) {
      setNameError(true)
      haptics.error()
      return
    }
    router.push({ pathname: '/accounts', params: { userName, language } })
  }

  const underline = nameError ? colors.danger : focused || name ? colors.tint : colors.separator

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: space.m }}
          >
            {/* Brand bar */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Wordmark size={26} />
              <HapticPressable
                haptic="light"
                pressScale={0.9}
                hitSlop={8}
                onPress={() => setShowLanguages(true)}
                accessibilityRole="button"
                accessibilityLabel={t.language}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Icon name="globe" md="language" size={19} color={colors.secondaryLabel} />
              </HapticPressable>
            </View>

            {/* Headline */}
            <Animated.View entering={FadeInDown.duration(420)} style={{ marginTop: space.xxxl, gap: space.m }}>
              <Text style={{ ...font('600'), fontSize: 44, lineHeight: 48, letterSpacing: -1.6, color: colors.label }} accessibilityRole="header">
                {t.headline}
                <Text style={{ ...font('600'), fontSize: 44, lineHeight: 48, letterSpacing: -1.6, color: colors.tint }}>{t.headlineAccent}</Text>
              </Text>
              <Text variant="callout" color="secondaryLabel" style={{ lineHeight: 22, maxWidth: 300 }}>
                {t.subhead}
              </Text>
            </Animated.View>

            <WelcomeArt key={language} chips={t.artChips} style={{ flex: 1, minHeight: 190, marginHorizontal: -gutter, marginVertical: space.l }} />

            {/* Single question */}
            <Animated.View entering={FadeIn.delay(160).duration(420)} style={{ gap: space.xs }}>
              <Text variant="subhead" color={nameError ? 'danger' : 'secondaryLabel'}>
                {nameError ? t.nameRequired : t.askName}
              </Text>
              <TextInput
                value={name}
                onChangeText={(v) => {
                  setName(v)
                  setNameError(false)
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                maxLength={18}
                returnKeyType="go"
                autoCapitalize="words"
                autoCorrect={false}
                textContentType="givenName"
                autoComplete="name-given"
                placeholder={t.namePlaceholder}
                placeholderTextColor={colors.tertiaryLabel}
                selectionColor={colors.tint}
                cursorColor={colors.tint}
                onSubmitEditing={handleStart}
                accessibilityLabel={t.askName}
                style={{
                  ...font('400'),
                  fontSize: 28,
                  letterSpacing: -0.6,
                  color: colors.label,
                  paddingTop: space.xs,
                  paddingBottom: space.s,
                  borderBottomWidth: 1.5,
                  borderBottomColor: underline,
                }}
              />
            </Animated.View>

            <View style={{ marginTop: space.xl, gap: space.l }}>
              <Button title={t.acceptBtn} onPress={handleStart} />
              <HapticPressable
                haptic="light"
                pressScale={0.97}
                onPress={() => setShowLogin(true)}
                style={{ alignSelf: 'center', paddingVertical: space.xs }}
                accessibilityRole="button"
              >
                <Text variant="subhead" color="tertiaryLabel">
                  {t.haveAccount}
                  <Text variant="subhead" weight="bold" color="label">{t.signIn}</Text>
                </Text>
              </HapticPressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>

      <Sheet visible={showLanguages} onClose={() => setShowLanguages(false)} title={t.language}>
        <View style={{ borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
          {LANGUAGES.map((l, i) => {
            const selected = l.code === language
            return (
              <HapticPressable
                key={l.code}
                haptic="selection"
                pressScale={0.98}
                onPress={() => {
                  setLanguage(l.code)
                  setShowLanguages(false)
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: space.l,
                  paddingVertical: space.l,
                  borderTopWidth: i > 0 ? 1 : 0,
                  borderTopColor: colors.separator,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <Flag code={l.flag} />
                  <Text variant="body" weight={selected ? 'bold' : 'normal'}>{l.label}</Text>
                </View>
                {selected ? <Icon name="checkmark" md="check" size={17} color={colors.tint} weight="semibold" /> : null}
              </HapticPressable>
            )
          })}
        </View>
      </Sheet>

      <Sheet
        visible={showLogin}
        onClose={() => {
          setShowLogin(false)
          setLoginError(null)
        }}
        title={ts.loginTitle}
        footer={<Button title={ts.loginBtn} loading={loginLoading} disabled={!loginEmail || !loginPassword} onPress={handleLogin} />}
      >
        <TextField
          inSheet
          value={loginEmail}
          onChangeText={setLoginEmail}
          placeholder={ts.email}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          leading={<Icon name="envelope" md="mail" size={16} color={colors.tertiaryLabel} />}
        />
        <TextField
          inSheet
          value={loginPassword}
          onChangeText={setLoginPassword}
          placeholder={ts.password}
          secureTextEntry
          textContentType="password"
          autoComplete="password"
          onSubmitEditing={handleLogin}
          leading={<Icon name="lock" md="lock" size={16} color={colors.tertiaryLabel} />}
        />
        {loginError ? <Text variant="footnote" color="danger" selectable>{loginError}</Text> : null}
      </Sheet>
    </View>
  )
}

export default CreateUserScreen
