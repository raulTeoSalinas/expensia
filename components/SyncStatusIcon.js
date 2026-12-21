import React from 'react'
import { ActivityIndicator } from 'react-native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useAuth } from '../context/authContext'
import { useColors } from '@context/themeContext'

export default function SyncStatusIcon({ syncStatus, size = 12, tintColor }) {
  const colors = useColors()
  const { isLoggedIn } = useAuth()

  if (!isLoggedIn) return null
  if (syncStatus === 'synced' || syncStatus === 'local') return null

  const pendingColor = tintColor ?? colors.syncPending

  if (syncStatus === 'pending') {
    return <ActivityIndicator size={size} color={pendingColor} />
  }

  if (syncStatus === 'failed') {
    return <MaterialCommunityIcons name="alert-circle" size={size + 2} color={colors.danger} />
  }

  return null
}
