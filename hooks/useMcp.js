import { useCallback } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { openAccountSheet } from '@utils/plan'
import { MCP_ENABLED } from '../constants/features'
import { listConnections, MCP_CONNECTIONS_QUERY } from '../services/mcpConnections'

// Expensia in Claude and ChatGPT, as the app shows it: the connections, the way to Conexiones and
// what this phone remembers about it. Nothing here runs with MCP_ENABLED off.

// What this phone remembers (never synced)
const PRIVACY_KEY = 'mcp.privacyAccepted.v2' // '1': the notice before the first "Cómo conectar" was accepted
const CARD_KEY = 'mcp.newCardClosed.v1' // '1': the "Nuevo" card was closed (or used), for good
const CREDITS_KEY = 'mcp.creditsNotice.v1' // the credits cycle (its resetsAt) whose notice is done
const PREFS_QUERY = ['mcpPrefs']

async function readPrefs() {
  const [[, privacy], [, card], [, credits]] = await AsyncStorage.multiGet([PRIVACY_KEY, CARD_KEY, CREDITS_KEY]).catch(() => [[], [], []])
  return { privacyAccepted: privacy === '1', cardClosed: card === '1', creditsCycleDone: credits ?? null }
}

/** { privacyAccepted, cardClosed, creditsCycleDone, acceptPrivacy, closeCard, finishCreditsNotice } */
export function useMcpPrefs() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: PREFS_QUERY, queryFn: readPrefs, staleTime: Infinity, enabled: MCP_ENABLED })
  const set = useCallback(
    (key, value, patch) => {
      qc.setQueryData(PREFS_QUERY, (old) => ({ ...(old ?? {}), ...patch }))
      void AsyncStorage.setItem(key, value).catch(() => {})
    },
    [qc]
  )
  return {
    ready: !!data,
    privacyAccepted: !!data?.privacyAccepted,
    cardClosed: !!data?.cardClosed,
    creditsCycleDone: data?.creditsCycleDone ?? null,
    acceptPrivacy: () => set(PRIVACY_KEY, '1', { privacyAccepted: true }),
    closeCard: () => set(CARD_KEY, '1', { cardClosed: true }),
    finishCreditsNotice: (cycle) => set(CREDITS_KEY, String(cycle), { creditsCycleDone: String(cycle) }),
  }
}

/**
 * Whether this account may ask for its connections now: a saved account (not an invisible one).
 * Pro or not: seeing and cutting a connection is never behind the paywall; connecting is.
 */
export function useCanUseMcp() {
  const { isLoggedIn } = useAuth()
  const { isGuest } = useSubscription()
  return MCP_ENABLED && isLoggedIn && !isGuest
}

export const mcpConnectionsKey = (userId) => [MCP_CONNECTIONS_QUERY, userId ?? null]

/** The account's connections (react-query), only when it may have them */
export function useMcpConnections() {
  const { backendUser } = useAuth()
  const enabled = useCanUseMcp()
  return useQuery({ queryKey: mcpConnectionsKey(backendUser?.id), queryFn: listConnections, enabled, staleTime: 60 * 1000 })
}

/** Whether the account already has a connection: the card and the notice stop inviting then */
export function useHasMcpConnection() {
  const { data } = useMcpConnections()
  return (data?.length ?? 0) > 0
}

/**
 * Opens Conexiones, or "Crea tu cuenta" first without a saved account: the connections live on
 * one. Without Pro it opens all the same (the list and Desconectar are free; "Cómo conectar" asks for
 * Pro). With `sell` (the "Nuevo" card and the credits notice, which invite to connect) the Pro
 * sheet comes first, through gate('mcp') as for chat and backup. `fromSettings`: opened from its
 * row in Ajustes.
 */
export function useOpenConnections({ sell = false, fromSettings = false } = {}) {
  const { gate, isGuest } = useSubscription()
  const { isLoggedIn } = useAuth()
  return useCallback(() => {
    if (sell && gate('mcp')) return
    if (!isLoggedIn || isGuest) {
      openAccountSheet('mcp')
      return
    }
    // From Ajustes it has a back button; from anywhere else it is the sheet's first screen and
    // gets a close button instead
    router.push(fromSettings ? { pathname: '/settings/connections', params: { from: 'settings' } } : '/settings/connections')
  }, [sell, fromSettings, gate, isLoggedIn, isGuest])
}
