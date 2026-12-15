import { useEffect, useState } from 'react'
import { BarChart3, Briefcase, ChevronDown, ChevronRight, Link2, Mail, MessageCircle, MessageSquare, MousePointerClick, Send, StickyNote, TrendingUp, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import apiClient from '../api/client'
import { SourceBadge } from './RecipientJourneyModal.jsx'

const TIER_STYLES = {
  'Highly Interested': { bg: '#dcfce7', color: '#166534', border: '#86efac' },
  Warm: { bg: '#fef3c7', color: '#92400e', border: '#fde68a' },
  Passive: { bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' },
  Unengaged: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  'No Campaigns': { bg: '#f1f5f9', color: '#64748b', border: '#e2e8f0' },
}

export default function ContactEngagementModal({ contactId, onClose }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [timelineData, setTimelineData] = useState(null)
  const [noteBody, setNoteBody] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [creatingLead, setCreatingLead] = useState(false)
  const [actionFeedback, setActionFeedback] = useState({ type: '', text: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expandedCampaignId, setExpandedCampaignId] = useState(null)

  const fetchTimeline = () => {
    apiClient
      .get(`/contacts/${contactId}/timeline`)
      .then((res) => setTimelineData(res.data?.data || null))
      .catch(() => {})
  }

  useEffect(() => {
    if (!contactId) return
    let mounted = true
    setLoading(true)
    setError('')
    Promise.all([
      apiClient.get(`/contacts/${contactId}/engagement`),
      apiClient.get(`/contacts/${contactId}/timeline`).catch(() => ({ data: { data: null } })),
    ])
      .then(([engRes, tlRes]) => {
        if (mounted) {
          setData(engRes.data?.data || null)
          setTimelineData(tlRes.data?.data || null)
        }
      })
      .catch((err) => {
        if (mounted) setError(err.response?.data?.message || 'Failed to load contact engagement profile.')
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [contactId])

  const handleAddNote = async (e) => {
    e.preventDefault()
    if (!noteBody.trim() || savingNote) return
    setSavingNote(true)
    setActionFeedback({ type: '', text: '' })
    try {
      await apiClient.post(`/contacts/${contactId}/notes`, { text: noteBody.trim() })
      setNoteBody('')
      setActionFeedback({ type: 'success', text: 'Note saved to contact timeline.' })
      fetchTimeline()
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to save contact note.' })
    } finally {
      setSavingNote(false)
    }
  }

  const handleCreateCrmLead = async () => {
    if (!contact?._id || creatingLead) return
    setCreatingLead(true)
    setActionFeedback({ type: '', text: '' })
    try {
      await apiClient.post('/crm/leads', {
        contactId: contact._id,
        title: `${contact.name || contact.email || 'Contact'} — Campaign Engagement`,
        stage: 'QUALIFIED',
        value: 0,
        notes: `Lead score: ${contact.leadScore ?? 0}. Created from Contact 360 profile.`,
      })
      setActionFeedback({ type: 'success', text: 'CRM lead created and linked to contact.' })
      fetchTimeline()
    } catch (err) {
      setActionFeedback({ type: 'error', text: err.response?.data?.message || 'Could not create CRM lead.' })
    } finally {
      setCreatingLead(false)
    }
  }

  if (!contactId) return null

  const contact = data?.contact
  const summary = data?.summary
  const history = data?.campaignHistory || []
  const upcomingScheduled = data?.upcomingScheduled || []
  const topHyperlinks = summary?.topHyperlinks || []
  const tierMeta = TIER_STYLES[summary?.interestTier || 'Unengaged'] || TIER_STYLES.Unengaged

  return (
    <div className="campaign-modal-backdrop" onClick={onClose} style={{ zIndex: 1150 }}>
      <div className="campaign-modal-content" style={{ maxWidth: 840 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <span className="eyebrow">CONTACT 360° • CAMPAIGN &amp; HYPERLINK ANALYTICS</span>
            <h2>{contact?.name || 'Contact Engagement Profile'}</h2>
            {contact && (
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                {contact.email || 'No email'} • {contact.phone || 'No phone'}
                {Array.isArray(contact.groups) && contact.groups.length > 0 ? ` • Groups: ${contact.groups.join(', ')}` : ''}
                {contact.leadScore !== undefined ? ` • Lead Score: ${contact.leadScore} (${contact.leadCategory || 'UNENGAGED'})` : ''}
                {Array.isArray(contact.productInterests) && contact.productInterests.length > 0 ? ` • Interests: ${contact.productInterests.join(', ')}` : ''}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {summary && (
              <span
                style={{
                  padding: '4px 12px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  background: tierMeta.bg,
                  color: tierMeta.color,
                  border: `1px solid ${tierMeta.border}`,
                }}
              >
                {summary.interestTier} ({summary.interestRatioPct}% Ratio)
              </span>
            )}
            <button type="button" className="close-btn" onClick={onClose} aria-label="Close modal">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16, maxHeight: '76vh', overflowY: 'auto' }}>
          {loading ? (
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Loading complete campaign &amp; hyperlink record…</p>
          ) : error ? (
            <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: 13 }}>{error}</div>
          ) : summary ? (
            <>
              {/* Interest Ratio Banner */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: 12.5 }}>
                  <span style={{ fontWeight: 700, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <TrendingUp size={15} color="#16a34a" />
                    Cross-Campaign Interest Ratio: {summary.campaignsClicked} clicked &amp; {summary.campaignsOpened} opened out of {summary.campaignsSent} campaign(s)
                  </span>
                  <strong style={{ color: '#0f172a', fontSize: 14 }}>{summary.interestRatioPct}%</strong>
                </div>
                <div style={{ height: 8, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(3, summary.interestRatioPct)}%`,
                      background: summary.interestRatioPct >= 60 ? '#16a34a' : summary.interestRatioPct >= 25 ? '#f59e0b' : '#64748b',
                      borderRadius: 999,
                    }}
                  />
                </div>
              </div>

              {/* 5 Summary KPI Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10 }}>
                <div style={{ padding: '10px 12px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: '#64748b', display: 'block' }}>Campaigns Received</span>
                  <strong style={{ fontSize: 20, color: '#0f172a' }}>{summary.campaignsSent}</strong>
                  <div style={{ fontSize: 10.5, color: '#64748b' }}>Email {summary.emailCampaigns} • WA {summary.whatsappCampaigns}</div>
                </div>
                <div style={{ padding: '10px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: '#1d4ed8', display: 'block' }}>Opened ({summary.openRatePct}%)</span>
                  <strong style={{ fontSize: 20, color: '#1e40af' }}>{summary.campaignsOpened}</strong>
                  <div style={{ fontSize: 10.5, color: '#3b82f6' }}>{summary.totalOpens} total opens</div>
                </div>
                <div style={{ padding: '10px 12px', background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: '#7e22ce', display: 'block' }}>Clicked ({summary.clickRatePct}%)</span>
                  <strong style={{ fontSize: 20, color: '#6b21a8' }}>{summary.campaignsClicked}</strong>
                  <div style={{ fontSize: 10.5, color: '#9333ea' }}>{summary.totalHyperlinkClicks} link hits</div>
                </div>
                <div style={{ padding: '10px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: '#15803d', display: 'block' }}>Unique Links Clicked</span>
                  <strong style={{ fontSize: 20, color: '#166534' }}>{topHyperlinks.length}</strong>
                  <div style={{ fontSize: 10.5, color: '#16a34a' }}>Across all campaigns</div>
                </div>
                <div style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8 }}>
                  <span style={{ fontSize: 11, color: '#b91c1c', display: 'block' }}>Deleted / Failed</span>
                  <strong style={{ fontSize: 20, color: '#dc2626' }}>{summary.campaignsDeleted + summary.campaignsFailed}</strong>
                  <div style={{ fontSize: 10.5, color: '#ef4444' }}>Del {summary.campaignsDeleted} • Fail {summary.campaignsFailed}</div>
                </div>
              </div>

              {/* Zoho-style Top Hyperlinks Clicked Across All Campaigns */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '10px 14px', background: '#faf5ff', borderBottom: '1px solid #e9d5ff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#6b21a8', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Link2 size={14} /> Hyperlinks Clicked by This User (All Campaigns)
                  </span>
                  <span style={{ fontSize: 11, color: '#7e22ce', fontWeight: 600 }}>
                    {summary.totalHyperlinkClicks} total click(s)
                  </span>
                </div>
                {topHyperlinks.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="logs-table" style={{ width: '100%', fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th>Hyperlink / CTA</th>
                          <th>Source</th>
                          <th>Total Clicks</th>
                          <th>Campaigns</th>
                          <th>Last Clicked</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topHyperlinks.map((link, idx) => (
                          <tr key={`${link.url}-${idx}`}>
                            <td style={{ maxWidth: 280 }}>
                              <div style={{ fontWeight: 700, color: '#0f172a' }}>{link.label || link.url}</div>
                              <a href={link.url} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: '#2563eb', wordBreak: 'break-all', textDecoration: 'none' }}>
                                {link.url}
                              </a>
                            </td>
                            <td><SourceBadge source={link.source} /></td>
                            <td>
                              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#f3e8ff', color: '#7e22ce', fontWeight: 700 }}>
                                {link.totalClicks}x
                              </span>
                            </td>
                            <td style={{ color: '#334155', fontWeight: 600 }}>{link.campaignsCount}</td>
                            <td style={{ fontSize: 11, color: '#64748b' }}>
                              {link.lastClickedAt ? new Date(link.lastClickedAt).toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, padding: 14, fontSize: 12, color: '#64748b' }}>
                    This user has not clicked any campaign links yet.
                  </p>
                )}
              </div>

              {/* Upcoming Scheduled / Queued Campaign Sends */}
              {upcomingScheduled.length > 0 && (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', borderBottom: '1px solid #fde68a', fontSize: 12.5, fontWeight: 700, color: '#92400e', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>⏳ Upcoming Scheduled &amp; Queued Campaigns ({upcomingScheduled.length})</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 14px' }}>
                    {upcomingScheduled.map((up) => (
                      <div key={up.batchId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, background: '#ffffff', padding: '8px 10px', borderRadius: 8, border: '1px solid #fde68a' }}>
                        <div>
                          <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{up.campaignName}</strong>
                          <div style={{ fontSize: 11.5, color: '#64748b' }}>
                            {up.runLabel || up.triggerType || 'Scheduled Batch'} • {String(up.channel || '').toUpperCase()}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: up.status === 'SCHEDULED' ? '#fef3c7' : '#dbeafe', color: up.status === 'SCHEDULED' ? '#92400e' : '#1d4ed8' }}>
                            {up.status}
                          </span>
                          {up.scheduledFor && (
                            <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                              {new Date(up.scheduledFor).toLocaleString()}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Per-Campaign Breakdown Table */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '10px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: 12.5, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <BarChart3 size={14} color="#2563eb" /> Campaign-by-Campaign Breakdown ({history.length})
                </div>
                {history.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {history.map((item) => {
                      const isExpanded = expandedCampaignId === item.logId
                      return (
                        <div key={item.logId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <button
                            type="button"
                            onClick={() => setExpandedCampaignId(isExpanded ? null : item.logId)}
                            style={{
                              width: '100%',
                              padding: '10px 14px',
                              background: isExpanded ? '#f8fafc' : '#ffffff',
                              border: 'none',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                              {isExpanded ? <ChevronDown size={15} color="#64748b" /> : <ChevronRight size={15} color="#64748b" />}
                              {item.channel === 'whatsapp' ? <MessageCircle size={14} color="#16a34a" /> : <Mail size={14} color="#2563eb" />}
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#0f172a' }}>{item.campaignName}</div>
                                <div style={{ fontSize: 11, color: '#64748b' }}>
                                  Sent: {item.dispatchedAt ? new Date(item.dispatchedAt).toLocaleString() : '—'}
                                  {item.openDevice ? ` • ${item.openDevice}` : ''}
                                </div>
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                              <span className={`status-pill ${item.status?.toLowerCase()}`}>{item.status}</span>
                              <span style={{ fontSize: 11.5, color: '#2563eb', fontWeight: 600 }}>{item.openCount} opens</span>
                              <span style={{ fontSize: 11.5, color: '#7e22ce', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <MousePointerClick size={12} /> {item.clickCount} clicks
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div style={{ padding: '10px 16px 14px 36px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', fontSize: 12 }}>
                              {item.hyperlinks.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <div style={{ fontWeight: 700, color: '#6b21a8', fontSize: 11.5 }}>
                                    Hyperlinks clicked in this campaign:
                                  </div>
                                  {item.hyperlinks.map((hl, idx) => (
                                    <div key={idx} style={{ background: '#ffffff', border: '1px solid #e9d5ff', borderRadius: 6, padding: '6px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                                      <div style={{ minWidth: 0 }}>
                                        <SourceBadge source={hl.source} /> <strong style={{ color: '#0f172a' }}>{hl.label || hl.url}</strong>
                                        <div style={{ fontSize: 11, color: '#2563eb', wordBreak: 'break-all' }}>{hl.url}</div>
                                      </div>
                                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                        <span style={{ padding: '2px 7px', borderRadius: 999, background: '#f3e8ff', color: '#7e22ce', fontWeight: 700, fontSize: 11 }}>
                                          {hl.clickCount}x
                                        </span>
                                        <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 2 }}>
                                          {hl.lastClickedAt ? new Date(hl.lastClickedAt).toLocaleTimeString() : ''}
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: '#64748b' }}>
                                  {item.errorMessage ? `Error: ${item.errorMessage}` : 'No hyperlink clicks recorded in this campaign.'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p style={{ margin: 0, padding: 14, fontSize: 12, color: '#64748b' }}>
                    No campaigns have been sent to this contact yet.
                  </p>
                )}
              </div>

              {/* Contact Notes & Activity Timeline */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', background: '#ffffff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <StickyNote size={14} color="#f59e0b" /> Notes &amp; Activity Timeline
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {contact?.lifecycleStage && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', color: '#334155' }}>
                      Stage: {contact.lifecycleStage}
                    </span>
                  )}
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '4px 10px' }}
                    disabled={creatingLead}
                    onClick={handleCreateCrmLead}
                  >
                    <Briefcase size={12} /> {creatingLead ? 'Creating…' : 'Create CRM Lead'}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '4px 10px' }}
                    onClick={() => {
                      const targetGroup = contact?.groups?.[0]
                      onClose?.()
                      navigate(targetGroup ? `/campaigns/create?groupId=${encodeURIComponent(targetGroup)}` : '/campaigns/create')
                    }}
                  >
                    <Send size={12} /> Target in Campaign
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '4px 10px' }}
                    onClick={() => {
                      const q = contact?.email || contact?.name || ''
                      onClose?.()
                      navigate(q ? `/email-inbox?q=${encodeURIComponent(q)}` : '/email-inbox')
                    }}
                  >
                    <MessageSquare size={12} /> Reply Inbox
                  </button>
                </div>
              </div>
              {actionFeedback.text && (
                <div
                  role={actionFeedback.type === 'error' ? 'alert' : 'status'}
                  style={{
                    marginBottom: 8,
                    padding: '6px 10px',
                    borderRadius: 6,
                    fontSize: 12,
                    background: actionFeedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
                    color: actionFeedback.type === 'error' ? '#b91c1c' : '#166534',
                    border: `1px solid ${actionFeedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
                  }}
                >
                  {actionFeedback.text}
                </div>
              )}
                <form onSubmit={handleAddNote} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <input
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Add internal note about this contact..."
                    style={{ flex: 1, padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                  />
                  <button
                    type="submit"
                    disabled={savingNote || !noteBody.trim()}
                    className="button button-primary"
                    style={{ fontSize: 12, padding: '6px 12px' }}
                  >
                    {savingNote ? 'Saving…' : 'Add Note'}
                  </button>
                </form>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
                  {(timelineData?.timeline || []).length === 0 ? (
                    <div style={{ fontSize: 12, color: '#64748b' }}>No recorded notes or consent events yet.</div>
                  ) : (
                    (timelineData?.timeline || []).slice(0, 15).map((ev, i) => (
                      <div key={i} style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                        <div>
                          <strong style={{ color: '#0f172a' }}>{ev.title}</strong>
                          {(ev.detail || ev.description) ? <div style={{ color: '#475569', fontSize: 11.5 }}>{ev.detail || ev.description}</div> : null}
                        </div>
                        <span style={{ color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ''}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
