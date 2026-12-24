import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { useQueryClient } from '@tanstack/react-query'
import Text from '@components/Text'
import { Button, HapticPressable, IconBadge, ListRow, Panel, Screen, Separator, Sheet } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useColors } from '@context/themeContext'
import { mcpConnectionsKey, useMcpConnections, useMcpPrefs } from '@hooks/useMcp'
import { useSubscription } from '@context/subscriptionContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { openInApp } from '@utils/inAppBrowser'
import { showAlert } from '@utils/keyboard'
import { formatShortDate, handlePlanError, legalUrl } from '@utils/plan'
import { font, radius, space } from '@theme/tokens'
import { disconnect, requestConnectCode } from '../services/mcpConnections'

/** "hace 2 h", from an ISO date */
function ago(iso, t) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  // The server keeps the last use to about 5 minutes
  if (minutes < 5) return t.ago.now
  if (minutes < 60) return t.ago.minutes(minutes)
  const hours = Math.round(minutes / 60)
  if (hours < 24) return t.ago.hours(hours)
  return t.ago.days(Math.round(hours / 24))
}

/** 9:41, from milliseconds */
const clock = (ms) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Read or read and record, in a small capsule
function ScopeTag({ write, t }) {
  const colors = useColors()
  return (
    <View style={{ paddingHorizontal: space.s, paddingVertical: 2, borderRadius: radius.capsule, backgroundColor: write ? colors.tintFill : colors.surfaceStrong }}>
      <Text variant="caption2" weight="bold" style={{ color: write ? colors.onTint : colors.secondaryLabel, letterSpacing: 0.3 }}>
        {write ? t.readWrite : t.read}
      </Text>
    </View>
  )
}

function ConnectionRow({ connection, busy, onDisconnect, t, lang }) {
  const colors = useColors()
  const meta = [t.connected(formatShortDate(connection.createdAt, lang)), connection.lastUsedAt ? t.lastUsed(ago(connection.lastUsedAt, t)) : t.neverUsed].join(' · ')
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
      {/* No client logos: a neutral mark with the name */}
      <IconBadge icon="bubble.left.and.text.bubble.right.fill" md="forum" color={colors.highlight} size={36} />
      <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
        <Text variant="body" weight="medium" numberOfLines={1}>
          {connection.name || t.otherClient}
        </Text>
        <ScopeTag write={connection.write} t={t} />
        <Text variant="footnote" color="secondaryLabel" numberOfLines={2}>
          {meta}
        </Text>
      </View>
      {busy ? (
        <ActivityIndicator color={colors.secondaryLabel} />
      ) : (
        <HapticPressable
          haptic="light"
          pressScale={0.95}
          hitSlop={8}
          onPress={onDisconnect}
          accessibilityRole="button"
          accessibilityLabel={`${t.disconnect} ${connection.name}`}
          style={{ paddingHorizontal: space.m, paddingVertical: 7, borderRadius: radius.capsule, borderWidth: 1, borderColor: colors.separator }}
        >
          <Text variant="footnote" weight="bold" color="danger">
            {t.disconnect}
          </Text>
        </HapticPressable>
      )}
    </View>
  )
}

function EmptyConnections({ t }) {
  const colors = useColors()
  return (
    <View style={{ alignItems: 'center', gap: space.s, paddingVertical: space.m }}>
      <IconBadge icon="link" md="link" color={colors.highlight} size={44} />
      <Text variant="headline" style={{ textAlign: 'center', marginTop: space.xs }}>
        {t.emptyTitle}
      </Text>
      <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center', paddingHorizontal: space.s }}>
        {t.emptyBody}
      </Text>
    </View>
  )
}

