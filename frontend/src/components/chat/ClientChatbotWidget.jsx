import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check, CheckCheck, ChevronRight, Mic, MicOff,
  RotateCcw, Send, Users, Volume2, VolumeX, X, Sparkles, Building, MapPin, ShieldCheck,
  Navigation, Lock, AlertCircle, Loader2,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import apiClient from '../../api/client'
import brandLogo from '../../assets/PNG (1).png'
import gitakshmiGIcon from '../../assets/gitakshmi-g-icon.png'
import { validatePhoneNumber } from '../../utils/phoneValidator'
import './ClientChatbotWidget.css'

function readStoredCompletion(storageKey) {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && parsed.submitted ? parsed : null
  } catch {
    return null
  }
}

/**
 * Official Gitakshmi 'g' Monogram Circular Avatar
 * Renders the crisp Gitakshmi 'g' icon centered inside a clean white circle
 */
export function GitakshmiAvatarIcon({ size = 36 }) {
  const imgSize = Math.max(16, Math.round(size * 0.58))
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: '#ffffff',
        border: '1.5px solid #bfdbfe',
        boxShadow: '0 2px 6px rgba(9, 46, 160, 0.14)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'hidden',
      }}
      aria-label="Gitakshmi Avatar"
    >
      <img
        src={gitakshmiGIcon}
        alt="Gitakshmi G"
        width={imgSize}
        height={imgSize}
        style={{
          width: imgSize,
          height: imgSize,
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  )
}

/**
 * Calculates time greeting & clock strictly adhering to Indian Standard Time (IST - Asia/Kolkata, UTC+5:30)
 */
function getIndianTimeInfo() {
  const now = new Date()
  const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
  const istHour = istDate.getHours()
  const timeStr = istDate.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
  let greeting = 'Good evening'
  if (istHour >= 4 && istHour < 12) {
    greeting = 'Good morning'
  } else if (istHour >= 12 && istHour < 17) {
    greeting = 'Good afternoon'
  }
  return {
    greeting,
    timeStr: `${timeStr} IST`,
    dateStr: istDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    hour: istHour,
  }
}

