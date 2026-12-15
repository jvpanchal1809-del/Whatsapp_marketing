import { useEffect, useState, useRef } from 'react'
import { CheckCircle2, Link2, ShieldCheck, Unplug, QrCode, Send, RefreshCw, Smartphone } from 'lucide-react'
import apiClient from '../api/client'
import LoadingSkeleton from './LoadingSkeleton.jsx'

export default function WhatsAppSettings({ notify, onConnectionChanged }) {
  const [activeMode, setActiveMode] = useState('web') // 'web' or 'wacm'

  // WACM State
  const [wacmConnected, setWacmConnected] = useState(false)
  const [wacmConfiguredAt, setWacmConfiguredAt] = useState(null)
  const [token, setToken] = useState('')
  const [wacmLoading, setWacmLoading] = useState(true)
  const [wacmSaving, setWacmSaving] = useState(false)
  const [wacmError, setWacmError] = useState('')

  // WhatsApp Web (QR) State
  const [webConnected, setWebConnected] = useState(false)
  const [webPhone, setWebPhone] = useState(null)
  const [webQr, setWebQr] = useState(null)
  const [webConnectedAt, setWebConnectedAt] = useState(null)
  const [webLoading, setWebLoading] = useState(true)
  const [webActionLoading, setWebActionLoading] = useState(false)
  const [webError, setWebError] = useState('')

  // Quick Test Message State
  const [testPhone, setTestPhone] = useState('')
  const [testSending, setTestSending] = useState(false)
  const [testSuccess, setTestSuccess] = useState('')
  const [testError, setTestError] = useState('')

  const pollingRef = useRef(null)

  // Fetch WACM Status
  useEffect(() => {
    let active = true
    apiClient.get('/whatsapp/status')
      .then((response) => {
        if (active) {
          setWacmConnected(response.data.data.connected)
          setWacmConfiguredAt(response.data.data.configuredAt)
        }
      })
      .catch((requestError) => {
        if (active) setWacmError(requestError.response?.data?.message || 'Could not load WACM connection status.')
      })
      .finally(() => { if (active) setWacmLoading(false) })
    return () => { active = false }
  }, [])

  // Poll WhatsApp Web QR & Connection Status
  const fetchWebStatus = async () => {
    try {
      const response = await apiClient.get('/whatsapp/web/status')
      const data = response.data?.data || {}
      setWebConnected(Boolean(data.connected))
      setWebPhone(data.phone || null)
      setWebQr(data.qrCode || null)
      setWebConnectedAt(data.connectedAt || null)
      setWebError('')
    } catch (err) {
      console.warn('WhatsApp Web status fetch:', err.message)
    } finally {
      setWebLoading(false)
    }
  }

  useEffect(() => {
    fetchWebStatus()

    // Poll every 3 seconds while on web mode and not connected yet
    if (!webConnected) {
      pollingRef.current = setInterval(() => {
        fetchWebStatus()
      }, 3500)
    }

    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current)
    }
  }, [webConnected])

  // WACM Connect
  async function connectWacm(event) {
    event.preventDefault()
    setWacmError('')
    setWacmSaving(true)
    try {
      const response = await apiClient.put('/whatsapp/connection', { token })
      setWacmConnected(response.data.data.connected)
      setWacmConfiguredAt(response.data.data.configuredAt)
      setToken('')
      notify('WACM API token verified and connected.')
      onConnectionChanged?.().catch((err) => console.error('Campaign refresh failed:', err))
    } catch (requestError) {
      setWacmError(requestError.response?.data?.message || 'Could not connect to WACM.')
    } finally {
      setWacmSaving(false)
    }
  }

  // WACM Disconnect
  async function disconnectWacm() {
    setWacmError('')
    setWacmSaving(true)
    try {
      await apiClient.delete('/whatsapp/connection')
      setWacmConnected(false)
      setWacmConfiguredAt(null)
      notify('WACM was disconnected.')
      onConnectionChanged?.().catch((err) => console.error('Campaign refresh failed:', err))
    } catch (requestError) {
      setWacmError(requestError.response?.data?.message || 'Could not disconnect WACM.')
    } finally {
      setWacmSaving(false)
    }
  }

  // WhatsApp Web Disconnect
  async function disconnectWeb() {
    setWebError('')
    setWebActionLoading(true)
    try {
      await apiClient.post('/whatsapp/web/disconnect')
      setWebConnected(false)
      setWebPhone(null)
      setWebQr(null)
      notify('WhatsApp Web session disconnected.')
      // Fetch fresh QR code
      setTimeout(fetchWebStatus, 1500)
    } catch (err) {
      setWebError(err.response?.data?.message || 'Failed to disconnect WhatsApp Web.')
    } finally {
      setWebActionLoading(false)
    }
  }

  // Send Quick Test Message via WhatsApp Web
  async function sendWebTest(e) {
    e.preventDefault()
    setTestError('')
    setTestSuccess('')
    setTestSending(true)
    try {
      await apiClient.post('/whatsapp/web/send-test', {
        phone: testPhone,
        message: 'Hello! This is a test message from your Gitakshmi WhatsApp Marketing setup. Delivery is 100% working!',
      })
      setTestSuccess(`Message delivered successfully to ${testPhone}!`)
      notify(`Test message sent to ${testPhone}!`)
    } catch (err) {
      setTestError(err.response?.data?.message || 'Could not deliver test message.')
    } finally {
      setTestSending(false)
    }
  }

  return (
    <section className="panel module-content">
      <div className="module-content-icon"><Smartphone size={21} /></div>
      <p className="eyebrow">COMPANY WHATSAPP</p>

      {/* Mode Switcher Tabs */}
      <div style={{ display: 'flex', gap: 10, margin: '22px 0 24px', borderBottom: '1px solid #e9eeeb', paddingBottom: 16 }}>
        <button
          type="button"
          onClick={() => setActiveMode('web')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '9px 18px',
            borderRadius: 8,
            border: activeMode === 'web' ? '2px solid #0d9f6e' : '1px solid #e2e8f0',
            background: activeMode === 'web' ? '#e8f7f1' : '#fff',
            color: activeMode === 'web' ? '#087c56' : '#5a6860',
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <QrCode size={18} />
          <span>WhatsApp Web (QR Scan)</span>
          <span style={{ fontSize: 11, background: '#0d9f6e', color: '#fff', padding: '2px 7px', borderRadius: 10, fontWeight: 700 }}>
            100% Free
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveMode('wacm')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '9px 18px',
            borderRadius: 8,
            border: activeMode === 'wacm' ? '2px solid #0d9f6e' : '1px solid #e2e8f0',
            background: activeMode === 'wacm' ? '#e8f7f1' : '#fff',
            color: activeMode === 'wacm' ? '#087c56' : '#5a6860',
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <Link2 size={18} />
          <span>Meta Cloud API (WACM)</span>
        </button>
      </div>

      {/* MODE 1: WHATSAPP WEB (QR CODE SCAN) */}
      {activeMode === 'web' && (
        <div>
          {webLoading ? (
            <LoadingSkeleton variant="page" label="Loading WhatsApp Web status" />
          ) : webConnected ? (
            <div>
              <div
                className="wizard-info"
                style={{
                  background: '#f0fdf4',
                  borderColor: '#86efac',
                  color: '#166534',
                  padding: '18px 22px',
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 14,
                }}
              >
                <CheckCircle2 size={24} style={{ color: '#16a34a', flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ fontSize: 16, color: '#14532d' }}>WhatsApp Web Connected!</strong>
                  <div style={{ marginTop: 4, fontSize: 14 }}>
                    Linked Number: <span style={{ fontFamily: 'monospace', fontWeight: 700, background: '#dcfce7', padding: '2px 8px', borderRadius: 6, color: '#15803d' }}>+{webPhone}</span>
                    {webConnectedAt && (
                      <span style={{ marginLeft: 10, color: '#15803d', fontSize: 13 }}>
                        · Active since {new Date(webConnectedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Test Message Tool */}
              <div style={{ marginTop: 26, padding: 20, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, maxWidth: 560 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 700, color: '#1e293b' }}>
                  Send Quick Test Message
                </h3>
                <form onSubmit={sendWebTest} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="e.g. 9313421601"
                    style={{ flex: 1, padding: '9px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 14 }}
                    required
                  />
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={testSending || !testPhone.trim()}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 18px' }}
                  >
                    <Send size={15} />
                    {testSending ? 'Sending…' : 'Send Test'}
                  </button>
                </form>
                {testSuccess && <p style={{ color: '#16a34a', fontSize: 13, marginTop: 10, fontWeight: 600 }}>✅ {testSuccess}</p>}
                {testError && <p style={{ color: '#dc2626', fontSize: 13, marginTop: 10 }}>❌ {testError}</p>}
              </div>

              <div style={{ marginTop: 22 }}>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={disconnectWeb}
                  disabled={webActionLoading}
                  style={{ display: 'flex', alignItems: 'center', gap: 7 }}
                >
                  <Unplug size={15} />
                  {webActionLoading ? 'Disconnecting…' : 'Disconnect / Link Another Number'}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="qr-connect-grid">
                {/* QR Code Container */}
                <div style={{ textAlign: 'center' }}>
                  <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 12px', color: '#1e293b' }}>
                    Scan with WhatsApp
                  </h3>
                  <div
                    style={{
                      background: '#fff',
                      padding: 16,
                      borderRadius: 16,
                      border: '2px solid #0d9f6e',
                      boxShadow: '0 8px 24px rgba(13,159,110,0.12)',
                      display: 'inline-block',
                      maxWidth: '100%',
                      boxSizing: 'border-box',
                    }}
                  >
                    {webQr ? (
                      <img
                        src={webQr}
                        alt="WhatsApp Web QR Code"
                        style={{ maxWidth: '100%', width: 250, height: 'auto', aspectRatio: '1/1', display: 'block', borderRadius: 8 }}
                      />
                    ) : (
                      <div
                        style={{
                          maxWidth: '100%',
                          width: 250,
                          height: 250,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: '#f8fafc',
                          borderRadius: 8,
                          padding: 16,
                          textAlign: 'center',
                        }}
                      >
                        <RefreshCw size={28} style={{ color: '#0d9f6e', animation: 'spin 1.5s linear infinite' }} />
                        <span style={{ marginTop: 12, fontSize: 13, color: '#64748b' }}>Generating QR Code…</span>
                        <button
                          type="button"
                          onClick={() => {
                            apiClient.post('/whatsapp/web/disconnect').finally(() => {
                              fetchWebStatus()
                            })
                          }}
                          style={{
                            marginTop: 12,
                            padding: '4px 10px',
                            fontSize: 12,
                            borderRadius: 6,
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            cursor: 'pointer',
                            color: '#475569',
                          }}
                        >
                          Reload QR
                        </button>
                      </div>
                    )}
                    <div
                      style={{
                        marginTop: 10,
                        fontSize: 12,
                        color: '#64748b',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <RefreshCw size={12} style={{ animation: 'spin 2s linear infinite' }} />
                      <span>Live QR · Auto-refreshing</span>
                    </div>
                  </div>
                </div>

                {/* Instructions */}
                <div style={{ maxWidth: 480 }}>
                  {webError && <p className="campaign-form-error" role="alert" style={{ marginTop: 12 }}>{webError}</p>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: META CLOUD API (WACM) */}
      {activeMode === 'wacm' && (
        <div>

          {wacmLoading ? (
            <LoadingSkeleton variant="page" label="Loading connection status" />
          ) : wacmConnected ? (
            <div className="wizard-info">
              <CheckCircle2 size={16} />
              Connected to WACM{wacmConfiguredAt ? ` · verified ${new Date(wacmConfiguredAt).toLocaleString()}` : ''}
            </div>
          ) : (
            <div className="wizard-info">
              <ShieldCheck size={16} />
              Not connected to WACM.
            </div>
          )}

          <form onSubmit={connectWacm} style={{ maxWidth: 560, marginTop: 18 }}>
            <label className="wizard-field">
              WACM API token
              <input
                autoComplete="new-password"
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={wacmConnected ? 'Enter a new token to replace the saved token' : 'Paste the company WACM API token'}
                minLength={8}
                maxLength={4096}
                required
              />
            </label>
            <small style={{ display: 'block', marginTop: 8, color: '#758279' }}>
              WACM authentication is sent from the backend using the configured Authorization header.
            </small>
            {wacmError && <p className="campaign-form-error" role="alert">{wacmError}</p>}
            <div className="wizard-footer" style={{ justifyContent: 'flex-start', marginTop: 18 }}>
              <button
                className="button button-primary"
                type="submit"
                disabled={wacmSaving || wacmLoading || !token.trim()}
              >
                {wacmSaving ? 'Verifying…' : wacmConnected ? 'Verify and replace token' : 'Verify and connect'}
              </button>
              {wacmConnected && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={disconnectWacm}
                  disabled={wacmSaving}
                >
                  <Unplug size={15} />
                  Disconnect
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
