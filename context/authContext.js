import React, { createContext, useContext, useState, useEffect } from 'react'
import { AppState } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import * as authService from '../services/authService'
import * as apiService from '../services/apiService'
import { login as apiLogin } from '../services/apiService'
import { initialSync, pullFromBackend } from '../services/syncService'
import Toast from 'react-native-toast-message'
import { es, en } from '../utils/languages'

const AuthContext = createContext(null)

export function AuthContextProvider({ children }) {
  const qc = useQueryClient()
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [backendUser, setBackendUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function restoreSession() {
      let loggedIn = false
      try {
        loggedIn = await authService.isLoggedIn()
        if (loggedIn) {
          const user = await authService.getBackendUser()
          setBackendUser(user)
          setIsLoggedIn(true)
        }
      } catch (e) {
        // The app waits on this before showing anything, so a keychain error or a corrupted stored
        // user must not leave it stuck on the splash: carry on as logged out, and drop whatever was
        // stored so the API layer doesn't keep using tokens the UI no longer shows as a session.
        console.error('restoreSession', e)
        if (loggedIn) await authService.clearAuth().catch(() => {})
        loggedIn = false
      } finally {
        setLoading(false)
      }
      if (!loggedIn) return
      // Pull backend → SQLite on every cold start so Device B sees changes from Device A.
      // Runs after the UI is up so a slow network never holds the splash screen.
      const ok = await pullFromBackend().catch(() => false)
      if (ok) qc.invalidateQueries()
    }
    restoreSession()
  }, [])

  // The backend rejected the refresh token: reflect the logout in the UI right away
  useEffect(() => {
    return authService.onSessionEnded(() => {
      setIsLoggedIn(false)
      setBackendUser(null)
    })
  }, [])

  // Pull backend → SQLite whenever the app comes back to the foreground (logged-in only)
  useEffect(() => {
    if (!isLoggedIn) return
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active') {
        const ok = await pullFromBackend()
        if (ok) qc.invalidateQueries()
      }
    })
    return () => sub.remove()
  }, [isLoggedIn])

  async function login(email, password) {
    const { user, accessToken, refreshToken } = await apiLogin(email, password)
    await authService.saveTokens(accessToken, refreshToken)
    await authService.saveBackendUser(user)
    setBackendUser(user)
    setIsLoggedIn(true)

    // Pull backend → SQLite, then push any local-only data
    const synced = await initialSync()
    // Force all queries to refetch from SQLite so the UI shows the pulled data
    qc.invalidateQueries()
    const t = (user?.language === 'en' ? en : es).toast
    if (synced) {
      Toast.show({ type: 'success', text1: t.loginSuccessTitle, text2: t.loginSyncedSub })
    } else {
      Toast.show({ type: 'info', text1: t.loginSuccessTitle, text2: t.loginOfflineSub })
    }
  }

  async function logout() {
    await authService.clearAuth()
    setIsLoggedIn(false)
    setBackendUser(null)
    qc.invalidateQueries()
  }

  return (
    <AuthContext.Provider value={{ isLoggedIn, backendUser, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
