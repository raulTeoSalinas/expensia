import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import BarTitle from '@components/BarTitle'
import { useQueryClient } from '@tanstack/react-query'
import Text from '@components/Text'
import { Button, HapticPressable, Icon, IconBadge, Panel, Screen, Separator, Sheet } from '@components/ui'
import { BrandLogo, hasBrandLogo } from '@components/McpBrandLogos'
import { useAuth } from '@context/authContext'
import { useColors } from '@context/themeContext'
import { mcpConnectionsKey, useMcpConnections, useMcpPrefs } from '@hooks/useMcp'
import { useSubscription } from '@context/subscriptionContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { openInApp } from '@utils/inAppBrowser'
import { showAlert } from '@utils/keyboard'
import { formatShortDate, handlePlanError, legalUrl } from '@utils/plan'
import { radius, space } from '@theme/tokens'
import { disconnect } from '../services/mcpConnections'
import { useToolbarIcon } from '@utils/toolbarIcon'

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
  // Claude and ChatGPT show their logo in place of the name. Any other client (Cursor, Gemini...)
  // gets a neutral mark before its name, as plain text, the way a logo has its mark: every row
  // lines up. A long name takes two lines rather than being cut.
  const logo = hasBrandLogo(connection.client)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
      <View style={{ flex: 1, gap: 6, alignItems: 'flex-start' }}>
        {logo ? (
          <BrandLogo client={connection.client} size={18} flush style={{ marginBottom: 2 }} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="bubble.left.and.text.bubble.right.fill" md="forum" size={18} color={colors.highlight} />
            <Text variant="body" weight="medium" numberOfLines={2} style={{ flexShrink: 1 }}>
              {connection.name || t.otherClient}
            </Text>
          </View>
        )}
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
          accessibilityLabel={`${t.disconnect} ${connection.name || t.otherClient}`}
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

/**
 * Ajustes > Conexiones: the account's Claude and ChatGPT connections (each one can be
 * disconnected) and the way to the steps on expensia.org/connect. A connection is made in Claude
 * or ChatGPT, through the standard OAuth on expensia.org/authorize (Apple, Google or email), not
 * here. Reached through useOpenConnections (a saved account first). Without Pro the list and
 * Desconectar work; only "Cómo conectar" asks for Pro. Behind MCP_ENABLED.
 */
export default function ConnectionsScreen() {
  const tbIcon = useToolbarIcon()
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

  const openGuide = () => openInApp(legalUrl('connect', lang), { tint: colors.tint })

  // Connecting is Pro: without it, the Pro sheet (with nothing accepted yet). Then, the first time,
  // the notice (Apple 5.1.2(i): data shared with a third party), remembered once accepted.
  const howToConnect = () => {
    if (gate('mcp')) return
    if (privacyAccepted) void openGuide()
    else setPrivacyOpen(true)
  }

  return (
    <Screen>
      <BarTitle>{t.title}</BarTitle>
      {first ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon={tbIcon('xmark', 'close')} accessibilityLabel={t.close} onPress={() => router.back()} />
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
              {i > 0 ? <Separator /> : null}
              <ConnectionRow connection={c} busy={busyId === c.id} onDisconnect={() => confirmDisconnect(c)} t={t} lang={lang} />
            </View>
          ))
        )}
      </Panel>

      <Panel label={t.connect} gap={space.m}>
        <Text variant="subhead" color="secondaryLabel">
          {t.connectBody}
        </Text>
        <Button title={t.howTo} icon="safari.fill" iconMd="open_in_browser" onPress={howToConnect} />
        {needsPro ? (
          <Text variant="caption" color="tertiaryLabel" style={{ textAlign: 'center' }}>
            {t.connectPro}
          </Text>
        ) : null}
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
                void openGuide()
              }}
            />
            <Button title={t.privacyCancel} variant="plain" onPress={() => setPrivacyOpen(false)} />
          </View>
        </View>
      </Sheet>
    </Screen>
  )
}