// The code, its countdown, copy, and "Pedir otro" once it ran out
function CodePanel({ t, onRequest, code, loading, needsPro }) {
  const colors = useColors()
  const [now, setNow] = useState(Date.now())
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef(null)
  const left = code ? new Date(code.expiresAt).getTime() - now : 0
  const expired = !!code && left <= 0

  useEffect(() => {
    if (!code || expired) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [code, expired])
  useEffect(() => {
    setNow(Date.now())
    setCopied(false)
  }, [code])
  useEffect(() => () => clearTimeout(copiedTimer.current), [])

  const copy = async () => {
    await Clipboard.setStringAsync(code.code)
    haptics.success()
    setCopied(true)
    clearTimeout(copiedTimer.current)
    copiedTimer.current = setTimeout(() => setCopied(false), 1600)
  }

  // 8 digits, read in two groups of 4
  const digits = code ? `${code.code.slice(0, 4)} ${code.code.slice(4)}` : ''
  return (
    <Panel label={t.code} gap={space.m}>
      {!code ? (
        <>
          <Text variant="subhead" color="secondaryLabel">
            {t.codeBody}
          </Text>
          <Button title={t.codeBtn} icon="number" iconMd="pin" loading={loading} onPress={onRequest} />
          {needsPro ? (
            <Text variant="caption" color="tertiaryLabel" style={{ textAlign: 'center' }}>
              {t.codePro}
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <View style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.s }}>
            <Text
              selectable
              numberOfLines={1}
              adjustsFontSizeToFit
              accessibilityLabel={t.codeA11y(code.code.split('').join(' '))}
              style={{
                ...font('600'),
                fontSize: 42,
                lineHeight: 50,
                letterSpacing: 4,
                fontVariant: ['tabular-nums'],
                color: expired ? colors.tertiaryLabel : colors.label,
                textDecorationLine: expired ? 'line-through' : 'none',
              }}
            >
              {digits}
            </Text>
            <Text variant="footnote" color={expired ? 'danger' : 'secondaryLabel'} accessibilityLiveRegion="polite" style={{ fontVariant: ['tabular-nums'] }}>
              {expired ? t.codeExpired : t.codeExpires(clock(left))}
            </Text>
          </View>
          {expired ? (
            <Button title={t.codeAgain} icon="arrow.clockwise" iconMd="refresh" loading={loading} onPress={onRequest} />
          ) : (
            <Button
              title={copied ? t.copied : t.copy}
              variant="glass"
              icon={copied ? 'checkmark' : 'doc.on.doc'}
              iconMd={copied ? 'check' : 'content_copy'}
              haptic="none"
              onPress={copy}
            />
          )}
          {expired ? null : (
            <Text variant="caption" color="tertiaryLabel" style={{ textAlign: 'center' }}>
              {t.codeHint}
            </Text>
          )}
        </>
      )}
    </Panel>
  )
}

/**
 * Ajustes > Conexiones: the account's Claude and ChatGPT connections (each one can be
 * disconnected), the code that authorizes one without a password, and the way to the steps on
 * expensia.org/connect. Reached through useOpenConnections (a saved account first). Without Pro
 * the list and Desconectar work; only the code asks for Pro.
 * Behind MCP_ENABLED.
 */
export default function ConnectionsScreen() {
  const colors = useColors()
  const t = useTranslation().connections
  const lang = useLanguage() === 'en' ? 'en' : 'es'
  const qc = useQueryClient()
  const { backendUser } = useAuth()
  const key = mcpConnectionsKey(backendUser?.id)
  const { data: connections, isPending, isError, error, refetch } = useMcpConnections()
  const { privacyAccepted, acceptPrivacy } = useMcpPrefs()
  const { gate, needsPro } = useSubscription()
  const [busyId, setBusyId] = useState(null)
  const [code, setCode] = useState(null)
  const [codeLoading, setCodeLoading] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  // Opened from Resumen, the chat or a link, it is the sheet's first screen: no back button, so a
  // close one. Ajustes says it opened it (the stack's own state isn't settled on the first render).
  const { from } = useLocalSearchParams()
  const first = from !== 'settings'

  // The server refused the list for the plan or the account: its sheet
  useEffect(() => {
    if (error) handlePlanError(error, lang, 'mcp')
  }, [error])

  const confirmDisconnect = (c) => {
    const name = c.name || t.otherClient
    showAlert(t.disconnectTitle(name), t.disconnectBody(name), [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.disconnect,
        style: 'destructive',
        onPress: async () => {
          setBusyId(c.id)
          try {
            await disconnect(c.id)
            qc.setQueryData(key, (old) => (old ?? []).filter((x) => x.id !== c.id))
            haptics.success()
          } catch (e) {
            if (!handlePlanError(e, lang, 'mcp')) {
              haptics.error()
              showAlert(t.errorTitle, t.disconnectError)
            }
          } finally {
            setBusyId(null)
          }
        },
      },
    ])
  }

  const fetchCode = async () => {
    setCodeLoading(true)
    try {
      setCode(await requestConnectCode())
      haptics.success()
    } catch (e) {
      if (handlePlanError(e, lang, 'mcp')) return
      haptics.error()
      showAlert(t.errorTitle, e?.status === 429 ? t.rateLimited(e.retryAfter ? Math.max(1, Math.ceil(e.retryAfter / 60)) : null) : t.codeError)
    } finally {
      setCodeLoading(false)
    }
  }

  // The notice comes before the first code, once (Apple 5.1.2(i): data shared with a third party)
  // Only the code is Pro: without it, the Pro sheet (with nothing accepted yet)
  const askCode = () => {
    if (gate('mcp')) return
    if (privacyAccepted) void fetchCode()
    else setPrivacyOpen(true)
  }

  return (
    <Screen>
      <Stack.Screen.Title>{t.title}</Stack.Screen.Title>
      {first ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="xmark" accessibilityLabel={t.close} onPress={() => router.back()} />
        </Stack.Toolbar>
      ) : null}

      <Text variant="subhead" color="secondaryLabel" style={{ marginTop: -space.s }}>
        {t.intro}
      </Text>

      <Panel label={t.yours} gap={0}>
        {isPending ? (
          <View style={{ paddingVertical: space.xl }}>
            <ActivityIndicator color={colors.secondaryLabel} />
          </View>
        ) : isError ? (
          <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
            <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>
              {t.loadError}
            </Text>
            <Button title={t.retry} variant="glass" size="s" fullWidth={false} onPress={() => refetch()} />
          </View>
        ) : connections.length === 0 ? (
          <EmptyConnections t={t} />
        ) : (
          connections.map((c, i) => (
            <View key={c.id}>
              {i > 0 ? <Separator inset={48} /> : null}
              <ConnectionRow connection={c} busy={busyId === c.id} onDisconnect={() => confirmDisconnect(c)} t={t} lang={lang} />
            </View>
          ))
        )}
      </Panel>

      <CodePanel t={t} code={code} loading={codeLoading} onRequest={askCode} needsPro={needsPro} />

      <Panel gap={0} padding={space.l}>
        <ListRow
          leading={<IconBadge icon="safari.fill" md="open_in_browser" color={colors.highlight} size={32} />}
          title={t.howTo}
          subtitle={t.howToSub}
          chevron
          onPress={() => openInApp(legalUrl('connect', lang), { tint: colors.tint })}
        />
      </Panel>

      <Text variant="caption" color="tertiaryLabel" style={{ paddingHorizontal: space.s }}>
        {t.footer}
      </Text>

      <Sheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title={t.privacyTitle} scrollable={false}>
        <View style={{ gap: space.l, paddingBottom: space.l }}>
          <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'flex-start' }}>
            <IconBadge icon="hand.raised.fill" md="pan_tool" color={colors.highlight} size={40} />
            <Text variant="body" style={{ flex: 1 }}>
              {t.privacyBody}
            </Text>
          </View>
          <Text variant="footnote" color="secondaryLabel">
            {t.privacyMore}
          </Text>
          <View style={{ gap: space.s }}>
            <Button
              title={t.privacyAccept}
              onPress={() => {
                acceptPrivacy()
                setPrivacyOpen(false)
                void fetchCode()
              }}
            />
            <Button title={t.privacyCancel} variant="plain" onPress={() => setPrivacyOpen(false)} />
          </View>
        </View>
      </Sheet>
    </Screen>
  )
}
