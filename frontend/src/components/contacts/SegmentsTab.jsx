import { useEffect, useState } from 'react'
import { Filter, Plus, RefreshCw, ShieldAlert, Sparkles, Trash2, Users } from 'lucide-react'
import apiClient from '../../api/client'

const FIELD_OPTIONS = [
  { value: 'name', label: 'Full Name' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'lifecycleStage', label: 'Lead Stage' },
  { value: 'consentStatus', label: 'Subscription Status' },
  { value: 'tags', label: 'Tag' },
  { value: 'groups', label: 'Group' },
  { value: 'companyName', label: 'Company Name' },
  { value: 'designation', label: 'Job Title / Designation' },
  { value: 'industry', label: 'Industry' },
  { value: 'city', label: 'City' },
  { value: 'country', label: 'Country' },
  { value: 'leadScore', label: 'Lead Score' },
  { value: 'createdAt', label: 'Date Added' },
  { value: 'lastEngagedAt', label: 'Last Active Date' },
]

const OPERATOR_OPTIONS = [
  { value: 'equals', label: 'is' },
  { value: 'not_equals', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'gt', label: 'is greater than' },
  { value: 'lt', label: 'is less than' },
  { value: 'between', label: 'is between' },
  { value: 'exists', label: 'has any value' },
  { value: 'not_exists', label: 'is empty' },
  { value: 'within_last_n_days', label: 'is within the last (days)' },
]

const SUBSCRIPTION_VALUE_OPTIONS = [
  { value: 'OPTED_IN', label: 'Subscribed' },
  { value: 'OPTED_OUT', label: 'Unsubscribed' },
  { value: 'UNKNOWN', label: 'Not Confirmed' },
]

const SUPPRESSION_REASON_LABELS = {
  MANUAL_BLOCK: 'Blocked Manually',
  UNSUBSCRIBED: 'Unsubscribed',
  HARD_BOUNCE: 'Invalid / Failed Email',
  INVALID_EMAIL: 'Invalid / Failed Email',
  SPAM_COMPLAINT: 'Marked as Spam',
  CONSENT_REVOKED: 'Unsubscribed',
}

const QUICK_TEMPLATES = [
  {
    id: 'local_leads',
    title: 'Local Leads',
    description: 'Contacts in a specific city who are subscribed',
    defaultName: 'Local Subscribed Leads (Ahmedabad)',
    logic: 'AND',
    groups: [
      {
        logic: 'AND',
        conditions: [
          { field: 'city', operator: 'equals', value: 'Ahmedabad', valueTo: '' },
          { field: 'consentStatus', operator: 'equals', value: 'OPTED_IN', valueTo: '' },
        ],
      },
    ],
  },
  {
    id: 'high_intent',
    title: 'High-Intent Leads',
    description: 'Contacts with a lead score above 50',
    defaultName: 'High-Intent Leads (Score > 50)',
    logic: 'AND',
    groups: [
      {
        logic: 'AND',
        conditions: [
          { field: 'leadScore', operator: 'gt', value: '50', valueTo: '' },
          { field: 'consentStatus', operator: 'equals', value: 'OPTED_IN', valueTo: '' },
        ],
      },
    ],
  },
  {
    id: 'recent_signups',
    title: 'Recent Signups',
    description: 'Contacts added in the last 7 days',
    defaultName: 'Recent Signups (Last 7 Days)',
    logic: 'AND',
    groups: [
      {
        logic: 'AND',
        conditions: [
          { field: 'createdAt', operator: 'within_last_n_days', value: '7', valueTo: '' },
          { field: 'consentStatus', operator: 'equals', value: 'OPTED_IN', valueTo: '' },
        ],
      },
    ],
  },
]

