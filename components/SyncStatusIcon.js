import React from 'react'
import { View } from 'react-native'
import Icon from './ui/Icon'
import { useAuth } from '../context/authContext'
import { useSubscription } from '../context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'

// Cloud state of one row while logged in.
// While sync is paused for the plan, a row waiting to go up isn't a problem: a quiet pause sign.
export function syncIconProps(syncStatus, colors, paused = false) {
  if (paused && syncStatus !== 'synced' && syncStatus !== 'failed') return { name: 'pause.circle', md: 'pause_circle', color: colors.tertiaryLabel }
  if (syncStatus === 'synced') return { name: 'checkmark.icloud', md: 'cloud_done', color: colors.tertiaryLabel }
  if (syncStatus === 'failed') return { name: 'exclamationmark.icloud', md: 'sync_problem', color: colors.danger }
  return { name: 'icloud.and.arrow.up', md: 'cloud_upload', color: colors.danger }
}

/**
 * A cloud when the server has the row, an upload cloud while it waits, a red cloud when the
 * server rejected it. Only an indicator: the retry lives on the transaction's screen
 * (SyncStatusRow). Synced rows show nothing unless `showSynced`.
 * @param {{ syncStatus: string, size?: number, showSynced?: boolean }} props
 */
export default function SyncStatusIcon({ syncStatus, size = 12, showSynced = false }) {
  const colors = useColors()
  const { isLoggedIn } = useAuth()
  const { syncPaused } = useSubscription()
  const t = useTranslation().transactionCard

  if (!isLoggedIn || !syncStatus) return null
  if (syncStatus === 'synced' && !showSynced) return null

  const paused = syncPaused && syncStatus !== 'synced' && syncStatus !== 'failed'
  const { name, md, color } = syncIconProps(syncStatus, colors, syncPaused)
  const label = syncStatus === 'synced' ? t.syncSynced : syncStatus === 'failed' ? t.syncFailed : paused ? t.syncPaused : t.syncPending
  return (
    <View accessible accessibilityLabel={label}>
      <Icon name={name} md={md} size={size + 2} color={color} />
    </View>
  )
}
