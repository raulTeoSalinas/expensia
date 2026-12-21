import React, { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import Toast from 'react-native-toast-message'
import HapticPressable from './ui/HapticPressable'
import Icon from './ui/Icon'
import { useAuth } from '../context/authContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { retryItem } from '../services/syncService'

/**
 * Cloud state of one row while logged in: a cloud when the server has it, an upload cloud
 * while it waits, a red cloud when the server rejected it. With `entity` and `localId`,
 * tapping a row that is not in the cloud yet sends it again.
 * @param {{ syncStatus: string, size?: number, tintColor?: string, entity?: 'transaction'|'account'|'customCategory', localId?: string, showSynced?: boolean }} props
 */
export default function SyncStatusIcon({ syncStatus, size = 12, tintColor, entity, localId, showSynced = false }) {
  const colors = useColors()
  const { isLoggedIn } = useAuth()
  const qc = useQueryClient()
  const t = useTranslation()
  const [retrying, setRetrying] = useState(false)

  if (!isLoggedIn || !syncStatus) return null

  if (syncStatus === 'synced') {
    if (!showSynced) return null
    return (
      <Icon
        name="checkmark.icloud"
        md="cloud_done"
        size={size + 2}
        color={tintColor ?? colors.tertiaryLabel}
        accessibilityLabel={t.transactionCard.syncSynced}
      />
    )
  }

  const failed = syncStatus === 'failed'
  const icon = failed
    ? <Icon name="exclamationmark.icloud" md="sync_problem" size={size + 2} color={colors.danger} />
    : <Icon name="icloud.and.arrow.up" md="cloud_upload" size={size + 2} color={tintColor ?? colors.syncPending} />

  if (retrying) return <ActivityIndicator size="small" color={colors.syncPending} style={{ height: size + 2 }} />
  if (!entity || !localId) return <View accessibilityLabel={failed ? t.transactionCard.syncFailed : t.transactionCard.syncPending}>{icon}</View>

  const retry = async () => {
    setRetrying(true)
    try {
      const ok = await retryItem(entity, localId)
      Toast.show(ok
        ? { type: 'success', text1: t.toast.retrySyncedTitle }
        : { type: 'error', text1: t.toast.retryFailedTitle, text2: t.toast.retryFailedSub })
    } catch {
      Toast.show({ type: 'error', text1: t.toast.retryFailedTitle, text2: t.toast.retryFailedSub })
    } finally {
      setRetrying(false)
      qc.invalidateQueries()
    }
  }

  return (
    <HapticPressable
      haptic="light"
      pressScale={0.85}
      onPress={retry}
      hitSlop={14}
      accessibilityRole="button"
      accessibilityLabel={failed ? t.transactionCard.syncFailed : t.transactionCard.syncPending}
    >
      {icon}
    </HapticPressable>
  )
}
