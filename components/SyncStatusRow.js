import React, { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import Text from './Text'
import HapticPressable from './ui/HapticPressable'
import Icon from './ui/Icon'
import { syncIconProps } from './SyncStatusIcon'
import { useAuth } from '../context/authContext'
import { useSubscription } from '../context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { retryItem } from '../services/syncService'

/**
 * Where an existing row stands with the cloud, on its own screen: "in the cloud", or
 * "waiting" / "could not upload" with a Retry button. Shown only while logged in. The result
 * is said in the row itself: a toast would sit behind the modal this screen opens in.
 * @param {{ entity: 'transaction'|'account'|'customCategory', localId: string, syncStatus: string }} props
 */
export default function SyncStatusRow({ entity, localId, syncStatus }) {
  const colors = useColors()
  const { isLoggedIn } = useAuth()
  // Uploads need Pro when plans are enforced: Retry opens what Pro's backup does instead
  const { gate, syncPaused } = useSubscription()
  const qc = useQueryClient()
  const strings = useTranslation()
  const t = strings.transactionScreen
  const [retrying, setRetrying] = useState(false)
  const [stillFailing, setStillFailing] = useState(false)

  if (!isLoggedIn || !syncStatus) return null

  const synced = syncStatus === 'synced'
  const failed = syncStatus === 'failed'
  // Sync paused for the plan: saved here, and the button leads to what Pro's backup does
  const paused = syncPaused && !synced && !failed
  const { name, md, color } = syncIconProps(syncStatus, colors, syncPaused)
  const label = synced ? t.syncSynced : paused ? t.syncPaused : stillFailing ? t.syncStillFailing : failed ? t.syncFailed : t.syncPending

  const retry = async () => {
    if (gate('sync')) return
    setRetrying(true)
    setStillFailing(false)
    try {
      setStillFailing(!(await retryItem(entity, localId)))
    } catch {
      setStillFailing(true)
    } finally {
      setRetrying(false)
      qc.invalidateQueries()
    }
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 }}>
      {retrying
        ? <ActivityIndicator size="small" color={colors.secondaryLabel} />
        : <Icon name={name} md={md} size={18} color={synced ? colors.secondaryLabel : color} />}
      <Text variant="footnote" color={(failed || stillFailing) && !retrying ? 'danger' : 'secondaryLabel'} style={{ flex: 1 }}>
        {retrying ? t.syncRetrying : label}
      </Text>
      {!synced && !retrying ? (
        <HapticPressable
          haptic="light"
          pressScale={0.95}
          onPress={retry}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={paused ? t.syncSeePro : t.syncRetry}
          style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.surfaceStrong }}
        >
          <Text variant="footnote" weight="semibold" color="tint">{paused ? t.syncSeePro : t.syncRetry}</Text>
        </HapticPressable>
      ) : null}
    </View>
  )
}
