import { View } from 'react-native'
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated'
import Text from './Text'
import { HapticPressable, Icon, IconBadge, Panel } from '@components/ui'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useHasMcpConnection, useMcpPrefs, useOpenConnections } from '@hooks/useMcp'
import { useTranslation } from '@hooks/useTranslation'
import { inkOn } from '@theme/colors'
import { hasPro } from '../services/subscriptionService'
import { radius, space } from '@theme/tokens'
import { MCP_ENABLED } from '../constants/features'

// The invitations to use Expensia in ChatGPT, Claude and other AI assistants. Both stop once the account has a
// connection, and neither shows with MCP_ENABLED off.

/** Whether the credits notice is due: few credits left, no connection, not done this cycle */
export const CREDITS_NOTICE_AT = 20

function ConnectButton({ label, onPress, a11y }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="light"
      pressScale={0.95}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: radius.capsule, borderCurve: 'continuous', backgroundColor: colors.tintFill }}
    >
      <Text variant="footnote" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
        {label}
      </Text>
    </HapticPressable>
  )
}

function CloseButton({ label, onPress }) {
  const colors = useColors()
  return (
    <HapticPressable haptic="light" onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name="xmark" md="close" size={14} color={colors.tertiaryLabel} />
    </HapticPressable>
  )
}

/**
 * "Nuevo · Expensia ahora funciona en ChatGPT, Claude y otros asistentes", on Resumen and in the empty chat.
 * Conectar opens Conexiones (or the Pro sheet / "Crea tu cuenta" first). Closed once, it's gone
 * from both places for good; it also goes away once the account has a connection.
 */
export function McpNewCard({ style, quietForCredits = false }) {
  if (!MCP_ENABLED) return null
  return <NewCard style={style} quietForCredits={quietForCredits} />
}

function NewCard({ style, quietForCredits }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  const t = useTranslation().connections.newCard
  const { ready, cardClosed, closeCard } = useMcpPrefs()
  const connected = useHasMcpConnection()
  const { needsPro, canBuy } = useSubscription()
  const openConnections = useOpenConnections({ sell: true })
  const credits = useCreditsNotice()
  // Without Pro and with nothing to sell it from, Conectar would lead nowhere. In the chat the
  // credits notice says the same thing, so only one of them shows (`quietForCredits`).
  if (!ready || cardClosed || connected || (needsPro && !canBuy) || (quietForCredits && credits.due)) return null

  return (
    <Animated.View entering={reduce ? undefined : FadeIn} exiting={reduce ? undefined : FadeOut} style={style}>
      <Panel padding={space.l} gap={0}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
          <IconBadge icon="bubble.left.and.text.bubble.right.fill" md="forum" color={colors.highlight} size={36} />
          <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
            <Text variant="caption2" weight="bold" color="tint" style={{ letterSpacing: 1.2, textTransform: 'uppercase' }}>
              {t.kicker}
            </Text>
            <Text variant="subhead" weight="bold">
              {t.title}
            </Text>
            <Text variant="footnote" color="secondaryLabel">
              {t.body}
            </Text>
            <View style={{ marginTop: space.s }}>
              <ConnectButton label={t.action} onPress={openConnections} a11y={`${t.action}. ${t.title}`} />
            </View>
          </View>
          <CloseButton label={t.close} onPress={closeCard} />
        </View>
      </Panel>
    </Animated.View>
  )
}

/**
 * The credit meter's notice when 20 credits or fewer are left and the account has no connection:
 * "Te quedan N créditos. Desde ChatGPT, Claude u otro asistente de IA puedes preguntarle a Expensia sin gastar créditos."
 * Once per credits cycle (`cycle`, when the credits renew; the trial has one bag, until its end):
 * closing it or tapping Conectar ends it until the next one. CreditMeter shows it in place of its
 * own "pocos créditos" notice. { due, remaining, cycle }
 */
export function useCreditsNotice() {
  const { subscription } = useSubscription()
  const { ready, creditsCycleDone } = useMcpPrefs()
  const connected = useHasMcpConnection()
  const credits = subscription?.credits
  const metered = !!subscription?.enforced && hasPro(subscription) && !!credits?.limit
  const remaining = Math.max(0, credits?.remaining ?? (credits?.limit ?? 0) - (credits?.used ?? 0))
  const cycle = String(credits?.resetsAt ?? `trial:${subscription?.expiresAt ?? ''}`)
  const due = MCP_ENABLED && metered && ready && !connected && remaining > 0 && remaining <= CREDITS_NOTICE_AT && creditsCycleDone !== cycle
  return { due, remaining, cycle }
}

export function McpCreditsNotice({ remaining, cycle }) {
  const colors = useColors()
  const t = useTranslation().connections.creditsNotice
  const { finishCreditsNotice } = useMcpPrefs()
  const openConnections = useOpenConnections({ sell: true })
  const body = t.body(remaining)
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: space.s,
        padding: space.m,
        borderRadius: radius.l,
        borderCurve: 'continuous',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.separator,
      }}
    >
      <Icon name="leaf.fill" md="eco" size={15} color={colors.warning} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: space.s, alignItems: 'flex-start' }}>
        <Text variant="footnote" color="secondaryLabel">
          {body}
        </Text>
        <ConnectButton
          label={t.action}
          a11y={`${t.action}. ${body}`}
          onPress={() => {
            finishCreditsNotice(cycle)
            openConnections()
          }}
        />
      </View>
      <CloseButton label={t.close} onPress={() => finishCreditsNotice(cycle)} />
    </View>
  )
}
