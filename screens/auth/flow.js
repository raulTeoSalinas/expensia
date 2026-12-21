import { createContext, forwardRef, use, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import Text from '@components/Text'
import { HapticPressable } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { es, en } from '@utils/languages'
import { getAuthLanguage } from '@utils/authLanguage'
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

/**
 * One field of the spec sheet: its label over a borderless input, with the rule under it.
 * `error` replaces the label text (no separate error row). Put fields inside <FieldStack>.
 */
export const AuthField = forwardRef(function AuthField({ index, label, error, last = false, below, ...input }, ref) {
  const colors = useColors()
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
            input.onFocus?.(e)
          }}
          onBlur={(e) => {
            setFocused(false)
            input.onBlur?.(e)
          }}
          style={{ color: colors.label, fontSize: 19, lineHeight: 26, padding: 0, minHeight: 28, ...font('400') }}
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

/** The 6-digit code as one large underlined input, like the welcome screen's name. */
export function CodeField({ label, error, value, ...input }) {
  const colors = useColors()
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
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          ...font('400'),
          fontSize: 28,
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

/** 'es' | 'en': the user's language, else the welcome screen's. Also sent to the API for its emails. */
export function useAuthLanguage() {
  const { user } = use(ExpensiaContext)
  return user?.language ?? getAuthLanguage() ?? 'es'
}

/** The app's strings in that language (useTranslation falls back to Spanish without a user). */
export const useAuthStrings = () => (useAuthLanguage() === 'en' ? en : es)