export default function SegmentsTab({ notify }) {
  const [segments, setSegments] = useState([])
  const [suppressionList, setSuppressionList] = useState([])
  const [suppTotal, setSuppTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewMode] = useState('segments') // 'segments' | 'suppression'

  // Smart List Builder state
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rootLogic, setRootLogic] = useState('AND')
  const [groups, setGroups] = useState([
    { logic: 'AND', conditions: [{ field: 'consentStatus', operator: 'equals', value: 'OPTED_IN', valueTo: '' }] },
  ])
  const [previewData, setPreviewData] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [saving, setSaving] = useState(false)

  // Manual Do-Not-Contact form
  const [suppEmail, setSuppEmail] = useState('')
  const [suppReason, setSuppReason] = useState('MANUAL_BLOCK')

  const loadData = async () => {
    setLoading(true)
    try {
      const [segRes, suppRes] = await Promise.all([
        apiClient.get('/contacts/segments'),
        apiClient.get('/contacts/suppression').catch(() => ({ data: { data: { entries: [], total: 0 } } })),
      ])
      setSegments(segRes.data?.data?.segments || [])
      setSuppressionList(suppRes.data?.data?.entries || [])
      setSuppTotal(suppRes.data?.data?.total || 0)
    } catch {
      // Non-fatal
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const applyQuickTemplate = (tpl) => {
    setName(tpl.defaultName)
    setRootLogic(tpl.logic)
    setGroups(tpl.groups.map((g) => ({
      logic: g.logic,
      conditions: g.conditions.map((c) => ({ ...c })),
    })))
    setPreviewData(null)
  }

  const updateCondition = (gIdx, cIdx, patch) => {
    setGroups((prev) =>
      prev.map((g, gi) =>
        gi === gIdx
          ? {
              ...g,
              conditions: g.conditions.map((c, ci) => {
                if (ci !== cIdx) return c
                const updated = { ...c, ...patch }
                if (patch.field === 'consentStatus' && !['OPTED_IN', 'OPTED_OUT', 'UNKNOWN'].includes(updated.value)) {
                  updated.value = 'OPTED_IN'
                  updated.operator = 'equals'
                } else if (patch.field && patch.field !== 'consentStatus' && ['OPTED_IN', 'OPTED_OUT', 'UNKNOWN'].includes(updated.value)) {
                  updated.value = ''
                }
                return updated
              }),
            }
          : g
      )
    )
  }

  const addCondition = (gIdx) => {
    setGroups((prev) =>
      prev.map((g, gi) =>
        gi === gIdx
          ? { ...g, conditions: [...g.conditions, { field: 'city', operator: 'equals', value: '', valueTo: '' }] }
          : g
      )
    )
  }

  const removeCondition = (gIdx, cIdx) => {
    setGroups((prev) =>
      prev.map((g, gi) =>
        gi === gIdx
          ? { ...g, conditions: g.conditions.filter((_, ci) => ci !== cIdx) }
          : g
      ).filter((g) => g.conditions.length > 0)
    )
  }

  const handlePreview = async () => {
    setPreviewBusy(true)
    try {
      const res = await apiClient.post('/contacts/segments/preview', { logic: rootLogic, groups })
      setPreviewData(res.data?.data || null)
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not preview matching contacts.')
    } finally {
      setPreviewBusy(false)
    }
  }

  const handleSaveSegment = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      await apiClient.post('/contacts/segments', { name: name.trim(), description, logic: rootLogic, groups })
      if (notify) notify(`Smart List "${name.trim()}" saved!`)
      setName('')
      setDescription('')
      setPreviewData(null)
      await loadData()
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Failed to save smart list.')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteSegment = async (id) => {
    if (!window.confirm('Delete this saved smart list?')) return
    try {
      await apiClient.delete(`/contacts/segments/${id}`)
      if (notify) notify('Smart list deleted.')
      await loadData()
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not delete smart list.')
    }
  }

  const handleAddSuppression = async (e) => {
    e.preventDefault()
    if (!suppEmail.trim()) return
    try {
      await apiClient.post('/contacts/suppression', { email: suppEmail.trim(), reason: suppReason })
      setSuppEmail('')
      if (notify) notify('Added to Blocked / Unsubscribed List.')
      await loadData()
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not block contact.')
    }
  }

  const handleRemoveSuppression = async (id) => {
    try {
      await apiClient.delete(`/contacts/suppression/${id}`)
      if (notify) notify('Removed from Blocked / Unsubscribed List.')
      await loadData()
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not unblock contact.')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: '#0f172a' }}>Smart Lists &amp; Do-Not-Contact</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            Create auto-updating contact lists and keep unsubscribed or bounced emails protected from future campaigns.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`button ${viewMode === 'segments' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setViewMode('segments')}
          >
            <Filter size={14} /> Smart Lists ({segments.length})
          </button>
          <button
            type="button"
            className={`button ${viewMode === 'suppression' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setViewMode('suppression')}
          >
            <ShieldAlert size={14} /> Blocked / Unsubscribed List ({suppTotal})
          </button>
        </div>
      </div>

      {/* 1-line helper banner above active tab */}
      <div
        style={{
          padding: '10px 14px',
          borderRadius: 8,
          background: viewMode === 'segments' ? '#eff6ff' : '#fffbeb',
          border: `1px solid ${viewMode === 'segments' ? '#bfdbfe' : '#fde68a'}`,
          color: viewMode === 'segments' ? '#1e3a8a' : '#92400e',
          fontSize: 13,
          lineHeight: 1.5,
        }}
      >
        {viewMode === 'segments'
          ? 'Create rule-based lists (e.g., City is Ahmedabad). Matching contacts are added and updated automatically whenever new leads arrive.'
          : 'Contacts who unsubscribed, bounced, or were blocked are saved here. They will automatically be skipped in all future campaigns.'}
      </div>

      {viewMode === 'segments' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Ready-Made Quick Templates */}
          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
              <Sparkles size={15} color="#16a34a" />
              <span>Quick-Start Templates (Click to Fill Automatically)</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyQuickTemplate(tpl)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <strong style={{ fontSize: 13, color: '#0f172a' }}>{tpl.title}</strong>
                  <span style={{ fontSize: 12, color: '#64748b' }}>{tpl.description}</span>
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <form onSubmit={handleSaveSegment} className="panel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong style={{ fontSize: 14.5, color: '#0f172a' }}>Create Smart List</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <input
                  type="text"
                  required
                  aria-label="Smart list name"
                  placeholder="List Name (e.g. Ahmedabad Active Leads)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
                <select
                  aria-label="Rule group match logic"
                  value={rootLogic}
                  onChange={(e) => setRootLogic(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                >
                  <option value="AND">Match ALL rule groups (AND)</option>
                  <option value="OR">Match ANY rule group (OR)</option>
                </select>
              </div>

              {groups.map((grp, gIdx) => (
                <div key={gIdx} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Rule Group #{gIdx + 1}</span>
                    <select
                      aria-label={`Logic for Rule Group ${gIdx + 1}`}
                      value={grp.logic}
                      onChange={(e) =>
                        setGroups((prev) => prev.map((g, gi) => (gi === gIdx ? { ...g, logic: e.target.value } : g)))
                      }
                      style={{ fontSize: 12, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                    >
                      <option value="AND">Match ALL conditions (AND)</option>
                      <option value="OR">Match ANY condition (OR)</option>
                    </select>
                  </div>

                  {grp.conditions.map((c, cIdx) => (
                    <div key={cIdx} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: '#475569', minWidth: cIdx === 0 ? 'auto' : 34 }}>
                        {cIdx === 0 ? 'Include contacts where' : grp.logic}
                      </span>
                      <select
                        aria-label="Contact field"
                        value={c.field}
                        onChange={(e) => updateCondition(gIdx, cIdx, { field: e.target.value })}
                        style={{ flex: '1 1 130px', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#fff' }}
                      >
                        {FIELD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                      </select>
                      <select
                        aria-label="Condition rule"
                        value={c.operator}
                        onChange={(e) => updateCondition(gIdx, cIdx, { operator: e.target.value })}
                        style={{ flex: '1 1 120px', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#fff' }}
                      >
                        {OPERATOR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {!['exists', 'not_exists'].includes(c.operator) && (
                        c.field === 'consentStatus' && ['equals', 'not_equals'].includes(c.operator) ? (
                          <select
                            aria-label="Subscription status value"
                            value={c.value || 'OPTED_IN'}
                            onChange={(e) => updateCondition(gIdx, cIdx, { value: e.target.value })}
                            style={{ flex: '1 1 125px', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#fff' }}
                          >
                            {SUBSCRIPTION_VALUE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            aria-label="Condition value"
                            placeholder={c.operator === 'within_last_n_days' ? 'Number of days (e.g. 7)' : 'Enter value (e.g. Ahmedabad)'}
                            value={c.value}
                            onChange={(e) => updateCondition(gIdx, cIdx, { value: e.target.value })}
                            style={{ flex: '1 1 125px', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                          />
                        )
                      )}
                      {c.operator === 'between' && (
                        <input
                          type="text"
                          aria-label="Upper value"
                          placeholder="and..."
                          value={c.valueTo || ''}
                          onChange={(e) => updateCondition(gIdx, cIdx, { valueTo: e.target.value })}
                          style={{ flex: '1 1 90px', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => removeCondition(gIdx, cIdx)}
                        title="Remove condition"
                        style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer', padding: 4 }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => addCondition(gIdx)}
                    style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', color: '#2563eb', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Add Another Condition
                  </button>
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setGroups((prev) => [...prev, { logic: 'AND', conditions: [{ field: 'leadScore', operator: 'gt', value: '50', valueTo: '' }] }])}
                  >
                    <Plus size={14} /> Add Rule Group
                  </button>
                  <button type="button" className="button button-secondary" disabled={previewBusy} onClick={handlePreview}>
                    <RefreshCw size={14} /> {previewBusy ? 'Checking…' : 'Preview Matching Contacts'}
                  </button>
                </div>
                <button type="submit" className="button button-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save Smart List'}
                </button>
              </div>

              {previewData && (
                <div style={{ padding: 12, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, fontSize: 12.5, color: '#166534' }}>
                  <strong>{previewData.count}</strong> matching contact(s) found right now
                  {previewData.sample?.length > 0 && (
                    <div style={{ marginTop: 6, fontSize: 11.5, color: '#334155' }}>
                      Sample: {previewData.sample.slice(0, 4).map((c) => `${c.name} (${c.email || c.phone})`).join(', ')}
                    </div>
                  )}
                </div>
              )}
            </form>

            <div className="panel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 14.5, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Users size={16} color="#2563eb" /> Saved Smart Lists
              </strong>
              {loading ? (
                <p style={{ fontSize: 12.5, color: '#64748b' }}>Loading smart lists…</p>
              ) : segments.length === 0 ? (
                <p style={{ fontSize: 12.5, color: '#64748b' }}>No smart lists saved yet. Pick a quick-start template above or build your own on the left.</p>
              ) : (
                segments.map((seg) => (
                  <div key={seg._id} style={{ padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>{seg.name}</div>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>
                        {seg.cachedCount ?? 0} contact(s) • {seg.groups?.length || 0} rule group(s)
                      </div>
                    </div>
                    <button type="button" className="icon-button" onClick={() => handleDeleteSegment(seg._id)} style={{ color: '#dc2626' }} title="Delete smart list">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="panel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <form onSubmit={handleAddSuppression} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="email"
              required
              aria-label="Email address to block"
              placeholder="Enter email address to block (e.g. optout@company.com)"
              value={suppEmail}
              onChange={(e) => setSuppEmail(e.target.value)}
              style={{ flex: '1 1 240px', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
            <select
              aria-label="Block reason"
              value={suppReason}
              onChange={(e) => setSuppReason(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
            >
              <option value="MANUAL_BLOCK">Blocked Manually</option>
              <option value="UNSUBSCRIBED">Unsubscribed</option>
              <option value="HARD_BOUNCE">Invalid / Failed Email</option>
              <option value="SPAM_COMPLAINT">Marked as Spam</option>
            </select>
            <button type="submit" className="button button-primary">Block Contact</button>
          </form>

          <div className="table-scroll">
            <table className="logs-table" style={{ width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Email / Phone</th>
                  <th>Reason</th>
                  <th>Source</th>
                  <th>Blocked On</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {suppressionList.map((s) => (
                  <tr key={s._id}>
                    <td><strong>{s.email || s.phone}</strong></td>
                    <td>
                      <span className="status-pill failed">
                        {SUPPRESSION_REASON_LABELS[s.reason] || s.reason}
                      </span>
                    </td>
                    <td>{s.source === 'admin' ? 'Team Member' : s.source || 'Automatic'}</td>
                    <td>{s.suppressedAt ? new Date(s.suppressedAt).toLocaleString() : '—'}</td>
                    <td>
                      <button type="button" className="icon-button" onClick={() => handleRemoveSuppression(s._id)} style={{ color: '#dc2626' }} title="Unblock contact">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {!suppressionList.length && (
                  <tr><td colSpan="5" style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>No blocked or unsubscribed contacts recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