export default function ClientChatbotWidget({ isStandalone = false }) {
  const [searchParams] = useSearchParams()

  // URL Tracking parameters from Email / WhatsApp button click
  const paramName = searchParams.get('name') || ''
  const paramEmail = searchParams.get('email') || ''
  const paramPhone = searchParams.get('phone') || ''
  const paramTmpl = searchParams.get('tmpl') || searchParams.get('template') || ''
  const paramCompany = searchParams.get('company') || ''
  const paramGroup = searchParams.get('group') || searchParams.get('groupId') || ''
  const paramCompanyId = searchParams.get('companyId') || ''
  const trackingToken = searchParams.get('t') || searchParams.get('token') || ''
  const completionStorageKey = `gita_chat_completed_${paramCompanyId || 'default'}`

  const [completedSubmission, setCompletedSubmission] = useState(() =>
    readStoredCompletion(`gita_chat_completed_${searchParams.get('companyId') || 'default'}`)
  )

  // UI States
  const [isOpen, setIsOpen] = useState(isStandalone)
  const [showTeaser, setShowTeaser] = useState(!isStandalone)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [unreadCount, setUnreadCount] = useState(1)
  const [istInfo, setIstInfo] = useState(getIndianTimeInfo())
  const [groupValidation, setGroupValidation] = useState(null)

  // Keep IST clock live
  useEffect(() => {
    const timer = setInterval(() => {
      setIstInfo(getIndianTimeInfo())
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // Validate Contact Group from URL / Tracking Token / Contact Lookup
  const validateGroupSource = useCallback(async ({ emailVal = '', phoneVal = '' } = {}) => {
    try {
      const res = await apiClient.post('/widget/validate-group', {
        companyId: paramCompanyId || undefined,
        group: paramGroup,
        email: emailVal || paramEmail,
        phone: phoneVal || paramPhone,
        trackingToken,
      })
      if (res.data?.data?.groupValidation) {
        setGroupValidation(res.data.data.groupValidation)
      }
    } catch {
      // Non-fatal fallback
    }
  }, [paramCompanyId, paramGroup, paramEmail, paramPhone, trackingToken])

  useEffect(() => {
    apiClient.get('/widget/config', {
      params: {
        companyId: paramCompanyId || undefined,
        templateName: paramTmpl || undefined,
        group: paramGroup || undefined,
        email: paramEmail || undefined,
        phone: paramPhone || undefined,
        t: trackingToken || undefined,
      },
    }).then((res) => {
      if (res.data?.data?.groupValidation) {
        setGroupValidation(res.data.data.groupValidation)
      }
    }).catch(() => {})
  }, [paramCompanyId, paramTmpl, paramGroup, paramEmail, paramPhone, trackingToken])

  useEffect(() => {
    if (!trackingToken || typeof window === 'undefined') return undefined
    try {
      window.sessionStorage.setItem('gitakshmi_track_t', trackingToken)
    } catch {}
    const onLeave = () => {
      const durationSec = Math.max(1, Math.round((Date.now() - chatEnteredAtRef.current) / 1000))
      const payload = JSON.stringify({
        trackingToken,
        eventType: 'PAGE_VIEW',
        actionLabel: `Left Chatbot (${durationSec}s)`,
        templateName: paramTmpl || '',
        pageUrl: `${window.location.pathname}${window.location.search}`,
        pageTitle: document.title || 'Gyanvi Chatbot',
        durationSec,
      })
      const base = (apiClient.defaults?.baseURL || '/api/v1').replace(/\/v1\/?$/, '/public')
      if (navigator.sendBeacon) {
        navigator.sendBeacon(`${base}/widget/track-action`, new Blob([payload], { type: 'application/json' }))
      }
    }
    window.addEventListener('pagehide', onLeave)
    return () => window.removeEventListener('pagehide', onLeave)
  }, [trackingToken, paramTmpl])

  // Chat Data States
  const [messages, setMessages] = useState([])
  const [inputValue, setInputValue] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDone, setIsDone] = useState(() => Boolean(completedSubmission?.submitted))
  const audioCtxRef = useRef(null)
  const chatWindowRef = useRef(null)
  const chatEnteredAtRef = useRef(Date.now())

  // Geolocation State (Mandatory before conversation starts)
  const [userLocation, setUserLocation] = useState(null)
  const [locationStatus, setLocationStatus] = useState('idle') // 'idle' | 'detecting' | 'detected' | 'denied' | 'unavailable' | 'timeout' | 'unsupported'
  const [locationErrorCode, setLocationErrorCode] = useState(null) // 1: DENIED, 2: UNAVAILABLE, 3: TIMEOUT, 'INSECURE', 'UNSUPPORTED'
  const [locationErrorDetail, setLocationErrorDetail] = useState('')
  const [permissionState, setPermissionState] = useState('prompt') // 'prompt' | 'granted' | 'denied'
  const hasStartedChatRef = useRef(false)
  const locationStatusRef = useRef('idle')
  const requestedOnOpenRef = useRef(false)
  const activeWatchIdRef = useRef(null)
  const watchTimeoutRef = useRef(null)

  useEffect(() => {
    locationStatusRef.current = locationStatus
  }, [locationStatus])

  const clearLocationWatch = useCallback(() => {
    if (watchTimeoutRef.current) {
      clearTimeout(watchTimeoutRef.current)
      watchTimeoutRef.current = null
    }
    if (activeWatchIdRef.current !== null && navigator.geolocation?.clearWatch) {
      navigator.geolocation.clearWatch(activeWatchIdRef.current)
      activeWatchIdRef.current = null
    }
  }, [])

  useEffect(() => () => clearLocationWatch(), [clearLocationWatch])

  // Lead Profile Accumulated in Chat
  const [leadName, setLeadName] = useState(paramName)
  const [leadEmail, setLeadEmail] = useState(paramEmail)
  const [leadPhone, setLeadPhone] = useState(paramPhone)
  const [leadInterest, setLeadInterest] = useState('')
  const [templateName, setTemplateName] = useState(paramTmpl)
  const [chatSessionId] = useState(() => {
    try {
      const existing = window.sessionStorage.getItem('gyanvi_chat_session_id')
      if (existing) return existing
      const created = `gchat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      window.sessionStorage.setItem('gyanvi_chat_session_id', created)
      return created
    } catch {
      return `gchat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    }
  })
  const checkpointSentRef = useRef(false)

  // Current Step: 'GREET' | 'ASK_NAME' | 'ASK_EMAIL' | 'ASK_PHONE' | 'ASK_INTEREST' | 'EXTRA_NOTE' | 'SUBMITTED'
  const [step, setStep] = useState(() => (completedSubmission?.submitted ? 'SUBMITTED' : 'GREET'))
  const [options, setOptions] = useState([])

  const messagesEndRef = useRef(null)

  // Unlock chat immediately with verified GPS coordinates, then enrich city/state in background
  const resolveCoordinates = useCallback((latitude, longitude) => {
    clearLocationWatch()
    const baseLoc = {
      latitude,
      longitude,
      city: 'GPS Verified',
      state: '',
      country: '',
      formatted: `${latitude.toFixed(4)}, ${longitude.toFixed(4)} (GPS Verified)`,
    }
    setUserLocation((prev) => (prev?.city && prev.city !== 'GPS Verified' ? { ...prev, latitude, longitude } : baseLoc))
    setLocationErrorCode(null)
    setLocationErrorDetail('')
    setLocationStatus('detected')
    setPermissionState('granted')

    // Non-blocking reverse geocoding with strict 4s timeout so slow/blocked Nominatim never stalls mobile
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null

    fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`,
      controller ? { signal: controller.signal } : undefined
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const addr = data?.address
        if (!addr) return

        const stripAdminSuffix = (val) => String(val || '').replace(/\s+(District|Taluka|Tehsil)$/i, '').trim()

        // Extract Area / Neighbourhood separately from City so both "Navrangpura" & "Ahmedabad" appear
        const areaRaw =
          addr.suburb ||
          addr.neighbourhood ||
          addr.quarter ||
          addr.residential ||
          addr.hamlet ||
          (!addr.city && (addr.city_district || addr.town || addr.village)
            ? (addr.city_district || addr.town || addr.village)
            : '') ||
          ''

        const cityRaw =
          addr.city ||
          stripAdminSuffix(addr.state_district) ||
          stripAdminSuffix(addr.county) ||
          addr.town ||
          addr.village ||
          addr.municipality ||
          ''

        const area = String(areaRaw || '').trim()
        const city =
          cityRaw && area && cityRaw.toLowerCase() === area.toLowerCase()
            ? stripAdminSuffix(addr.state_district) || stripAdminSuffix(addr.county) || ''
            : String(cityRaw || '').trim()
        const state = String(addr.state || '').trim()
        const country = String(addr.country || '').trim()

        const seen = new Set()
        const formattedParts = [area, city, state, country].filter((part) => {
          if (!part) return false
          const key = part.toLowerCase()
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })

        const formatted = formattedParts.join(', ')
        if (formatted) {
          setUserLocation({
            latitude,
            longitude,
            area,
            city: city || area || state || 'GPS Verified',
            state,
            country,
            formatted,
          })
        }
      })
      .catch(() => {
        // Keep GPS coordinates already set above
      })
      .finally(() => {
        if (timer) clearTimeout(timer)
      })
  }, [clearLocationWatch])

  // Request Mandatory Browser Geolocation (mobile-first: fast network/Wi-Fi lock first + watchPosition recovery)
  const requestLocation = useCallback(() => {
    clearLocationWatch()

    const hostname = typeof window !== 'undefined' ? window.location.hostname : ''
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1'
    if (typeof window !== 'undefined' && !window.isSecureContext && !isLocalHost) {
      setUserLocation(null)
      setLocationErrorCode('INSECURE')
      setLocationErrorDetail(`Current origin (${window.location.origin}) is HTTP. Mobile browsers require HTTPS for GPS.`)
      setLocationStatus('unsupported')
      return
    }

    if (!navigator.geolocation) {
      setUserLocation(null)
      setLocationErrorCode('UNSUPPORTED')
      setLocationErrorDetail('Geolocation API is not available in this browser.')
      setLocationStatus('unsupported')
      return
    }

    setLocationStatus('detecting')
    setLocationErrorCode(null)
    setLocationErrorDetail('')

    const handleGeoFailure = (err) => {
      clearLocationWatch()
      setUserLocation(null)
      const msg = String(err?.message || '').trim()
      setLocationErrorDetail(msg)

      if (msg.toLowerCase().includes('secure origin')) {
        setLocationErrorCode('INSECURE')
        setLocationStatus('unsupported')
        return
      }

      setLocationErrorCode(err?.code || 'DENIED')
      if (err?.code === 1) {
        setPermissionState('denied')
        setLocationStatus('denied')
      } else if (err?.code === 2) {
        setLocationStatus('unavailable')
      } else if (err?.code === 3) {
        setLocationStatus('timeout')
      } else {
        setLocationStatus('denied')
      }
    }

    // Step 1: Mobile-friendly fast location (uses Cell/Wi-Fi + OS Location instantly even indoors)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolveCoordinates(pos.coords.latitude, pos.coords.longitude)
        // Optional background refinement to precise GPS (never blocks chat)
        navigator.geolocation.getCurrentPosition(
          (precisePos) => {
            if (locationStatusRef.current === 'detected') {
              resolveCoordinates(precisePos.coords.latitude, precisePos.coords.longitude)
            }
          },
          () => {},
          { timeout: 8000, enableHighAccuracy: true, maximumAge: 60000 }
        )
      },
      (err) => {
        // Step 2: Android/iOS cold-start recovery — watchPosition wakes up mobile GPS provider when getCurrentPosition fails
        if (err?.code === 2 || err?.code === 3) {
          let settled = false
          const watchId = navigator.geolocation.watchPosition(
            (pos) => {
              if (settled) return
              settled = true
              resolveCoordinates(pos.coords.latitude, pos.coords.longitude)
            },
            (watchErr) => {
              if (settled) return
              if (watchErr?.code === 1) {
                settled = true
                handleGeoFailure(watchErr)
              }
            },
            { enableHighAccuracy: false, maximumAge: 300000 }
          )
          activeWatchIdRef.current = watchId
          watchTimeoutRef.current = setTimeout(() => {
            if (!settled) {
              settled = true
              handleGeoFailure(err)
            }
          }, 6500)
          return
        }
        handleGeoFailure(err)
      },
      { timeout: 10000, enableHighAccuracy: false, maximumAge: 300000 }
    )
  }, [clearLocationWatch, resolveCoordinates])

  // Trigger mandatory location request once when chatbot opens & keep permission state synced
  useEffect(() => {
    if (!isOpen || completedSubmission?.submitted) {
      requestedOnOpenRef.current = false
      return
    }

    if (!requestedOnOpenRef.current && locationStatusRef.current !== 'detected') {
      requestedOnOpenRef.current = true
      requestLocation()
    }

    let permObj = null
    let cancelled = false

    const handlePermissionChange = () => {
      if (!permObj || cancelled) return
      setPermissionState(permObj.state)
      if (permObj.state === 'granted' && locationStatusRef.current !== 'detected') {
        requestLocation()
      } else if (permObj.state === 'denied') {
        hasStartedChatRef.current = false
        setUserLocation(null)
        setLocationErrorCode(1)
        setLocationStatus('denied')
      }
    }

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (cancelled) return
          permObj = status
          setPermissionState(status.state)
          status.addEventListener?.('change', handlePermissionChange)
        })
        .catch(() => {})
    }

    const handleResumeCheck = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return
      const current = locationStatusRef.current
      if (current === 'denied' || current === 'unavailable' || current === 'timeout') {
        requestLocation()
      }
    }
    window.addEventListener('focus', handleResumeCheck)
    document.addEventListener('visibilitychange', handleResumeCheck)

    return () => {
      cancelled = true
      permObj?.removeEventListener?.('change', handlePermissionChange)
      window.removeEventListener('focus', handleResumeCheck)
      document.removeEventListener('visibilitychange', handleResumeCheck)
    }
  }, [isOpen, completedSubmission?.submitted, requestLocation])

  // Unlock Web Audio synchronously inside user tap/click so mobile iOS/Android chime plays reliably
  const unlockAudio = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return null
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return null
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx()
      }
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }
      const silentBuffer = ctx.createBuffer(1, 1, 22050)
      const source = ctx.createBufferSource()
      source.buffer = silentBuffer
      source.connect(ctx.destination)
      source.start(0)
      return ctx
    } catch {
      return null
    }
  }, [soundEnabled])

  // Web Audio Synthesizer Chime (Mobile + Desktop compatible)
  const playChime = useCallback(async () => {
    if (!soundEnabled || typeof window === 'undefined') return
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx()
      }
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      if (ctx.state !== 'running') return

      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(587.33, now) // D5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14) // A5
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.18, now + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.35)
    } catch {
      // Audio autoplay restriction fallback
    }
  }, [soundEnabled])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isTyping])

  // Sync mobile visualViewport height & offsetTop so type input bar stays pinned above virtual keyboard (iOS/Android)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined

    const root = document.documentElement
    const syncViewportMetrics = () => {
      if (window.innerWidth > 900) {
        root.style.removeProperty('--gita-mobile-vh')
        root.style.removeProperty('--gita-mobile-top')
        return
      }
      const vv = window.visualViewport
      const vh = vv ? Math.round(vv.height) : window.innerHeight
      const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0
      root.style.setProperty('--gita-mobile-vh', `${vh}px`)
      root.style.setProperty('--gita-mobile-top', `${top}px`)
    }

    syncViewportMetrics()
    window.addEventListener('resize', syncViewportMetrics)
    window.visualViewport?.addEventListener('resize', syncViewportMetrics)
    window.visualViewport?.addEventListener('scroll', syncViewportMetrics)

    return () => {
      window.removeEventListener('resize', syncViewportMetrics)
      window.visualViewport?.removeEventListener('resize', syncViewportMetrics)
      window.visualViewport?.removeEventListener('scroll', syncViewportMetrics)
      root.style.removeProperty('--gita-mobile-vh')
      root.style.removeProperty('--gita-mobile-top')
    }
  }, [isOpen])

  // Initialize Conversation Flow strictly in English using Indian Standard Time
  const initChat = useCallback(() => {
    if (completedSubmission?.submitted) {
      setStep('SUBMITTED')
      setIsDone(true)
      setOptions([])
      return
    }
    setMessages([])
    setIsDone(false)
    setIsSubmitting(false)

    const currentIst = getIndianTimeInfo()
    setIstInfo(currentIst)

    setIsTyping(true)

    setTimeout(() => {
      setIsTyping(false)
      playChime()

      // Scenario A: Pre-identified from Email Template Click (e.g. Mayur)
      if (paramName && paramEmail) {
        setMessages([
          {
            id: 'm1',
            sender: 'bot',
            text: `Hello **${paramName}**! ${currentIst.greeting} and welcome to Gitakshmi Group.`,
          },
          {
            id: 'm2',
            sender: 'bot',
            text: paramTmpl
              ? `We noticed you were reviewing our **${paramTmpl}** offer!`
              : `We are delighted to assist you with enterprise communication solutions.`,
            tag: paramTmpl || null,
          },
          {
            id: 'm3',
            sender: 'bot',
            text: paramPhone
              ? `We have your WhatsApp / Phone as **${paramPhone}**. Tap confirm below or enter a different number:`
              : `To assist you seamlessly, please confirm your **WhatsApp or Phone Number**:`,
          },
        ])
        setOptions(
          paramPhone
            ? [{ label: `✅ Confirm ${paramPhone}`, value: paramPhone, tone: 'positive' }]
            : []
        )
        setStep('ASK_PHONE')
      } else {
        // Scenario B: Cold / Direct Website Visitor
        setMessages([
          {
            id: 'm1',
            sender: 'bot',
            text: `Hello! ${currentIst.greeting}. I am **Gyanvi**, your Virtual Lead Assistant from **Gitakshmi Group**.`,
          },
          {
            id: 'm2',
            sender: 'bot',
            text: `May I please have your **Full Name** to get started?`,
          },
        ])
        setOptions([])
        setStep('ASK_NAME')
      }
    }, 500)
  }, [completedSubmission, paramName, paramEmail, paramPhone, paramTmpl, playChime])

  const isLocationVerified =
    locationStatus === 'detected' &&
    typeof userLocation?.latitude === 'number' &&
    typeof userLocation?.longitude === 'number'

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : ''
  const isPrivateLanIp = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(currentHostname)
  const canSwitchToHttps =
    locationErrorCode === 'INSECURE' &&
    typeof window !== 'undefined' &&
    window.location.protocol === 'http:' &&
    currentHostname !== 'localhost' &&
    currentHostname !== '127.0.0.1' &&
    !isPrivateLanIp

  const isChatCompleted = Boolean(completedSubmission?.submitted || step === 'SUBMITTED')

  useEffect(() => {
    if (isChatCompleted) {
      hasStartedChatRef.current = true
      return
    }
    if (isOpen && isLocationVerified && !hasStartedChatRef.current) {
      hasStartedChatRef.current = true
      initChat()
    }
  }, [isChatCompleted, isOpen, isLocationVerified, initChat])

  // Open Chat Trigger (synchronously unlocks mobile audio on user tap)
  const handleOpenChat = () => {
    unlockAudio()
    setIsOpen(true)
    setShowTeaser(false)
    setUnreadCount(0)
  }

  // Voice Speech Recognition
  const handleVoiceInput = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      alert('Voice typing is not supported in this browser.')
      return
    }

    if (isListening) return

    try {
      const recognition = new SpeechRecognition()
      recognition.lang = 'en-US'
      recognition.interimResults = false
      recognition.maxAlternatives = 1

      setIsListening(true)
      recognition.start()

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript
        setInputValue(transcript)
        setIsListening(false)
      }

      recognition.onerror = () => setIsListening(false)
      recognition.onend = () => setIsListening(false)
    } catch {
      setIsListening(false)
    }
  }

  // Submit Lead, Location, and Conversation to Backend CRM API (supports immediate checkpoint + final completion update)
  const persistLeadToCrm = async (finalPhone, finalInterest, finalNote, { markCompleted = true, overrideMessages = null } = {}) => {
    if (markCompleted) setIsSubmitting(true)
    checkpointSentRef.current = true

    const baseMsgs = Array.isArray(overrideMessages) ? overrideMessages : messages
    const extraMsg = finalNote
      ? [{ sender: 'user', text: finalNote !== 'Direct inquiry submitted' ? finalNote : '✨ Submit my inquiry directly' }]
      : []

    const payload = {
      companyId: paramCompanyId || undefined,
      chatSessionId,
      name: leadName || paramName || 'Website Visitor',
      email: leadEmail || paramEmail || '',
      phone: finalPhone || leadPhone || paramPhone || '',
      templateName: templateName || paramTmpl || '',
      group: paramGroup || groupValidation?.sourceGroup || '',
      interest: finalInterest || leadInterest || 'YES',
      notes: finalNote || '',
      trackingToken,
      location: userLocation,
      conversation: baseMsgs.concat(extraMsg),
    }

    if (markCompleted && trackingToken) {
      apiClient.post('/widget/track-action', {
        trackingToken,
        eventType: 'CHAT_SUBMIT',
        actionLabel: 'Submitted Chatbot Inquiry',
        actionValue: payload.interest,
        step: 'COMPLETED',
        templateName: payload.templateName,
        pageUrl: typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/chat',
        detail: `Interest: ${payload.interest}${payload.location?.formatted ? ` • ${payload.location.formatted}` : ''}`,
      }).catch(() => {})
    }

    try {
      // 1. Submit through public widget endpoint (upserts by chatSessionId, logs lead, syncs CRM_Business)
      const res = await apiClient.post('/widget/chat-lead', payload)
      if (res.data?.data?.groupValidation) {
        setGroupValidation(res.data.data.groupValidation)
      }
    } catch (err) {
      console.warn('Widget endpoint fallback:', err.message)
      // 2. Direct fallback to CRM inbound-conversation endpoint
      try {
        await apiClient.post('/crm/inbound-conversation', {
          ...payload,
          location: userLocation?.formatted || 'Browser Verified',
        })
      } catch (crmErr) {
        console.warn('CRM direct endpoint fallback:', crmErr.message)
      }
    } finally {
      if (markCompleted) {
        const submissionRecord = {
          submitted: true,
          name: payload.name,
          email: payload.email,
          phone: payload.phone,
          templateName: payload.templateName || 'Enterprise Communication',
          location: userLocation?.formatted || '',
          submittedAt: new Date().toISOString(),
        }
        try {
          window.localStorage.setItem(completionStorageKey, JSON.stringify(submissionRecord))
        } catch {
          // Storage unavailable fallback
        }
        setCompletedSubmission(submissionRecord)
        setIsSubmitting(false)
        setIsDone(true)
      }
    }
  }

  // Drop-off checkpoint: if visitor closes page after supplying email+phone without clicking interest/submit
  useEffect(() => {
    const handlePageHide = () => {
      if (checkpointSentRef.current || completedSubmission?.submitted) return
      const emailReady = Boolean((leadEmail || paramEmail || '').trim())
      const phoneReady = Boolean((leadPhone || paramPhone || '').trim())
      if (!emailReady || !phoneReady) return
      checkpointSentRef.current = true
      const baseApi = apiClient.defaults?.baseURL || '/api/v1'
      const body = JSON.stringify({
        companyId: paramCompanyId || undefined,
        chatSessionId,
        name: leadName || paramName || 'Website Visitor',
        email: leadEmail || paramEmail || '',
        phone: leadPhone || paramPhone || '',
        templateName: templateName || paramTmpl || '',
        group: paramGroup || '',
        interest: leadInterest || 'IN_PROGRESS',
        notes: 'Visitor exited chat after providing contact details.',
        trackingToken,
        location: userLocation,
        conversation: messages,
      })
      try {
        fetch(`${baseApi}/widget/chat-lead`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {})
      } catch {
        // ignore beacon failure
      }
    }
    window.addEventListener('pagehide', handlePageHide)
    return () => window.removeEventListener('pagehide', handlePageHide)
  }, [leadName, paramName, leadEmail, paramEmail, leadPhone, paramPhone, leadInterest, templateName, paramTmpl, paramCompanyId, paramGroup, trackingToken, userLocation, messages, chatSessionId, completedSubmission?.submitted])

  const trackChatbotButtonClick = useCallback((opt, clickEvent) => {
    if (!trackingToken) return
    const rect = chatWindowRef.current?.getBoundingClientRect?.()
    const coords = clickEvent && typeof clickEvent.clientX === 'number'
      ? {
          x: Math.round(rect ? clickEvent.clientX - rect.left : clickEvent.clientX),
          y: Math.round(rect ? clickEvent.clientY - rect.top : clickEvent.clientY),
          w: Math.round(rect?.width || window.innerWidth || 0),
          h: Math.round(rect?.height || window.innerHeight || 0),
        }
      : null

    apiClient.post('/widget/track-action', {
      trackingToken,
      eventType: 'BUTTON_CLICK',
      actionLabel: opt?.label || opt?.value || 'Chatbot Option',
      actionValue: opt?.value || '',
      step,
      templateName: templateName || paramTmpl || '',
      pageUrl: typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/chat',
      pageTitle: typeof document !== 'undefined' ? document.title : 'Gyanvi Chatbot',
      elementSelector: `button.gita-option-chip.${opt?.tone || 'neutral'}`,
      coordinates: coords,
      durationSec: Math.max(1, Math.round((Date.now() - chatEnteredAtRef.current) / 1000)),
    }).catch(() => {})
  }, [trackingToken, step, templateName, paramTmpl])

  // Send Message / Next Step Processor in English
  const handleSend = (textToSend = null) => {
    if (!isLocationVerified || isChatCompleted) return
    const text = (textToSend !== null ? textToSend : inputValue).trim()
    if (!text) return
    unlockAudio()

    // Append user message
    const newMsg = { id: `u_${Date.now()}`, sender: 'user', text }
    const updatedMessages = [...messages, newMsg]
    setMessages(updatedMessages)
    setInputValue('')
    setOptions([])
    setIsTyping(true)

    // Flow Step Progression
    setTimeout(async () => {
      setIsTyping(false)
      playChime()

      if (step === 'ASK_NAME') {
        setLeadName(text)
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            sender: 'bot',
            text: `Pleasure meeting you, **${text}**! Could you please share your **Work Email Address**?`,
          },
        ])
        setStep('ASK_EMAIL')
      } else if (step === 'ASK_EMAIL') {
        const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
        if (!emailValid) {
          setMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              sender: 'bot',
              text: `Please enter a valid email format (e.g., name@company.com):`,
            },
          ])
          return
        }
        setLeadEmail(text)
        validateGroupSource({ emailVal: text, phoneVal: leadPhone || paramPhone })
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            sender: 'bot',
            text: `Thank you! Next, please provide your **WhatsApp or Phone Number** so we can reach you:`,
          },
        ])
        setStep('ASK_PHONE')
      } else if (step === 'ASK_PHONE') {
        const candidatePhone = text.replace(/^✅\s*Confirm\s+/i, '').trim()
        const phoneCheck = validatePhoneNumber(candidatePhone)
        if (!phoneCheck.valid) {
          setMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              sender: 'bot',
              text: `${phoneCheck.error}`,
            },
          ])
          return
        }

        const verifiedPhone = phoneCheck.normalized
        setLeadPhone(verifiedPhone)
        validateGroupSource({ emailVal: leadEmail || paramEmail, phoneVal: verifiedPhone })

        // Ask Campaign Interest in English
        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            sender: 'bot',
            text: paramTmpl
              ? `Are you interested in exploring our **${paramTmpl}** offer for your business?`
              : `Are you interested in deploying Gitakshmi WhatsApp broadcasts & CRM automation?`,
          },
        ])
        setOptions([
          { label: '✅ Yes, definitely interested!', value: 'YES', tone: 'positive' },
          { label: 'ℹ️ Need more details first', value: 'NEED_DETAILS', tone: 'neutral' },
          { label: '❌ Not right now', value: 'NO', tone: 'negative' },
        ])
        setStep('ASK_INTEREST')
      } else if (step === 'ASK_INTEREST') {
        const selectedInterest = text.includes('Yes') ? 'YES' : text.includes('Not') ? 'NO' : 'NEED_DETAILS'
        setLeadInterest(selectedInterest)

        let botReplyText
        if (selectedInterest === 'YES') {
          botReplyText = `🎉 **Excellent choice!** Your inquiry has been prioritized. Would you like to leave any specific project requirements or custom notes for our specialist?`
        } else if (selectedInterest === 'NEED_DETAILS') {
          botReplyText = `Understood! What specific features or volumes would you like us to explain? (Feel free to type below):`
        } else {
          botReplyText = `Thank you for letting us know! Your response is recorded and we won't send unwanted follow-ups. Feel free to leave any optional feedback below:`
        }

        const replyMsg = {
          id: `b_${Date.now()}`,
          sender: 'bot',
          text: botReplyText,
        }
        const nextMessages = [...messages, { id: `u_${Date.now()}_int`, sender: 'user', text }, replyMsg]
        setMessages((prev) => [...prev, replyMsg])

        // Persist immediately for ALL interest outcomes (YES, NEED_DETAILS, and NO) so drop-offs still reach CRM
        persistLeadToCrm(leadPhone, selectedInterest, '', {
          markCompleted: false,
          overrideMessages: nextMessages,
        })

        setOptions([
          { label: '✨ Submit my inquiry directly', value: 'SUBMIT_NOW', tone: 'neutral' },
        ])
        setStep('EXTRA_NOTE')
      } else if (step === 'EXTRA_NOTE') {
        const note = text === 'SUBMIT_NOW' ? 'Direct inquiry submitted' : text
        await persistLeadToCrm(leadPhone, leadInterest, note)

        const friendlyName = leadName || paramName || 'Valued Partner'
        const friendlyEmail = leadEmail || paramEmail || 'your email'
        const friendlyPhone = leadPhone || paramPhone || ''

        const closingText =
          leadInterest === 'NO'
            ? `🙏 **Thank you for your feedback, ${friendlyName}!**\n\nWe have noted your response safely in our system and appreciate your time. We won't send unwanted sales follow-ups. Whenever you need help in the future, feel free to reach out to **Gitakshmi Group**.`
            : `🙏 **Thank you so much, ${friendlyName}!**\n\nYour request has been successfully sent to our team. We truly appreciate your time and interest in **Gitakshmi Group**.\n\n✨ **What happens next?**\nOur dedicated specialist has received your inquiry${friendlyPhone ? ` (${friendlyPhone})` : ''} and a confirmation email has been dispatched to **${friendlyEmail}**. We will **connect with you shortly**!\n\nWishing you a wonderful day ahead.`

        setMessages((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            sender: 'bot',
            text: closingText,
          },
        ])
        setStep('SUBMITTED')
      }
    }, 450)
  }

  // Calculate Progress Percent
  const getProgress = () => {
    switch (step) {
      case 'ASK_NAME': return { percent: '20%', label: 'Step 1: Full Name' }
      case 'ASK_EMAIL': return { percent: '40%', label: 'Step 2: Email Address' }
      case 'ASK_PHONE': return { percent: '65%', label: 'Step 3: Contact Phone' }
      case 'ASK_INTEREST': return { percent: '85%', label: 'Step 4: Campaign Interest' }
      case 'EXTRA_NOTE': return { percent: '95%', label: 'Step 5: Requirements' }
      case 'SUBMITTED': return { percent: '100%', label: 'Completed • Synced to CRM & Email Sent' }
      default: return { percent: '50%', label: 'Lead Verification' }
    }
  }

  const { percent, label } = getProgress()

  // Chat window content
  const chatWindowMarkup = (
    <div
      ref={chatWindowRef}
      className={`gita-chatbot-window ${isStandalone ? 'standalone' : ''}`}
      role="dialog"
      aria-label="Gitakshmi AI Lead Assistant"
    >
      {/* 1. Header with Crisp Monogram Avatar (NO text cut-off) */}
      <div className="gita-chatbot-header">
        <div className="gita-header-info">
          <div className="gita-header-avatar">
            <GitakshmiAvatarIcon size={38} />
            <span className="gita-status-dot" />
          </div>
          <div className="gita-header-text">
            <h3>Gyanvi</h3>
            <span className="gita-header-subtitle">
              <Sparkles size={11} color="#00e5ff" /> AI Lead Assistant • Gitakshmi
            </span>
          </div>
        </div>

        <div className="gita-header-controls">
          <button
            type="button"
            className="gita-control-btn"
            title={soundEnabled ? 'Mute Sounds' : 'Enable Sounds'}
            aria-label={soundEnabled ? 'Mute Sounds' : 'Enable Sounds'}
            onClick={() => {
              const nextState = !soundEnabled
              setSoundEnabled(nextState)
              if (nextState) {
                unlockAudio()
                setTimeout(() => playChime(), 60)
              }
            }}
          >
            {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          {!isChatCompleted && (
            <button
              type="button"
              className="gita-control-btn"
              title={isLocationVerified ? 'Restart Conversation' : 'Retry Location Access'}
              aria-label={isLocationVerified ? 'Restart Conversation' : 'Retry Location Access'}
              onClick={() => {
                unlockAudio()
                if (isLocationVerified) initChat()
                else requestLocation()
              }}
            >
              <RotateCcw size={15} />
            </button>
          )}

          {!isStandalone && (
            <button
              type="button"
              className="gita-control-btn"
              title="Close Chat"
              onClick={() => setIsOpen(false)}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* 2. Location & Progress Banner */}
      <div className="gita-chat-progress-wrap">
        <div className="gita-chat-progress-bar-bg">
          <div
            className="gita-chat-progress-bar-fill"
            style={{ width: isChatCompleted ? '100%' : isLocationVerified ? percent : '8%' }}
          />
        </div>
        <div className="gita-chat-step-row">
          <span>{isChatCompleted ? 'Request Sent • Team Will Connect Shortly' : isLocationVerified ? label : 'Step 0: Location Verification Required'}</span>
          <span className="gita-step-loc-wrap">
            {isLocationVerified ? (
              <span className="gita-step-loc-badge" title={`Location: ${userLocation.formatted}`}>
                <MapPin size={11} color="#16a34a" /> {userLocation.city || userLocation.formatted}
              </span>
            ) : isChatCompleted && completedSubmission?.location ? (
              <span className="gita-step-loc-badge" title={`Location: ${completedSubmission.location}`}>
                <MapPin size={11} color="#16a34a" /> {completedSubmission.location.split(',')[0]}
              </span>
            ) : (
              <span className="gita-step-loc-badge locked">
                <Lock size={11} color="#dc2626" /> {locationStatus === 'detecting' ? 'Detecting…' : 'Location Off'}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* 3. Messages Body (Gated by One-Time Completion & Mandatory Location Verification) */}
      <div className="gita-chatbot-body">
        {isChatCompleted && messages.length === 0 ? (
          <div className="gita-completed-card" role="status" aria-live="polite">
            <div className="gita-completed-icon">
              <CheckCheck size={28} />
            </div>
            <h4 className="gita-completed-title">
              Thank You, {completedSubmission?.name || leadName || paramName || 'Valued Partner'}!
            </h4>
            <p className="gita-completed-desc">
              Your request has already been sent to our team. We truly appreciate your interest in{' '}
              <strong>Gitakshmi Group</strong> — our specialist has your details and will{' '}
              <strong>connect with you shortly</strong>.
            </p>
            <div className="gita-completed-summary">
              {(completedSubmission?.email || leadEmail || paramEmail) && (
                <div>
                  <strong>Email:</strong> {completedSubmission?.email || leadEmail || paramEmail}
                </div>
              )}
              {(completedSubmission?.phone || leadPhone || paramPhone) && (
                <div>
                  <strong>Phone:</strong> {completedSubmission?.phone || leadPhone || paramPhone}
                </div>
              )}
              {completedSubmission?.location && (
                <div>
                  <strong>Location:</strong> {completedSubmission.location}
                </div>
              )}
            </div>
            <div className="gita-completed-note">
              You have already submitted this request, so a new chat is not needed. Our team will reach out to you soon!
            </div>
          </div>
        ) : !isLocationVerified ? (
          <div className="gita-location-gate" role="alert" aria-live="polite">
            <div className={`gita-location-gate-icon ${locationStatus === 'detecting' ? 'detecting' : 'blocked'}`}>
              {locationStatus === 'detecting' ? (
                <Loader2 size={28} className="gita-spin-icon" />
              ) : (
                <Navigation size={26} />
              )}
            </div>

            <h4 className="gita-location-gate-title">
              {locationStatus === 'detecting'
                ? 'Enabling Your Location…'
                : 'Location Access Required'}
            </h4>

            <p className="gita-location-gate-desc">
              {locationStatus === 'detecting'
                ? 'Please tap "Allow" on your browser location prompt to verify your city and start chatting with Gyanvi.'
                : locationErrorCode === 'INSECURE'
                ? isPrivateLanIp
                  ? 'Mobile browsers block GPS on non-HTTPS LAN IP URLs (http://192.168.x.x). Please test over HTTPS or on localhost.'
                  : 'Mobile browsers require a secure HTTPS link to access GPS location. Tap below to switch to HTTPS.'
                : locationErrorCode === 'UNSUPPORTED'
                ? 'Your browser does not support location services. Please open this link in Chrome or Safari with GPS enabled.'
                : locationStatus === 'unavailable'
                ? 'Your mobile GPS / Location Accuracy service could not respond yet. Please ensure Phone Location & Google Location Accuracy are ON, then tap Retry.'
                : locationStatus === 'timeout'
                ? 'Location signal timed out. Please ensure Phone Location is ON and tap Retry below.'
                : 'To connect you with the right regional Gitakshmi specialist, browser location must be turned ON before starting the chat.'}
            </p>

            {locationErrorDetail && locationStatus !== 'detecting' && (
              <div className="gita-location-error-note">
                Browser status: {locationErrorDetail}
              </div>
            )}

            {locationStatus !== 'detecting' && locationErrorCode !== 'INSECURE' && locationErrorCode !== 'UNSUPPORTED' && (
              <div className="gita-location-steps-card">
                <div className="gita-location-steps-heading">
                  <AlertCircle size={14} color="#b45309" />
                  <span>If Location is already ON in your phone:</span>
                </div>
                <ol className="gita-location-steps-list">
                  <li>
                    Tap the <strong>Lock / Tune icon</strong> in the browser address bar &rarr; <strong>Permissions</strong> &rarr; set <strong>Location</strong> to <strong>Allow</strong>{permissionState === 'denied' ? ' (currently Blocked)' : ''}.
                  </li>
                  <li>
                    In Chrome/Android settings, ensure <strong>Chrome App &rarr; Permissions &rarr; Location</strong> is Allowed.
                  </li>
                  <li>
                    If opened inside WhatsApp / Email app, tap <strong>&#8942; &rarr; Open in Chrome / Browser</strong>, then tap below.
                  </li>
                </ol>
              </div>
            )}

            {canSwitchToHttps ? (
              <button
                type="button"
                className="gita-location-retry-btn"
                onClick={() => {
                  window.location.href = `https://${window.location.host}${window.location.pathname}${window.location.search}${window.location.hash}`
                }}
              >
                <ShieldCheck size={16} />
                Open Secure HTTPS &amp; Enable Location
              </button>
            ) : (
              <button
                type="button"
                className="gita-location-retry-btn"
                onClick={() => {
                  unlockAudio()
                  requestLocation()
                }}
                disabled={locationStatus === 'detecting'}
              >
                {locationStatus === 'detecting' ? (
                  <>
                    <Loader2 size={16} className="gita-spin-icon" />
                    Detecting Mobile Location…
                  </>
                ) : (
                  <>
                    <MapPin size={16} />
                    Turn On Location &amp; Start Chat
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setUserLocation({
                  latitude: null,
                  longitude: null,
                  city: '',
                  state: '',
                  country: '',
                  area: '',
                  formatted: 'Location skipped by visitor',
                })
                setLocationStatus('detected')
                setLocationErrorDetail('')
              }}
              style={{
                marginTop: 8,
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Continue without GPS (Optional)
            </button>
          </div>
        ) : (
          <>
            {messages.map((m) => (
              <div key={m.id} className={`gita-msg-row ${m.sender}`}>
                {m.sender === 'bot' && (
                  <div className="gita-msg-avatar">
                    <GitakshmiAvatarIcon size={28} />
                  </div>
                )}
                <div className="gita-bubble">
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    {m.text.split('**').map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part))}
                  </div>
                  {m.tag && (
                    <div className="gita-campaign-pill">
                      <Building size={11} /> {m.tag}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isTyping && (
              <div className="gita-typing-indicator">
                <div className="gita-typing-bubble">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}

            {/* Quick Reply Chips */}
            {options.length > 0 && (
              <div className="gita-chat-options">
                {options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`gita-option-chip ${opt.tone}`}
                    onClick={(e) => {
                      trackChatbotButtonClick(opt, e)
                      handleSend(opt.label)
                    }}
                  >
                    <span>{opt.label}</span>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            )}

            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* 4. Footer & Input Bar */}
      <div className="gita-chatbot-footer">
        {isChatCompleted ? (
          <div className="gita-footer-completed-locked">
            <CheckCheck size={16} />
            <span>Request sent! Thank you — we will connect with you shortly.</span>
          </div>
        ) : !isLocationVerified ? (
          <div className="gita-footer-location-locked">
            <Lock size={14} />
            <span>Enable browser location above to unlock chat</span>
          </div>
        ) : (
          <form
            className="gita-chat-form"
            onSubmit={(e) => {
              e.preventDefault()
              handleSend()
            }}
          >
            <div className="gita-input-wrapper">
              <input
                type={step === 'ASK_EMAIL' ? 'email' : step === 'ASK_PHONE' ? 'tel' : 'text'}
                className="gita-chat-input"
                placeholder={
                  step === 'ASK_NAME'
                    ? 'Enter your full name…'
                    : step === 'ASK_EMAIL'
                    ? 'Enter work email…'
                    : step === 'ASK_PHONE'
                    ? 'WhatsApp or phone…'
                    : 'Type a message…'
                }
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onFocus={() => setTimeout(scrollToBottom, 180)}
                autoFocus={typeof window !== 'undefined' ? window.innerWidth > 900 : false}
              />

              <button
                type="button"
                className={`gita-chat-mic-btn ${isListening ? 'listening' : ''}`}
                onClick={handleVoiceInput}
                title="Voice typing (Click to speak)"
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
            </div>

            <button
              type="submit"
              className="gita-chat-send-btn"
              disabled={!inputValue.trim() || isSubmitting}
              title="Send"
            >
              <Send size={15} />
            </button>
          </form>
        )}
      </div>
    </div>
  )

  // -------------------------------------------------------------
  // Mode 1: Executive 2-Column Landing Page for /chat
  // -------------------------------------------------------------
  if (isStandalone) {
    return (
      <div className="gita-chat-landing-wrapper">
        <div className="gita-chat-landing-container">
          {/* Left Column: Hero, Branding, IST Time, Offer & Geolocation */}
          <div className="gita-chat-landing-hero">
            <div>
              {/* Brand Row */}
              <div className="gita-landing-brand-row">
                <div className="gita-landing-logo-wrap">
                  <img src={brandLogo} alt="Gitakshmi Group" />
                </div>
                <div className="gita-landing-ist-badge">
                  <span className="gita-landing-ist-dot" />
                  <span>🕒 Indian Standard Time: <strong>{istInfo.timeStr}</strong></span>
                </div>
              </div>

              {/* Hero Greeting in English */}
              <div className="gita-landing-hero-content">
                <h1>
                  {istInfo.greeting},{' '}
                  <span className="gita-landing-recipient-highlight">
                    {paramName || leadName || 'Valued Partner'}
                  </span>!
                </h1>
                <p>
                  Welcome to <strong>Gitakshmi Group</strong>. We noticed you opened our{' '}
                  <strong>{templateName || paramTmpl || 'Enterprise Communication'}</strong> campaign.
                  Our virtual lead assistant is ready to assist you right away.
                </p>
              </div>

              {/* Offer Card */}
              <div className="gita-landing-offer-card">
                <div className="gita-landing-offer-title">
                  <Sparkles size={13} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
                  SPECIAL CAMPAIGN OFFER
                </div>
                <div className="gita-landing-offer-name">
                  {templateName || paramTmpl || 'Festive & Promotional 30% Mega Sale'}
                </div>
                <div style={{ fontSize: 13, color: '#64748b', marginTop: 6, lineHeight: 1.5 }}>
                  Exclusive priority pricing reserved for <strong>{paramName || leadName || 'Enterprise Client'}</strong>
                  {paramCompany ? ` at ${paramCompany}` : ''}. Enjoy high-throughput broadcasts, verified Meta green tick guidance, and dedicated CRM integration.
                </div>
              </div>

              {/* Detected Geolocation & Validated Contact Group Cards */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
                <div
                  className="gita-landing-loc-card"
                  style={!isLocationVerified ? { background: '#fef2f2', borderColor: '#fecaca', color: '#991b1b' } : undefined}
                >
                  <MapPin size={15} color={isLocationVerified ? '#16a34a' : '#dc2626'} />
                  <span>
                    <strong>Visitor Location:</strong>{' '}
                    {isLocationVerified
                      ? userLocation.formatted
                      : locationStatus === 'detecting'
                      ? 'Detecting via Browser GPS…'
                      : 'Required — Enable Browser Location'}
                  </span>
                </div>
                {(paramGroup || groupValidation?.sourceGroup) && (
                  <div
                    className="gita-landing-loc-card"
                    style={{
                      background: groupValidation?.isValid === false ? '#fef2f2' : '#eff6ff',
                      borderColor: groupValidation?.isValid === false ? '#fecaca' : '#bfdbfe',
                      color: groupValidation?.isValid === false ? '#b91c1c' : '#1e40af',
                    }}
                    title={groupValidation?.message || ''}
                  >
                    <Users size={15} color={groupValidation?.isValid === false ? '#dc2626' : '#2563eb'} />
                    <span>
                      <strong>{groupValidation?.isValid === false ? 'Unverified Group:' : 'Verified Group:'}</strong>{' '}
                      {groupValidation?.sourceGroup || paramGroup}
                    </span>
                  </div>
                )}
              </div>

              {/* Feature Highlights */}
              <div className="gita-landing-feature-list">
                <div className="gita-landing-feature-item">
                  <span className="gita-feature-check"><Check size={13} /></span>
                  <span><strong>Meta Verified API</strong> — High-volume messaging with 98% open rates</span>
                </div>
                <div className="gita-landing-feature-item">
                  <span className="gita-feature-check"><Check size={13} /></span>
                  <span><strong>Real-time CRM Ingestion</strong> — Instant lead alerts sent to our solutions team</span>
                </div>
                <div className="gita-landing-feature-item">
                  <span className="gita-feature-check"><Check size={13} /></span>
                  <span><strong>Dedicated Onboarding Manager</strong> — Fast-track template approvals and launch in 24 hours</span>
                </div>
              </div>
            </div>

            {/* Bottom Contact Footer */}
            <div className="gita-landing-footer-note">
              <span>📞 Helpline: +91 99000 00000 &nbsp;|&nbsp; ✉️ support@gitakshmi.com</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ShieldCheck size={14} color="#16a34a" /> 256-Bit SSL Encrypted &bull; Asia/Kolkata (IST)
              </span>
            </div>
          </div>

          {/* Right Column: Docked Interactive Chatbot */}
          <div className="gita-chat-landing-chat">
            {chatWindowMarkup}
          </div>
        </div>
      </div>
    )
  }

  // -------------------------------------------------------------
  // Mode 2: Floating Widget for Site Pages
  // -------------------------------------------------------------
  return (
    <div className="gita-chatbot-root">
      {/* 1. Proactive Teaser Speech Bubble */}
      {showTeaser && !isOpen && (
        <div className="gita-chatbot-teaser" onClick={handleOpenChat}>
          <div className="gita-teaser-avatar">
            <div className="gita-avatar-ring">
              <GitakshmiAvatarIcon size={38} />
            </div>
            <span className="gita-status-dot" />
          </div>
          <div className="gita-teaser-content">
            <span className="gita-teaser-title">{istInfo.greeting}! • Gyanvi</span>
            <p className="gita-teaser-text">
              {paramTmpl ? `Interested in our ${paramTmpl}? Let's connect!` : `Looking for Enterprise Solutions? Let's discuss your project!`}
            </p>
          </div>
          <button
            type="button"
            className="gita-teaser-close"
            onClick={(e) => {
              e.stopPropagation()
              setShowTeaser(false)
            }}
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* 2. Floating Launcher Trigger Button with Pulse Rings */}
      <button
        type="button"
        className="gita-chatbot-launcher"
        onClick={() => {
          if (isOpen) {
            setIsOpen(false)
          } else {
            handleOpenChat()
          }
        }}
        aria-label={isOpen ? 'Close Gitakshmi Lead Assistant' : 'Open Gitakshmi Lead Assistant'}
        aria-expanded={isOpen}
      >
        <span className="gita-launcher-pulse" />
        <span className="gita-launcher-pulse delay-1" />

        <span className="gita-launcher-g-logo">
          <GitakshmiAvatarIcon size={42} />
        </span>

        {unreadCount > 0 && !isOpen && (
          <span className="gita-chatbot-badge">{unreadCount}</span>
        )}
      </button>

      {/* 3. Popup Chat Modal Window */}
      {isOpen && chatWindowMarkup}
    </div>
  )
}
