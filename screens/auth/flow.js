import { createContext, forwardRef, use, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text as RNText, TextInput, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import Text from '@components/Text'
import { HapticPressable, isNumericPad, useKeyboardDone } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { es, en } from '@utils/languages'
import { router } from 'expo-router'
import { useAuth } from '@context/authContext'
import { getAuthLanguage, getAuthName } from '@utils/authLanguage'
import { font, space } from '@theme/tokens'

// The sign-in screens follow the onboarding's editorial form: an OnboardingHeading, then
// numbered fields set between hairlines (like the transaction form's spec sheet), and the
// primary action pinned in Screen's footer.

/** Closes the whole sign-in modal, from any step (provided by app/auth/_layout). */
export const AuthFlowContext = createContext(() => {})
export const useCloseAuth = () => use(AuthFlowContext)

/** Hairline between fields. Under a field it doubles as its underline: tint when focused, red on error. */
export function Rule({ color }) {
  const colors = useColors()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: color ?? colors.separator }} />
}

/** "01  EMAIL": numbered small-caps label. With an error, the label becomes the error message, in red. */
function FieldLabel({ index, label, error }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.s }}>
      <Text variant="caption2" color={error ? 'danger' : 'tertiaryLabel'} style={{ letterSpacing: 1.4, fontVariant: ['tabular-nums'] }}>
        {String(index).padStart(2, '0')}
      </Text>
      <Text
        variant="caption2"
        color={error ? 'danger' : 'secondaryLabel'}
        style={{ flex: 1, letterSpacing: error ? 0.2 : 1.6, textTransform: error ? 'none' : 'uppercase' }}
        accessibilityLiveRegion={error ? 'polite' : 'none'}
      >
        {error ?? label}
      </Text>
    </View>
  )
}

// A code typed on the number pad gets the keyboard's "Done" capsule too (that pad has no key to
// close it), in the sign-in language; other fields keep their own return key.
const noDone = { onFocus() {}, onBlur() {} }
function useAuthKeyboardDone(keyboardType) {
  const language = useAuthLanguage()
  const done = useKeyboardDone((language === 'en' ? en : es).keyboard.done)
  return isNumericPad(keyboardType) ? done : noDone
}

/**
 * One field of the spec sheet: its label over a borderless input, with the rule under it.
 * `error` replaces the label text (no separate error row). Put fields inside <FieldStack>.
 */
export const AuthField = forwardRef(function AuthField({ index, label, error, last = false, below, ...input }, ref) {
  const colors = useColors()
  const done = useAuthKeyboardDone(input.keyboardType)
  const [focused, setFocused] = useState(false)
  const ruleColor = error ? colors.danger : focused ? colors.tint : undefined
  return (
    <>
      <View style={{ gap: space.s, paddingVertical: space.l }}>
        <FieldLabel index={index} label={label} error={error} />
        <TextInput
          ref={ref}
          placeholderTextColor={colors.tertiaryLabel}
          selectionColor={colors.tint}
          cursorColor={colors.tint}
          accessibilityLabel={error ? `${label}. ${error}` : label}
          {...input}
          onFocus={(e) => {
            setFocused(true)
            done.onFocus()
            input.onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            done.onBlur()
            input.onBlur?.(e)
          }}
          // letterSpacing 0 on purpose: iOS reuses native inputs, and one that was the code
          // field kept its wide spacing in the placeholder ("y o u @ e m a i l").
          style={{ color: colors.label, fontSize: 19, lineHeight: 26, letterSpacing: 0, padding: 0, minHeight: 28, ...font('400') }}
        />
        {below}
      </View>
      <Rule color={ruleColor} />
    </>
  )
})

/** The fields block: a hairline on top, then each field with its own rule under it. */
export function FieldStack({ children }) {
  return (
    <View>
      <Rule />
      {children}
    </View>
  )
}

