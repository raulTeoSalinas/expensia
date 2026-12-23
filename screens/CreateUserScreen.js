import { useEffect, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { router } from 'expo-router'
import Text from '@components/Text'
import WelcomeArt from '@components/welcome/WelcomeArt'
import Wordmark from '@components/Wordmark'
import Flag from '@components/Flag'
import { Button, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors, useTheme } from '@context/themeContext'
import { APPEARANCES, AppearanceBadge, appearanceOf } from '@components/Appearance'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { setAuthLanguage, setAuthName } from '@utils/authLanguage'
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

// A sheet of choices in the welcome's style: tapping one applies it right away and closes
function OptionSheet({ visible, onClose, title, options, value, onSelect }) {
  const colors = useColors()
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={{ borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
        {options.map((o, i) => {
          const selected = o.value === value
          return (
            <HapticPressable
              key={o.value}
              haptic="selection"
              pressScale={0.98}
              onPress={() => {
                onSelect(o.value)
                onClose()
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
                {o.leading}
                <Text variant="body" weight={selected ? 'bold' : 'normal'}>{o.label}</Text>
              </View>
              {selected ? <Icon name="checkmark" md="check" size={17} color={colors.tint} weight="semibold" /> : null}
            </HapticPressable>
          )
        })}
      </View>
    </Sheet>
  )
}

// The round outlined buttons of the brand bar (language, appearance)
function BarButton({ icon, md, label, onPress }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="light"
      pressScale={0.9}
      hitSlop={8}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}
    >
      <Icon name={icon} md={md} size={19} color={colors.secondaryLabel} />
    </HapticPressable>
  )
}

const CreateUserScreen = () => {
  const colors = useColors()
  // Picked here, it's the app's theme from now on: ThemeProvider stores it on the device, and
  // nothing in onboarding or sign-in sets it again
  const { preference, setPreference } = useTheme()
  const [showAppearance, setShowAppearance] = useState(false)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState(false)
  const [focused, setFocused] = useState(false)
  const [language, setLanguage] = useState(deviceLanguage)
  const [showLanguages, setShowLanguages] = useState(false)
  const insets = useSafeAreaInsets()
  // With the keyboard up the actions sit right on it, without the home indicator's inset
  const [keyboardUp, setKeyboardUp] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true))
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  const strings = language === 'en' ? en : es
  const t = strings.createUserScreen
  const ts = strings.settingsScreen
  const appearance = appearanceOf(preference)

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
        {/* The actions stay out of the scroll view, under it, so the keyboard pushes them up with it */}
        <SafeAreaView edges={['top']} style={{ flex: 1 }}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: space.m }}
          >
            {/* Brand bar */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Wordmark size={26} />
              <View style={{ flexDirection: 'row', gap: space.s }}>
                <BarButton
                  icon={appearance.icon}
                  md={appearance.md}
                  label={`${ts.appearance}: ${ts[appearance.label]}`}
                  onPress={() => setShowAppearance(true)}
                />
                <BarButton icon="globe" md="language" label={t.language} onPress={() => setShowLanguages(true)} />
              </View>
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
                  // Without a line height iOS sizes the placeholder for a shorter line than
                  // Poppins draws, and clips the top of "Your name"
                  lineHeight: 40,
                  letterSpacing: -0.6,
                  color: colors.label,
                  paddingTop: space.xs,
                  paddingBottom: space.s,
                  borderBottomWidth: 1.5,
                  borderBottomColor: underline,
                }}
              />
            </Animated.View>

          </ScrollView>

          <View style={{ paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: keyboardUp ? space.m : Math.max(insets.bottom, space.m), gap: space.l }}>
            <Button title={t.acceptBtn} onPress={handleStart} />
            <HapticPressable
              haptic="light"
              pressScale={0.97}
              onPress={() => {
                setAuthLanguage(language)
                setAuthName(name)
                router.push('/auth')
              }}
              style={{ alignSelf: 'center', paddingVertical: space.xs }}
              accessibilityRole="button"
            >
              <Text variant="subhead" color="tertiaryLabel">
                {t.haveAccount}
                <Text variant="subhead" weight="bold" color="label">{t.signIn}</Text>
              </Text>
            </HapticPressable>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>

      <OptionSheet
        visible={showLanguages}
        onClose={() => setShowLanguages(false)}
        title={t.language}
        options={LANGUAGES.map((l) => ({ value: l.code, label: l.label, leading: <Flag code={l.flag} /> }))}
        value={language}
        onSelect={setLanguage}
      />

      <OptionSheet
        visible={showAppearance}
        onClose={() => setShowAppearance(false)}
        title={ts.appearance}
        options={APPEARANCES.map((a) => ({ value: a.value, label: ts[a.label], leading: <AppearanceBadge preference={a.value} size={26} /> }))}
        value={preference}
        onSelect={setPreference}
      />

    </View>
  )
}

export default CreateUserScreen
