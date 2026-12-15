import { useEffect, useState } from 'react'
import { Activity, Key, PauseCircle, RefreshCw, ShieldAlert, Webhook } from 'lucide-react'
import apiClient from '../../api/client'

export default function AdminOpsPage({ notify, initialTab = 'health', embedded = false }) {
  const [tab, setTab] = useState(initialTab)
  const [health, setHealth] = useState(null)
  const [quotas, setQuotas] = useState(null)
  const [auditLogs, setAuditLogs] = useState([])
  const [apiKeys, setApiKeys] = useState([])
  const [webhooks, setWebhooks] = useState([])
  const [integrations, setIntegrations] = useState(null)
  const [integrationTestResult, setIntegrationTestResult] = useState(null)
  const [testingIntegration, setTestingIntegration] = useState('')
  const [newKeyRaw, setNewKeyRaw] = useState('')
  const [keyName, setKeyName] = useState('')
  const [hookName, setHookName] = useState('')
  const [hookUrl, setHookUrl] = useState('')
  const [loading, setLoading] = useState(true)

  const loadAll = async () => {
    setLoading(true)
    try {
      const [h, q, a, k, w, integ] = await Promise.all([
        apiClient.get('/ops/health').catch(() => ({ data: { data: null } })),
        apiClient.get('/admin/quotas').catch(() => ({ data: { data: null } })),
        apiClient.get('/admin/audit-logs').catch(() => ({ data: { data: { logs: [] } } })),
        apiClient.get('/admin/api-keys').catch(() => ({ data: { data: { keys: [] } } })),
        apiClient.get('/webhooks').catch(() => ({ data: { data: { subscriptions: [] } } })),
        apiClient.get('/ops/integrations').catch(() => ({ data: { data: null } })),
      ])
      setHealth(h.data?.data || null)
      setQuotas(q.data?.data || null)
      setAuditLogs(a.data?.data?.logs || [])
      setApiKeys(k.data?.data?.keys || [])
      setWebhooks(w.data?.data?.subscriptions || [])
      setIntegrations(integ.data?.data || null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const handleEmergencyPause = async () => {
    if (!window.confirm('Immediately pause ALL active and scheduled campaigns in this workspace?')) return
    const res = await apiClient.post('/ops/emergency-pause')
    if (notify) notify(`Emergency pause completed (${res.data?.data?.pausedCount ?? 0} campaigns paused).`)
    await loadAll()
  }

  const handleCreateKey = async (e) => {
    e.preventDefault()
    const res = await apiClient.post('/admin/api-keys', { name: keyName.trim() })
    setNewKeyRaw(res.data?.data?.rawKeyOnce || '')
    setKeyName('')
    await loadAll()
  }

  const handleCreateHook = async (e) => {
    e.preventDefault()
    await apiClient.post('/webhooks', { name: hookName.trim(), targetUrl: hookUrl.trim() })
    setHookName('')
    setHookUrl('')
    await loadAll()
  }

  return (
    <section className="panel" style={{ padding: 20 }}>
      {!embedded ? (
        <>
          <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <span className="eyebrow">ENTERPRISE ADMINISTRATION, SECURITY &amp; MONITORING</span>
              <h1 style={{ margin: '2px 0 0', fontSize: 20 }}>System Ops, Security &amp; Webhooks</h1>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="button button-secondary" style={{ color: '#dc2626', borderColor: '#fca5a5' }} onClick={handleEmergencyPause}>
                <PauseCircle size={14} /> Emergency Pause Campaigns
              </button>
              <button type="button" className="button button-secondary" onClick={loadAll} disabled={loading}>
                <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
              </button>
            </div>
          </header>

          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { id: 'health', label: 'System Health & Quotas' },
              { id: 'integrations', label: 'Integrations Readiness' },
              { id: 'keys', label: `API Keys (${apiKeys.length})` },
              { id: 'webhooks', label: `Webhooks (${webhooks.length})` },
              { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
            ].map((t) => (
              <button key={t.id} type="button" className={tab === t.id ? 'button button-primary' : 'button button-secondary'} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Backend Connectors &amp; Integrations</h2>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>SMTP Transport, IMAP Replies, CRM_Business webhook, and Gyanvi AI status.</p>
          </div>
          <button type="button" className="button button-secondary" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
          </button>
        </div>
      )}

      {tab === 'health' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <Activity size={16} color="#16a34a" /> <strong>Database</strong>
            <div style={{ marginTop: 4, fontSize: 13 }}>{health?.databaseConnected ? 'Connected (MongoDB)' : 'Disconnected'}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <strong>Worker Heartbeat</strong>
            <div style={{ marginTop: 4, fontSize: 12.5 }}>{health?.worker?.running ? 'Active' : 'Stopped'} ({health?.worker?.workerId || '—'})</div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <strong>Queue Backlog</strong>
            <div style={{ marginTop: 4, fontSize: 12.5 }}>Pending: {health?.queue?.pendingBatches ?? 0} • Retries: {health?.queue?.deferredRetries ?? 0}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <strong>Monthly Usage ({quotas?.monthKey || 'Current'})</strong>
            <div style={{ marginTop: 4, fontSize: 12.5 }}>Emails: {quotas?.emailsSentThisMonth ?? 0} / {quotas?.emailsLimit ?? 50000}</div>
          </div>
        </div>
      )}

      {tab === 'integrations' && integrations && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {integrationTestResult && (
            <div style={{ padding: 12, borderRadius: 8, background: integrationTestResult.ok ? '#f0fdf4' : '#fef2f2', border: `1px solid ${integrationTestResult.ok ? '#bbf7d0' : '#fecaca'}`, fontSize: 13 }}>
              <strong>{integrationTestResult.key}: {integrationTestResult.status}</strong> — {integrationTestResult.detail}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {[integrations.crmBusiness, integrations.gyanviAi, integrations.smtp, integrations.imap].filter(Boolean).map((item) => (
              <div key={item.key} style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 13.5 }}>{item.name}</strong>
                  <span className={`badge ${['CONNECTED', 'CONFIGURED', 'LOCAL_FALLBACK'].includes(item.status) ? 'badge-green' : 'badge-amber'}`}>
                    {item.status}
                  </span>
                </div>
                {item.endpointHost && <div style={{ fontSize: 12, color: '#475569' }}>Endpoint: <code>{item.endpointHost}</code></div>}
                {item.modeLabel && <div style={{ fontSize: 12, color: '#475569' }}>{item.modeLabel}</div>}
                {item.missingEnvVars?.length > 0 && (
                  <div style={{ fontSize: 11.5, color: '#b45309' }}>
                    Missing env vars: <code>{item.missingEnvVars.join(', ')}</code>
                  </div>
                )}
                {item.instructions && <div style={{ fontSize: 11.5, color: '#64748b' }}>{item.instructions}</div>}
                {['crm_business', 'gyanvi_ai', 'smtp'].includes(item.key) && (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 12, alignSelf: 'flex-start', marginTop: 4 }}
                    disabled={testingIntegration === item.key}
                    onClick={async () => {
                      setTestingIntegration(item.key)
                      try {
                        const r = await apiClient.post('/ops/integrations/test', { integrationKey: item.key })
                        setIntegrationTestResult(r.data?.data || null)
                        await loadAll()
                      } finally {
                        setTestingIntegration('')
                      }
                    }}
                  >
                    {testingIntegration === item.key ? 'Testing…' : 'Test Connection'}
                  </button>
                )}
              </div>
            ))}
          </div>
          {integrations.recentLogs?.length > 0 && (
            <div>
              <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>Integration Activity Logs</strong>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Timestamp</th><th>Action</th><th>Details</th></tr></thead>
                  <tbody>
                    {integrations.recentLogs.map((l) => (
                      <tr key={l._id}>
                        <td>{new Date(l.createdAt).toLocaleString()}</td>
                        <td>{l.action}</td>
                        <td>{l.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'keys' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form onSubmit={handleCreateKey} style={{ display: 'flex', gap: 8 }}>
            <input placeholder="Key label (e.g. ERP Integration)" value={keyName} onChange={(e) => setKeyName(e.target.value)} required style={{ flex: 1, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <button type="submit" className="button button-primary"><Key size={14} /> Generate API Key</button>
          </form>
          {newKeyRaw && (
            <div style={{ padding: 10, borderRadius: 8, background: '#fef3c7', border: '1px solid #fde68a', fontSize: 12 }}>
              <strong>Copy this secret now — it will not be shown again:</strong> <code>{newKeyRaw}</code>
            </div>
          )}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Name</th><th>Prefix</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {apiKeys.map((k) => (
                  <tr key={k._id}>
                    <td>{k.name}</td>
                    <td><code>{k.keyPrefix}...</code></td>
                    <td>{k.revokedAt ? 'REVOKED' : 'ACTIVE'}</td>
                    <td>{!k.revokedAt && <button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={async () => { await apiClient.delete(`/admin/api-keys/${k._id}`); await loadAll() }}>Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'webhooks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form onSubmit={handleCreateHook} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="Subscription name" value={hookName} onChange={(e) => setHookName(e.target.value)} required style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <input type="url" placeholder="https://crm.gitakshmi.com/api/webhook" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} required style={{ flex: 1, minWidth: 240, padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <button type="submit" className="button button-primary"><Webhook size={14} /> Add Webhook</button>
          </form>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Name</th><th>Target URL</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {webhooks.map((w) => (
                  <tr key={w._id}>
                    <td>{w.name}</td>
                    <td>{w.targetUrl}</td>
                    <td>{w.active ? 'ACTIVE' : 'PAUSED'}</td>
                    <td><button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={async () => { await apiClient.delete(`/webhooks/${w._id}`); await loadAll() }}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>
              {auditLogs.map((l) => (
                <tr key={l._id}>
                  <td>{new Date(l.createdAt).toLocaleString()}</td>
                  <td>{l.actorEmail || l.actorRole}</td>
                  <td><ShieldAlert size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />{l.action}</td>
                  <td>{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
