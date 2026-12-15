import { useCallback, useEffect, useMemo, useState } from 'react'
import apiClient, { setAccessToken } from '../api/client'
import AuthContext from './authContext'
let sessionRestorePromise = null

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [company, setCompany] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    function restoreSession() {
      sessionRestorePromise ||= (async () => {
        const refreshResponse = await apiClient.post('/auth/refresh')
        const accessToken = refreshResponse.data?.data?.accessToken
        if (!accessToken) {
          return null
        }
        setAccessToken(accessToken)
        const profileResponse = await apiClient.get('/auth/me')
        return profileResponse.data.data
      })().finally(() => {
        sessionRestorePromise = null
      })

      sessionRestorePromise.then((profile) => {
        if (active && profile) {
          setUser(profile.user)
          setCompany(profile.company)
        }
      }).catch((error) => {
        setAccessToken(null)
        if (error.response && ![401, 403].includes(error.response.status)) {
          console.error('Could not restore the authentication session:', error)
        } else if (!error.response) {
          console.error('Could not reach the authentication service:', error)
        }
      }).finally(() => {
        if (active) setLoading(false)
      })
    }

    function handleSessionExpired() {
      setAccessToken(null)
      setUser(null)
      setCompany(null)
    }

    window.addEventListener('auth:expired', handleSessionExpired)
    restoreSession()

    return () => {
      active = false
      window.removeEventListener('auth:expired', handleSessionExpired)
    }
  }, [])

  const refreshProfile = useCallback(async () => {
    const profileResponse = await apiClient.get('/auth/me')
    const profile = profileResponse.data?.data
    if (profile) {
      setUser(profile.user)
      setCompany(profile.company)
    }
    return profile
  }, [])

  const signIn = useCallback(async (credentials) => {
    const response = await apiClient.post('/auth/login', credentials)
    const data = response.data.data
    if (data?.requiresTwoFactor) {
      return {
        requiresTwoFactor: true,
        challengeToken: data.challengeToken,
        user: data.user,
      }
    }
    const { user: authenticatedUser, company: authenticatedCompany, accessToken } = data
    setAccessToken(accessToken)
    setUser(authenticatedUser)
    setCompany(authenticatedCompany)
    return authenticatedUser
  }, [])

  const verifyTwoFactorLogin = useCallback(async ({ challengeToken, code, recoveryCode }) => {
    const response = await apiClient.post('/auth/2fa/verify-login', {
      challengeToken,
      ...(code ? { code } : {}),
      ...(recoveryCode ? { recoveryCode } : {}),
    })
    const { user: authenticatedUser, company: authenticatedCompany, accessToken } = response.data.data
    setAccessToken(accessToken)
    setUser(authenticatedUser)
    setCompany(authenticatedCompany)
    return authenticatedUser
  }, [])

  const signUp = useCallback(async (registration) => {
    const response = await apiClient.post('/auth/register', registration)
    const { user: authenticatedUser, company: authenticatedCompany, accessToken } = response.data.data
    setAccessToken(accessToken)
    setUser(authenticatedUser)
    setCompany(authenticatedCompany)
    return authenticatedUser
  }, [])

  const signOut = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout')
    } finally {
      setAccessToken(null)
      setUser(null)
      setCompany(null)
    }
  }, [])

  const value = useMemo(() => ({
    user,
    company,
    loading,
    signIn,
    verifyTwoFactorLogin,
    refreshProfile,
    signUp,
    signOut,
  }), [user, company, loading, signIn, verifyTwoFactorLogin, refreshProfile, signUp, signOut])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
