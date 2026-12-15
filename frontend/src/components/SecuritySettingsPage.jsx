import { useState } from 'react'
import { CheckCircle2, Copy, Download, Globe, KeyRound, LockKeyhole, ShieldAlert, ShieldCheck } from 'lucide-react'
import apiClient from '../api/client'
import { useAuth } from '../auth/useAuth'

export default function SecuritySettingsPage({ notify }) {
  const { user, company, refreshProfile, signOut } = useAuth()
  const isEnabled = Boolean(user?.twoFactorEnabled)
  const isOwnerOrAdmin = ['COMPANY_OWNER', 'COMPANY_ADMIN'].includes(user?.role)

  const [enrollData, setEnrollData] = useState(null)
  const [confirmCode, setConfirmCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState([])
  const [disablePassword, setDisablePassword] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [regenPassword, setRegenPassword] = useState('')
  const [regenCode, setRegenCode] = useState('')
  const [orgRequire2fa, setOrgRequire2fa] = useState(Boolean(company?.requireTwoFactorForTeam))
  const [defaultTz, setDefaultTz] = useState(company?.defaultTimezone || 'Asia/Kolkata')
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleStartEnroll = async () => {
    setError('')
    setFeedback('')
    setBusy(true)
    try {
      const res = await apiClient.post('/auth/2fa/enroll')
      setEnrollData(res.data?.data || null)
      setConfirmCode('')
    } catch (err) {
      setError(err.response?.data?.message || 'Could not start 2FA enrollment.')
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmEnroll = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = await apiClient.post('/auth/2fa/confirm', { code: confirmCode.trim() })
      const codes = res.data?.data?.recoveryCodes || []
      setRecoveryCodes(codes)
      setEnrollData(null)
      setConfirmCode('')
      await refreshProfile()
      setFeedback('Two-Factor Authentication is now enabled. Save your recovery codes below securely!')
      notify?.('Two-Factor Authentication enabled.')
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid 6-digit verification code.')
    } finally {
      setBusy(false)
    }
  }

  const handleDisable2FA = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await apiClient.post('/auth/2fa/disable', {
        password: disablePassword,
        code: disableCode.trim().length === 6 && /^\d+$/.test(disableCode.trim()) ? disableCode.trim() : undefined,
        recoveryCode: disableCode.trim().length !== 6 || !/^\d+$/.test(disableCode.trim()) ? disableCode.trim() : undefined,
      })
      setDisablePassword('')
      setDisableCode('')
      setRecoveryCodes([])
      notify?.('Two-Factor Authentication disabled. Sessions revoked — please sign in again.')
      await signOut()
    } catch (err) {
      setError(err.response?.data?.message || 'Could not disable 2FA.')
    } finally {
      setBusy(false)
    }
  }

  const handleRegenerateCodes = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = await apiClient.post('/auth/2fa/recovery-codes/regenerate', {
        password: regenPassword,
        code: regenCode.trim(),
      })
      setRecoveryCodes(res.data?.data?.recoveryCodes || [])
      setRegenPassword('')
      setRegenCode('')
      setFeedback('Generated 8 fresh single-use recovery codes. Old codes are now invalid.')
    } catch (err) {
      setError(err.response?.data?.message || 'Could not regenerate recovery codes.')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleOrgPolicy = async (nextVal) => {
    setError('')
    try {
      await apiClient.put('/admin/security/2fa-policy', { requireTwoFactorForTeam: nextVal })
      setOrgRequire2fa(nextVal)
      await refreshProfile()
      notify?.(`Organization 2FA policy set to ${nextVal ? 'Required' : 'Optional'}.`)
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update organization 2FA policy.')
    }
  }

  const handleSaveTimezone = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await apiClient.put('/settings/timezone', { defaultTimezone: defaultTz })
      await refreshProfile()
      notify?.(`Workspace default timezone saved (${defaultTz}).`)
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save default timezone.')
    }
  }

  const downloadRecoveryTxt = () => {
    const content = `Gitakshmi Account Recovery Codes (${user?.email})\nGenerated: ${new Date().toISOString()}\n\n${recoveryCodes.join('\n')}\n`
    const url = window.URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'gitakshmi-2fa-recovery-codes.txt'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
  }

  return (
    <section className="panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid #e2e8f0', paddingBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: isEnabled ? '#dcfce7' : '#eff6ff', color: isEnabled ? '#15803d' : '#2563eb', display: 'grid', placeItems: 'center' }}>
            <ShieldCheck size={20} />
          </div>
          <div>
            <span className="eyebrow">ACCOUNT PROTECTION &amp; ACCESS CONTROLS</span>
            <h2 style={{ margin: '2px 0 0', fontSize: 18 }}>Two-Factor Authentication (TOTP) &amp; Security</h2>
          </div>
        </div>
        <span className={`badge ${isEnabled ? 'badge-green' : 'badge-amber'}`}>
          <span className="badge-dot" />
          {isEnabled ? '2FA ENABLED' : '2FA DISABLED'}
        </span>
      </header>

      {company?.requireTwoFactorForTeam && !isEnabled && (
        <div style={{ padding: 12, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={16} />
          <span>Your organization policy requires team members to enable Two-Factor Authentication.</span>
        </div>
      )}

      {error && <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>{error}</div>}
      {feedback && <div style={{ padding: 12, borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', fontSize: 13 }}>{feedback}</div>}

      {recoveryCodes.length > 0 && (
        <div style={{ padding: 16, borderRadius: 10, background: '#fefce8', border: '1px solid #fde047' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <strong style={{ fontSize: 14, color: '#854d0e' }}>Save Your One-Time Recovery Codes (Shown Once)</strong>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={() => { navigator.clipboard?.writeText(recoveryCodes.join('\n')); notify?.('Recovery codes copied.') }}>
                <Copy size={13} /> Copy
              </button>
              <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={downloadRecoveryTxt}>
                <Download size={13} /> Download .txt
              </button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
            {recoveryCodes.map((c) => (
              <code key={c} style={{ padding: '6px 10px', background: '#fff', borderRadius: 6, border: '1px solid #eab308', textAlign: 'center', fontWeight: 700, fontSize: 13 }}>
                {c}
              </code>
            ))}
          </div>
        </div>
      )}

      {!isEnabled ? (
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 18, background: '#f8fafc' }}>
          {!enrollData ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Enable Authenticator App (Google Authenticator / Microsoft Authenticator / Authy)</h3>
                <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Protect your workspace sign-in with time-based 6-digit TOTP codes and single-use backup recovery codes.</p>
              </div>
              <button type="button" className="button button-primary" disabled={busy} onClick={handleStartEnroll}>
                <KeyRound size={15} /> {busy ? 'Preparing...' : 'Set up 2FA'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 20, alignItems: 'start' }}>
              <img src={enrollData.qrDataUrl} alt="2FA QR Code" style={{ width: 180, height: 180, borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', padding: 6 }} />
              <form onSubmit={handleConfirmEnroll} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <strong style={{ fontSize: 14 }}>1. Scan the QR code or enter manual secret key:</strong>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                    <code style={{ padding: '6px 10px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 13, wordBreak: 'break-all' }}>{enrollData.manualKey}</code>
                    <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={() => { navigator.clipboard?.writeText(enrollData.manualKey); notify?.('Secret key copied.') }}>
                      <Copy size={13} /> Copy
                    </button>
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>2. Enter the 6-digit code from your app to activate:</label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      value={confirmCode}
                      onChange={(e) => setConfirmCode(e.target.value)}
                      placeholder="123456"
                      maxLength={6}
                      required
                      style={{ width: 150, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 14, letterSpacing: 2 }}
                    />
                    <button type="submit" className="button button-primary" disabled={busy}>
                      <CheckCircle2 size={14} /> Verify &amp; Enable 2FA
                    </button>
                    <button type="button" className="button button-secondary" onClick={() => setEnrollData(null)}>Cancel</button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          <form onSubmit={handleRegenerateCodes} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 14 }}>Regenerate Recovery Codes</strong>
            <span style={{ fontSize: 12, color: '#64748b' }}>Replaces all previously generated backup codes cleanly.</span>
            <input type="password" placeholder="Current password" value={regenPassword} onChange={(e) => setRegenPassword(e.target.value)} required style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <input placeholder="6-digit TOTP code" value={regenCode} onChange={(e) => setRegenCode(e.target.value)} required maxLength={6} style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <button type="submit" className="button button-secondary" disabled={busy}>Generate New Recovery Codes</button>
          </form>

          <form onSubmit={handleDisable2FA} style={{ border: '1px solid #fecaca', borderRadius: 10, padding: 16, background: '#fef2f2', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 14, color: '#991b1b' }}><LockKeyhole size={14} /> Disable Two-Factor Authentication</strong>
            <span style={{ fontSize: 12, color: '#7f1d1d' }}>Requires password + authenticator/recovery code and revokes active sessions.</span>
            <input type="password" placeholder="Current password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} required style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #fca5a5', fontSize: 13 }} />
            <input placeholder="6-digit TOTP or recovery code" value={disableCode} onChange={(e) => setDisableCode(e.target.value)} required style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #fca5a5', fontSize: 13 }} />
            <button type="submit" className="button button-secondary" style={{ color: '#b91c1c', borderColor: '#f87171' }} disabled={busy}>Disable 2FA &amp; Revoke Sessions</button>
          </form>
        </div>
      )}

      {isOwnerOrAdmin && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, borderTop: '1px solid #e2e8f0', paddingTop: 16 }}>
          <div style={{ padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', background: '#fff' }}>
            <strong style={{ fontSize: 14, display: 'block', marginBottom: 6 }}>Organization 2FA Enforcement</strong>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input type="checkbox" checked={orgRequire2fa} onChange={(e) => handleToggleOrgPolicy(e.target.checked)} />
              <span>Require team members to configure 2FA</span>
            </label>
          </div>

          <form onSubmit={handleSaveTimezone} style={{ padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', background: '#fff', display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <label style={{ flex: 1, minWidth: 190, fontSize: 13, fontWeight: 600 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}><Globe size={13} /> Workspace Default IANA Timezone</span>
              <select value={defaultTz} onChange={(e) => setDefaultTz(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}>
                {['Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai', 'Asia/Singapore', 'Australia/Sydney', 'UTC'].map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="button button-primary" style={{ fontSize: 12.5 }}>Save Timezone</button>
          </form>
        </div>
      )}
    </section>
  )
}
