import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Copy, Globe, Mail, Plus, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import apiClient from '../../api/client'
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../ui/EnterpriseUI.jsx'

export default function DeliverabilityCenter({ notify }) {
  const [tab, setTab] = useState('overview') // 'overview' | 'domains' | 'accounts' | 'bounces' | 'suppression'
  const [overview, setOverview] = useState(null)
  const [domains, setDomains] = useState([])
  const [accounts, setAccounts] = useState([])
  const [bounces, setBounces] = useState([])
  const [suppressions, setSuppressions] = useState([])
  const [loading, setLoading] = useState(true)

  const [newDomain, setNewDomain] = useState('')
  const [dkimSelector, setDkimSelector] = useState('selector1')
  const [newEmail, setNewEmail] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('Marketing Team')
  const [newReplyTo, setNewReplyTo] = useState('')
  const [suppressEmail, setSuppressEmail] = useState('')
  const [suppressReason, setSuppressReason] = useState('MANUAL_BLOCK')
  const [copiedId, setCopiedId] = useState('')
  const [busy, setBusy] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [ov, dom, acc, bnc, sup] = await Promise.all([
        apiClient.get('/deliverability/overview').catch(() => ({ data: { data: null } })),
        apiClient.get('/deliverability/domains').catch(() => ({ data: { data: { domains: [] } } })),
        apiClient.get('/deliverability/accounts').catch(() => ({ data: { data: { accounts: [] } } })),
        apiClient.get('/deliverability/bounces').catch(() => ({ data: { data: { bounces: [] } } })),
        apiClient.get('/contacts/suppression').catch(() => ({ data: { data: { suppressions: [] } } })),
      ])
      setOverview(ov.data?.data || null)
      setDomains(dom.data?.data?.domains || [])
      setAccounts(acc.data?.data?.accounts || [])
      setBounces(bnc.data?.data?.bounces || [])
      setSuppressions(sup.data?.data?.suppressions || [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const copyDnsValue = (key, value) => {
    navigator.clipboard?.writeText(value)
    setCopiedId(key)
    notify?.('DNS record copied to clipboard.')
    setTimeout(() => setCopiedId(''), 1600)
  }

  const handleAddDomain = async (e) => {
    e.preventDefault()
    if (!newDomain.trim() || busy) return
    setBusy(true)
    try {
      await apiClient.post('/deliverability/domains', { domain: newDomain.trim(), dkimSelector: dkimSelector.trim() || 'selector1' })
      setNewDomain('')
      notify?.('Sender domain added & DNS checked.')
      await loadAll()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to add domain.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyDomain = async (id) => {
    setBusy(true)
    try {
      await apiClient.post(`/deliverability/domains/${id}/verify`)
      notify?.('DNS TXT/CNAME records re-verified.')
      await loadAll()
    } catch (err) {
      notify?.(err.response?.data?.message || 'DNS verification failed.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleAddAccount = async (e) => {
    e.preventDefault()
    if (!newEmail.trim() || busy) return
    setBusy(true)
    try {
      await apiClient.post('/deliverability/accounts', {
        email: newEmail.trim(),
        displayName: newDisplayName.trim(),
        replyToEmail: newReplyTo.trim(),
      })
      setNewEmail('')
      notify?.('Sender account saved.')
      await loadAll()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to save sender account.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleAddSuppression = async (e) => {
    e.preventDefault()
    if (!suppressEmail.trim() || busy) return
    setBusy(true)
    try {
      await apiClient.post('/contacts/suppression', { email: suppressEmail.trim(), reason: suppressReason })
      setSuppressEmail('')
      notify?.('Address added to global suppression list.')
      await loadAll()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not suppress address.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const metrics = overview?.metrics || {}
  const smtp = overview?.smtpHealth || {}

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        eyebrow="EMAIL AUTHENTICATION & SENDER REPUTATION"
        title="Deliverability &amp; Compliance Center"
        subtitle="Manage SPF/DKIM/DMARC sender domains, outbound sender reputation, bounce diagnostics, and dispatch suppression."
        actions={
          <button type="button" className="button button-secondary" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh Metrics
          </button>
        }
      />

      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 18, borderBottom: '1px solid #e2e8f0', paddingBottom: 10, flexWrap: 'wrap' }}>
          {[
            { id: 'overview', label: 'Overview & Health' },
            { id: 'domains', label: `Sender Domains (${domains.length})` },
            { id: 'accounts', label: `Sender Accounts (${accounts.length})` },
            { id: 'bounces', label: `Bounces & Complaints (${bounces.length})` },
            { id: 'suppression', label: `Suppression List (${suppressions.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'button button-primary' : 'button button-secondary'}
              style={{ fontSize: 12.5, padding: '6px 14px' }}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <MetricCard label="Sending Volume" value={metrics.sendingVolume ?? 0} detail={`SMTP Accepted: ${metrics.smtpAcceptanceRatePct ?? 'N/A'}%`} icon={Mail} tone="blue" />
              <MetricCard
                label="Hard Bounce Rate"
                value={`${metrics.hardBounceRatePct ?? 0}%`}
                detail={`${metrics.hardBounces ?? 0} hard · ${metrics.softBounces ?? 0} soft`}
                icon={AlertTriangle}
                tone={(metrics.hardBounceRatePct || 0) >= (overview?.safetyThresholdPct || 10) ? 'amber' : 'green'}
              />
              <MetricCard label="Suppressed Addresses" value={metrics.suppressionTotal ?? suppressions.length} detail={`Blocked at dispatch: ${metrics.suppressedBlockedAtDispatch ?? 0}`} icon={ShieldAlert} tone="amber" />
              <MetricCard label="SMTP Transport Health" value={smtp.mode || 'UNKNOWN'} detail={smtp.host || 'Not configured'} icon={smtp.healthy ? CheckCircle2 : AlertTriangle} tone={smtp.healthy ? 'green' : 'slate'} />
            </div>

            <div style={{ padding: 14, borderRadius: 10, border: '1px solid #bfdbfe', background: '#eff6ff', fontSize: 12.5, color: '#1e3a8a' }}>
              <ShieldCheck size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              <strong>Safety Auto-Pause Guard:</strong> Campaigns exceeding {overview?.safetyThresholdPct ?? 10}% bounce rate (after 10+ sends) automatically pause and quarantine hard-bounced addresses into the global Suppression List.
            </div>
          </div>
        )}

        {tab === 'domains' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <form onSubmit={handleAddDomain} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                aria-label="Sender domain name"
                placeholder="notifications.yourdomain.com"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                style={{ flex: 1, minWidth: 220, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                required
              />
              <input
                aria-label="DKIM selector"
                placeholder="DKIM selector (e.g. selector1)"
                value={dkimSelector}
                onChange={(e) => setDkimSelector(e.target.value)}
                style={{ width: 180, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
              <button type="submit" className="button button-primary" disabled={busy}>
                <Plus size={14} /> Add &amp; Verify DNS
              </button>
            </form>

            {domains.length === 0 ? (
              <EmptyState icon={Globe} title="No sender domains added" description="Add your outbound domain to generate verification TXT instructions and monitor SPF, DKIM, and DMARC." />
            ) : (
              domains.map((d) => (
                <div key={d._id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, background: '#fff' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Globe size={16} color="#2563eb" />
                      <strong style={{ fontSize: 14 }}>{d.domain}</strong>
                      <StatusBadge status={d.verified ? 'VERIFIED' : d.status || 'PENDING'} />
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="button button-secondary" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => handleVerifyDomain(d._id)} disabled={busy}>
                        Re-check DNS
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Delete ${d.domain}`}
                        style={{ color: '#dc2626' }}
                        onClick={async () => { await apiClient.delete(`/deliverability/domains/${d._id}`); notify?.('Domain removed.'); await loadAll() }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, fontSize: 12 }}>
                    <div style={{ padding: 8, borderRadius: 6, background: d.spfValid ? '#f0fdf4' : '#fef2f2' }}>
                      <strong>SPF:</strong> {d.spfValid ? 'Valid' : 'Missing TXT v=spf1'}
                    </div>
                    <div style={{ padding: 8, borderRadius: 6, background: d.dkimValid ? '#f0fdf4' : '#fef2f2' }}>
                      <strong>DKIM ({d.dkimSelector}):</strong> {d.dkimValid ? 'Detected' : 'Missing selector._domainkey'}
                    </div>
                    <div style={{ padding: 8, borderRadius: 6, background: d.dmarcValid ? '#f0fdf4' : '#fef2f2' }}>
                      <strong>DMARC:</strong> {d.dmarcValid ? 'Valid' : 'Missing _dmarc TXT'}
                    </div>
                  </div>
                  <div style={{ marginTop: 10, fontSize: 11.5, color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span>TXT verification token: <code>{d.verificationToken}</code></span>
                    <button type="button" className="button button-secondary" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => copyDnsValue(d._id, d.verificationToken || '')}>
                      {copiedId === d._id ? <Check size={12} /> : <Copy size={12} />} Copy TXT Token
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'accounts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form onSubmit={handleAddAccount} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input aria-label="Sender email" type="email" placeholder="marketing@yourdomain.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={{ flex: 1, minWidth: 200, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} required />
              <input aria-label="Sender display name" placeholder="Display Name" value={newDisplayName} onChange={(e) => setNewDisplayName(e.target.value)} style={{ width: 170, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
              <input aria-label="Reply-To email" type="email" placeholder="Reply-To (optional)" value={newReplyTo} onChange={(e) => setNewReplyTo(e.target.value)} style={{ width: 180, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
              <button type="submit" className="button button-primary" disabled={busy}><Plus size={14} /> Add Sender</button>
            </form>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Sender Email</th><th>Display Name</th><th>Reply-To</th><th>Domain Status</th><th>Daily Quota</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {accounts.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b' }}>No sender accounts configured yet.</td></tr>
                  ) : accounts.map((a) => (
                    <tr key={a._id}>
                      <td><Mail size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />{a.email}</td>
                      <td>{a.displayName}</td>
                      <td>{a.replyToEmail}</td>
                      <td><StatusBadge status={a.verified ? 'VERIFIED' : 'PENDING'} /></td>
                      <td>{a.dailyQuota}/day</td>
                      <td>
                        <button type="button" className="icon-button" aria-label={`Delete ${a.email}`} style={{ color: '#dc2626' }} onClick={async () => { await apiClient.delete(`/deliverability/accounts/${a._id}`); notify?.('Sender removed.'); await loadAll() }}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'bounces' && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Occurred</th><th>Email</th><th>Type</th><th>Diagnostic</th><th>Source</th></tr>
              </thead>
              <tbody>
                {bounces.length === 0 ? (
                  <tr><td colSpan={5} style={{ textAlign: 'center', color: '#64748b' }}>No bounce or complaint events recorded yet.</td></tr>
                ) : bounces.map((b) => (
                  <tr key={b._id}>
                    <td>{new Date(b.occurredAt || b.createdAt).toLocaleString()}</td>
                    <td>{b.email}</td>
                    <td><strong>{b.bounceType}</strong></td>
                    <td style={{ maxWidth: 320, wordBreak: 'break-word' }}>{b.diagnosticCode || '—'}</td>
                    <td>{b.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'suppression' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form onSubmit={handleAddSuppression} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                aria-label="Suppress email address"
                type="email"
                placeholder="email@domain.com to suppress globally"
                value={suppressEmail}
                onChange={(e) => setSuppressEmail(e.target.value)}
                required
                style={{ flex: 1, minWidth: 220, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
              <select
                aria-label="Suppression reason"
                value={suppressReason}
                onChange={(e) => setSuppressReason(e.target.value)}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              >
                <option value="MANUAL_BLOCK">Manual Do-Not-Contact</option>
                <option value="UNSUBSCRIBE">Unsubscribed</option>
                <option value="HARD_BOUNCE">Hard Bounce</option>
                <option value="SPAM_COMPLAINT">Spam Complaint</option>
              </select>
              <button type="submit" className="button button-primary" disabled={busy}>
                <Plus size={14} /> Add to Suppression
              </button>
            </form>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Email / Phone</th><th>Reason</th><th>Source</th><th>Suppressed At</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {suppressions.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#64748b' }}>Suppression list is currently empty.</td></tr>
                  ) : suppressions.map((s) => (
                    <tr key={s._id}>
                      <td><strong>{s.email || s.phone}</strong></td>
                      <td><StatusBadge status={s.reason || 'SUPPRESSED'} /></td>
                      <td>{s.source || 'SYSTEM'}</td>
                      <td>{s.suppressedAt ? new Date(s.suppressedAt).toLocaleString() : '—'}</td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Remove suppression ${s.email || s.phone}`}
                          style={{ color: '#dc2626' }}
                          onClick={async () => {
                            await apiClient.delete(`/contacts/suppression/${s._id}`)
                            notify?.('Removed from suppression list.')
                            await loadAll()
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