/** The email code as one large underlined input, like the welcome screen's name. */
export function CodeField({ label, error, value, ...input }) {
  const colors = useColors()
  const done = useAuthKeyboardDone(input.keyboardType)
  const [focused, setFocused] = useState(false)
  const underline = error ? colors.danger : focused || value ? colors.tint : colors.separator
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="subhead" color={error ? 'danger' : 'secondaryLabel'} accessibilityLiveRegion={error ? 'polite' : 'none'}>
        {error ?? label}
      </Text>
      <TextInput
        value={value}
        placeholderTextColor={colors.tertiaryLabel}
        selectionColor={colors.tint}
        cursorColor={colors.tint}
        accessibilityLabel={error ? `${label}. ${error}` : label}
        {...input}
        onFocus={() => {
          setFocused(true)
          done.onFocus()
        }}
        onBlur={() => {
          setFocused(false)
          done.onBlur()
        }}
        style={{
          ...font('400'),
          fontSize: 28,
          lineHeight: 40, // or iOS clips the top of the placeholder (see CreateUserScreen)
          letterSpacing: 10,
          fontVariant: ['tabular-nums'],
          color: colors.label,
          paddingTop: space.xs,
          paddingBottom: space.s,
          borderBottomWidth: 1.5,
          borderBottomColor: underline,
        }}
      />
    </View>
  )
}

/** "lead + bold action" link, like the welcome screen's "Already have an account? Sign in". */
export function FormLink({ lead, strong, onPress, align = 'center', disabled = false }) {
  return (
    <HapticPressable
      haptic="light"
      pressScale={0.97}
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={{ alignSelf: align === 'right' ? 'flex-end' : 'center', paddingVertical: space.xs }}
    >
      <Text variant="subhead" color={strong ? 'tertiaryLabel' : disabled ? 'tertiaryLabel' : 'tint'}>
        {lead}
        {strong ? (
          <Text variant="subhead" weight="bold" color="label">
            {strong}
          </Text>
        ) : null}
      </Text>
    </HapticPressable>
  )
}

/** Hairline, tracked "O", hairline: between Sign in with Apple and the email form. */
export function OrDivider({ label }) {
  const colors = useColors()
  const line = { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={line} />
      <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 1.6, textTransform: 'uppercase' }}>
        {label}
      </Text>
      <View style={line} />
    </View>
  )
}

/**
 * "Continue with Google", drawn to sit next to Apple's native button: same height, radius and
 * system font, in Google's light style (white with a grey outline) on both themes, so it stands
 * apart from Apple's black button, and its four-color G.
 */
export function GoogleButton({ title, onPress, busy, disabled }) {
  return (
    <HapticPressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={title}
      style={{
        height: 52,
        borderRadius: 26,
        borderWidth: 1,
        borderColor: '#747775',
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
      }}
    >
      {busy ? (
        <ActivityIndicator color="#1F1F1F" />
      ) : (
        <>
          <GoogleG size={19} />
          <RNText style={{ fontSize: 19, fontWeight: '500', color: '#1F1F1F' }}>{title}</RNText>
        </>
      )}
    </HapticPressable>
  )
}

/** Google's four-color G, as on its sign-in button. */
export function GoogleG({ size }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  )
}

/** 'es' | 'en': the user's language, else the welcome screen's. Also sent to the API for its emails. */
export function useAuthLanguage() {
  const { user } = use(ExpensiaContext)
  return user?.language ?? getAuthLanguage() ?? 'es'
}

/**
 * How every step ends. `begin(session)` starts it; an account the API just created (201) when
 * there is no profile on the device yet (the welcome screen) is marked for the onboarding.
 * `leave(name)` closes the modal once the session is verified: back where it was opened, or on
 * to the onboarding's first step with the welcome screen's name (else the account's).
 */
export function useAuthFinish() {
  const close = useCloseAuth()
  const language = useAuthLanguage()
  const { user } = use(ExpensiaContext)
  const { startSession, onboardingPending } = useAuth()

  const begin = (session) => startSession(session, { language, onboarding: !!session.created && !user })

  const leave = (name) => {
    close()
    if (onboardingPending()) {
      router.push({ pathname: '/accounts', params: { userName: getAuthName() ?? name ?? '', language } })
    }
  }

  return { begin, leave }
}

/** The app's strings in that language (useTranslation falls back to Spanish without a user). */
export const useAuthStrings = () => (useAuthLanguage() === 'en' ? en : es)
