//client js file
import axios from 'axios'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1'
let accessToken = null
let refreshPromise = null

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  withCredentials: true,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
})

export function setAccessToken(token) {
  accessToken = token
}

export { API_BASE_URL }

apiClient.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`
  }
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const requestUrl = originalRequest?.url || ''
    const isAuthEndpoint = /\/auth\/(login|register|refresh|logout)$/.test(requestUrl)

    if (error.response?.status !== 401 || !originalRequest || originalRequest._retry || isAuthEndpoint) {
      return Promise.reject(error)
    }

    originalRequest._retry = true
    try {
      refreshPromise ||= axios.post(`${API_BASE_URL.replace(/\/$/, '')}/auth/refresh`, null, {
        withCredentials: true,
        timeout: 10000,
      }).then((response) => {
        setAccessToken(response.data.data.accessToken)
        return response.data.data.accessToken
      }).finally(() => {
        refreshPromise = null
      })

      const newAccessToken = await refreshPromise
      originalRequest.headers.Authorization = `Bearer ${newAccessToken}`
      return apiClient(originalRequest)
    } catch (refreshError) {
      setAccessToken(null)
      window.dispatchEvent(new Event('auth:expired'))
      return Promise.reject(refreshError)
    }
  },
)

export default apiClient
