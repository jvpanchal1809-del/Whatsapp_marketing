import { useEffect, useState } from 'react'
import { CheckCircle2, Eye, EyeOff, Mail, RefreshCw, RotateCcw, Send, ShieldCheck } from 'lucide-react'
import apiClient from '../api/client'
import LoadingSkeleton from './LoadingSkeleton.jsx'

const SMTP_PRESETS = [
  { id: 'office365', label: 'Microsoft 365 / Outlook', host: 'smtp.office365.com', port: 587, secure: false },
  { id: 'gmail', label: 'Gmail (App Password)', host: 'smtp.gmail.com', port: 587, secure: false },
  { id: 'zoho', label: 'Zoho Mail (India)', host: 'smtp.zoho.in', port: 465, secure: true },
  { id: 'ses', label: 'Amazon SES', host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, secure: false },
]

export default function SmtpSettings({ notify }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const [enabled, setEnabled] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState(587)
  const [secure, setSecure] = useState(false)
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [hasPassword, setHasPassword] = useState(false)
  const [fromName, setFromName] = useState('')
  const [fromEmail, setFromEmail] = useState('')
  const [replyTo, setReplyTo] = useState('')
  const [verifiedAt, setVerifiedAt] = useState(null)
  const [hasEnvFallback, setHasEnvFallback] = useState(false)
  const [envHost, setEnvHost] = useState('')
  const [testEmail, setTestEmail] = useState('')
  const [feedback, setFeedback] = useState(null)

  const loadConfig = async () => {
    setLoading(true)
    try {
      const res = await apiClient.get('/settings/smtp')
      const data = res.data?.data || {}
      const smtp = data.smtp || {}
      setEnabled(Boolean(smtp.enabled))
      setHost(smtp.host || '')
      setPort(Number(smtp.port) || 587)
      setSecure(Boolean(smtp.secure))
      setUser(smtp.user || '')
      setHasPassword(Boolean(smtp.hasPassword))
      setFromName(smtp.fromName || '')
      setFromEmail(smtp.fromEmail || '')
      setReplyTo(smtp.replyTo || '')
      setVerifiedAt(smtp.verifiedAt || null)
      setHasEnvFallback(Boolean(data.hasEnvFallback))
      setEnvHost(data.envHost || '')
      setPass('')
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to load SMTP configuration.' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadConfig()
  }, [])

  const applyPreset = (preset) => {
    setEnabled(true)
    setHost(preset.host)
    setPort(preset.port)
    setSecure(preset.secure)
    setFeedback(null)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setFeedback(null)
    setSaving(true)
    try {
      const res = await apiClient.put('/settings/smtp', {
        enabled,
        host,
        port: Number(port) || 587,
        secure,
        user,
        pass,
        fromName,
        fromEmail,
        replyTo,
      })
      const saved = res.data?.data?.smtp || {}
      setHasPassword(Boolean(saved.hasPassword))
      setPass('')
      setFeedback({ type: 'success', text: res.data?.message || 'SMTP configuration saved.' })
      if (notify) notify('SMTP configuration saved.')
    } catch (err) {
      const msg = err.response?.data?.message || 'Could not save SMTP configuration.'
      setFeedback({ type: 'error', text: msg })
      if (notify) notify(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setFeedback(null)
    setTesting(true)
    try {
      const res = await apiClient.post('/settings/smtp/test', {
        host,
        port: Number(port) || 587,
        secure,
        user,
        pass,
        fromName,
        fromEmail,
        testEmail: testEmail.trim() || undefined,
      })
      setVerifiedAt(res.data?.data?.verifiedAt || new Date().toISOString())
      const msg = res.data?.message || 'SMTP connection verified!'
      setFeedback({ type: 'success', text: msg })
      if (notify) notify(msg)
    } catch (err) {
      const msg = err.response?.data?.message || 'SMTP verification failed.'
      setFeedback({ type: 'error', text: msg })
      if (notify) notify(msg)
    } finally {
      setTesting(false)
    }
  }

  const handleReset = async () => {
    if (!window.confirm('Clear custom SMTP settings and revert to system default?')) return
    setResetting(true)
    setFeedback(null)
    try {
      await apiClient.delete('/settings/smtp')
      await loadConfig()
      setFeedback({ type: 'success', text: 'Custom SMTP cleared. Using system default.' })
      if (notify) notify('SMTP settings reset to default.')
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to reset SMTP configuration.' })
    } finally {
      setResetting(false)
    }
  }

  if (loading) {
    return (
      <section className="panel" style={{ padding: 24 }}>
        <LoadingSkeleton variant="cards" label="Loading SMTP configuration..." />
      </section>
    )
  }

  return (
    <section className="panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid #e2e8f0', paddingBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#eff6ff', color: '#2563eb', display: 'grid', placeItems: 'center' }}>
            <Mail size={20} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, color: '#0f172a' }}>SMTP Email Configuration</h2>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>
              Configure your own outgoing mail server so campaigns and notifications send from your domain.
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {enabled ? (
            <span className="status-pill sent" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <CheckCircle2 size={13} /> Custom SMTP Active
            </span>
          ) : (
            <span className="status-pill pending">
              {hasEnvFallback ? `System Default (${envHost || 'Configured'})` : 'Not Configured'}
            </span>
          )}
        </div>
      </header>

      {/* Quick Provider Presets */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 8 }}>Quick Provider Presets</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {SMTP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="button button-secondary"
              style={{ padding: '6px 12px', fontSize: 12 }}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: 13,
            background: feedback.type === 'success' ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${feedback.type === 'success' ? '#bbf7d0' : '#fecaca'}`,
            color: feedback.type === 'success' ? '#166534' : '#b91c1c',
          }}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Use Custom Workspace SMTP Server for Email Campaigns
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>SMTP Host</span>
            <input
              type="text"
              placeholder="smtp.office365.com"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              required={enabled}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>

          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>SMTP Port</span>
            <input
              type="number"
              min={1}
              max={65535}
              placeholder="587"
              value={port}
              onChange={(e) => {
                const nextPort = Number(e.target.value)
                setPort(e.target.value)
                if (nextPort === 465) setSecure(true)
                else if (nextPort === 587) setSecure(false)
              }}
              required={enabled}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>

          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Encryption</span>
            <select
              value={secure ? 'SSL' : 'STARTTLS'}
              onChange={(e) => setSecure(e.target.value === 'SSL')}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, background: '#fff' }}
            >
              <option value="STARTTLS">STARTTLS (Port 587)</option>
              <option value="SSL">SSL / TLS (Port 465)</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>SMTP Username / Email</span>
            <input
              type="text"
              placeholder="noreply@yourdomain.com"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              required={enabled}
              autoComplete="off"
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>

          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
              SMTP Password / App Password {hasPassword ? '(Saved — leave blank to keep existing)' : ''}
            </span>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder={hasPassword ? '••••••••••••••••' : 'Enter SMTP or App Password'}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                required={enabled && !hasPassword}
                autoComplete="new-password"
                style={{ width: '100%', padding: '9px 38px 9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                style={{ position: 'absolute', right: 8, background: 'none', border: 0, cursor: 'pointer', color: '#64748b', display: 'grid', placeItems: 'center' }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Sender Display Name (From Name)</span>
            <input
              type="text"
              placeholder="Your Company Marketing"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>

          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Sender Email (From Email)</span>
            <input
              type="email"
              placeholder="marketing@yourdomain.com"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>

          <label className="field-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Reply-To Email (Optional)</span>
            <input
              type="email"
              placeholder="support@yourdomain.com"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
              style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>
        </div>

        {/* Test Connection & Send Test Email */}
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px' }}>
            <input
              type="email"
              placeholder="Optional: test recipient email (e.g. you@gmail.com)"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' }}
            />
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={handleTest}
              disabled={testing || !host || !user}
            >
              {testing ? <RefreshCw size={13} className="spinning" /> : <Send size={13} />}
              {testing ? 'Testing...' : (testEmail.trim() ? 'Verify & Send Test' : 'Verify Connection')}
            </button>
          </div>
          {verifiedAt && (
            <span style={{ fontSize: 12, color: '#15803d', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ShieldCheck size={14} /> Last verified: {new Date(verifiedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingTop: 6 }}>
          <button
            type="button"
            className="button button-secondary"
            style={{ padding: '8px 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={handleReset}
            disabled={resetting}
          >
            <RotateCcw size={14} /> Reset to System Default
          </button>

          <button
            type="submit"
            className="button button-primary"
            style={{ padding: '9px 18px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            disabled={saving}
          >
            <CheckCircle2 size={15} />
            {saving ? 'Saving...' : 'Save SMTP Config'}
          </button>
        </div>
      </form>
    </section>
  )
}
