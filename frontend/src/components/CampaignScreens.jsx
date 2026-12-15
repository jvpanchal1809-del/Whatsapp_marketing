import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowLeft, ArrowRight, Calendar, Check, CheckCircle2, ChevronDown, ChevronRight,
  Clock, Command, Copy, Download, ExternalLink, Eye, FileText, Folder, Globe, History, Info, Layout, Lock, Mail, MessageCircle,
  MousePointerClick, Palette, Pause, Play, Plus, RefreshCw, RotateCcw, Search, Send, ShieldCheck, Smartphone, Trash2, Users, X,
} from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import apiClient from '../api/client'
import LoadingSkeleton from './LoadingSkeleton.jsx'
import RescheduleCampaignModal from './RescheduleCampaignModal.jsx'
import RecipientJourneyModal, { SourceBadge } from './RecipientJourneyModal.jsx'
import ContactEngagementModal from './ContactEngagementModal.jsx'
import CampaignFollowUpsPanel from './campaigns/CampaignFollowUpsPanel.jsx'
import { makeDefault4LayerSteps } from './campaigns/followUpPresets.js'

function CampaignButton({ children, icon: Icon, variant = 'primary', onClick, className = '', iconClassName = '', disabled = false, type = 'button' }) {
  return (
    <button type={type} className={`button button-${variant} ${className}`} onClick={onClick} disabled={disabled}>
      {Icon && <Icon size={15} className={iconClassName} />}
      {children}
    </button>
  )
}

function CampaignBadge({ status }) {
  let tone = 'neutral'
  if (status === 'COMPLETED' || status === 'Completed') tone = 'green'
  else if (status === 'PROCESSING' || status === 'Sending') tone = 'blue'
  else if (status === 'SCHEDULED' || status === 'PENDING') tone = 'amber'
  else if (status === 'CANCELLED' || status === 'Failed') tone = 'neutral'

  return (
    <span className={`badge badge-${tone}`}>
      <span className="badge-dot" />
      {status}
    </span>
  )
}

function ChannelBadge({ channel }) {
  if (channel === 'both') {
    return (
      <span className="channel-pill both" title="Omnichannel: Email + WhatsApp">
        <Mail size={12} /> + <MessageCircle size={12} /> Omnichannel
      </span>
    )
  }
  if (channel === 'email') {
    return (
      <span className="channel-pill email" title="Email Broadcast">
        <Mail size={12} /> Email
      </span>
    )
  }
  return (
    <span className="channel-pill whatsapp" title="WhatsApp Template Broadcast">
      <MessageCircle size={12} /> WhatsApp
    </span>
  )
}

export function CampaignManagement({ canManage, notify }) {
  const [campaigns, setCampaigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [folderFilter, setFolderFilter] = useState('All')
  const [searchParams] = useSearchParams()
  const [viewMode, setViewMode] = useState(() => (searchParams.get('view') === 'calendar' ? 'calendar' : 'list')) // 'list' | 'calendar'
  const [versionsTarget, setVersionsTarget] = useState(null)
  const [versionsList, setVersionsList] = useState([])
  const [occurrencesTarget, setOccurrencesTarget] = useState(null)
  const [occurrencesList, setOccurrencesList] = useState([])
  const [selectedCampaign, setSelectedCampaign] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [rescheduleTarget, setRescheduleTarget] = useState(null)
  const [cancellingId, setCancellingId] = useState(null)
  const navigate = useNavigate()

  useEffect(() => {
    const v = searchParams.get('view')
    if (v === 'calendar' || v === 'list') setViewMode(v)
  }, [searchParams])

  const fetchCampaigns = async (silent = false) => {
    try {
      if (!silent) setLoading(true)
      const res = await apiClient.get('/campaigns')
      setCampaigns(res.data.data?.campaigns || [])
      setError('')
    } catch (err) {
      if (!silent) setError(err.response?.data?.message || 'Could not load campaigns.')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  const handleManualRefresh = async () => {
    setRefreshing(true)
    try {
      const res = await apiClient.get('/campaigns')
      setCampaigns(res.data.data?.campaigns || [])
      setError('')
      if (notify) notify('Campaign list refreshed.')
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load campaigns.')
    } finally {
      setRefreshing(false)
    }
  }

  // Live auto-refresh polling every 3.5 seconds so opens, clicks, and progress update automatically
  useEffect(() => {
    fetchCampaigns()
    const interval = setInterval(() => {
      fetchCampaigns(true)
    }, 3500)
    return () => clearInterval(interval)
  }, [])

  const handleCancel = async (id, e) => {
    e.stopPropagation()
    if (!window.confirm('Are you sure you want to cancel this in-flight campaign?')) return
    setCancellingId(id)
    try {
      await apiClient.put(`/campaigns/${id}/cancel`)
      if (notify) notify('Campaign cancelled.')
      await fetchCampaigns()
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to cancel campaign.'
      if (notify) notify(msg, 'error')
      else setError(msg)
    } finally {
      setCancellingId(null)
    }
  }

  const handleOpenReschedule = (c, e) => {
    e?.stopPropagation()
    setRescheduleTarget(c)
  }

  const handleClone = async (id, e) => {
    e?.stopPropagation()
    try {
      await apiClient.post(`/campaigns/${id}/clone`)
      if (notify) notify('Campaign cloned as Draft.')
      await fetchCampaigns()
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to clone campaign.'
      if (notify) notify(msg, 'error')
      else setError(msg)
    }
  }

  const handlePauseResume = async (c, e) => {
    e?.stopPropagation()
    const isPaused = c.status === 'PAUSED' || c.status === 'DRAFT'
    const endpoint = isPaused ? `/campaigns/${c._id}/resume` : `/campaigns/${c._id}/pause`
    try {
      await apiClient.put(endpoint)
      if (notify) notify(isPaused ? 'Campaign resumed.' : 'Campaign paused.')
      await fetchCampaigns()
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update campaign status.'
      if (notify) notify(msg, 'error')
      else setError(msg)
    }
  }

  const handleApproveCampaign = async (id, e) => {
    e?.stopPropagation()
    try {
      await apiClient.post(`/campaigns/${id}/approve`, { decision: 'APPROVED', launchNow: true })
      if (notify) notify('Campaign approved and queued.')
      await fetchCampaigns()
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to approve campaign.'
      if (notify) notify(msg, 'error')
      else setError(msg)
    }
  }

  const handleOpenVersions = async (c, e) => {
    e?.stopPropagation()
    setVersionsTarget(c)
    try {
      const res = await apiClient.get(`/campaigns/${c._id}/versions`)
      setVersionsList(res.data?.data?.versions || [])
    } catch {
      setVersionsList([])
    }
  }

  const handleDelete = async (id, e) => {
    e.stopPropagation()
    if (!window.confirm('Delete this campaign and all its tracking records?')) return
    try {
      await apiClient.delete(`/campaigns/${id}`)
      if (notify) notify('Campaign deleted.')
      setCampaigns((prev) => prev.filter((c) => c._id !== id))
      if (selectedCampaign?._id === id || selectedCampaign?.campaign?._id === id) setSelectedCampaign(null)
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to delete campaign.'
      if (notify) notify(msg, 'error')
      else setError(msg)
    }
  }

  const handleOpenDetail = async (c, silent = false) => {
    const campaignId = c._id || c.id || (c.campaign && (c.campaign._id || c.campaign.id))
    if (!campaignId) return

    if (!silent) {
      setSelectedCampaign(c)
      setDetailLoading(true)
    }

    try {
      const res = await apiClient.get(`/campaigns/${campaignId}`, { params: { limit: 2000 } })
      setSelectedCampaign(res.data.data)
      // Silently keep the campaigns list metrics in sync with latest opens & clicks
      setCampaigns((prev) =>
        prev.map((item) =>
          item._id === campaignId
            ? { ...item, ...(res.data.data.campaign || res.data.data) }
            : item
        )
      )
    } catch (err) {
      if (!silent) console.error('Failed to load campaign details:', err)
    } finally {
      if (!silent) setDetailLoading(false)
    }
  }

  const folders = ['All', ...Array.from(new Set(campaigns.map((c) => c.folder || 'General')))]
  const filtered = campaigns.filter((c) => {
    const nameMatch = (c.campaignName || '').toLowerCase().includes(query.toLowerCase())
    const statusMatch = statusFilter === 'All' || c.status === statusFilter.toUpperCase()
    const folderMatch = folderFilter === 'All' || (c.folder || 'General') === folderFilter
    return nameMatch && statusMatch && folderMatch
  })

  // Global Aggregate Metrics
  const totalCampaigns = campaigns.length
  const totalRecipients = campaigns.reduce((acc, c) => acc + (c.metrics?.totalRecipients || 0), 0)
  const totalOpened = campaigns.reduce((acc, c) => acc + (c.metrics?.openCount || 0), 0)
  const totalClicked = campaigns.reduce((acc, c) => acc + (c.metrics?.clickCount || 0), 0)
  const totalSuccess = campaigns.reduce((acc, c) => acc + (c.metrics?.successCount || 0), 0)
  const avgOpenRate = totalSuccess ? ((totalOpened / totalSuccess) * 100).toFixed(1) : '0.0'
  const avgClickRate = totalOpened ? ((totalClicked / totalOpened) * 100).toFixed(1) : '0.0'

  const filters = ['All', 'Draft', 'Pending_Approval', 'Scheduled', 'Processing', 'Partially_Completed', 'Completed', 'Paused']

  return (
    <>
      <section className="campaign-management panel">
        <header className="campaign-management-header">
          <div>
            <p className="eyebrow">MASS MESSAGING ENGINE</p>
            <h1>Campaign & Mass Messaging</h1>
          </div>
          <div className="campaign-header-actions">
            <CampaignButton
              icon={RefreshCw}
              variant="secondary"
              onClick={handleManualRefresh}
              disabled={refreshing}
              iconClassName={refreshing ? 'spinning' : ''}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </CampaignButton>
            {canManage && (
              <CampaignButton icon={Send} onClick={() => navigate('/campaigns/create')}>
                Create new campaign
              </CampaignButton>
            )}
          </div>
        </header>

        {/* Top KPI Metric Cards */}
        <div className="campaign-overview">
          <div className="overview-card">
            <span>Total campaigns</span>
            <strong>{totalCampaigns}</strong>
            <small><Send size={13} /> Across Email & WhatsApp</small>
          </div>
          <div className="overview-card">
            <span>Audience reached</span>
            <strong>{totalRecipients.toLocaleString()}</strong>
            <small><Users size={13} /> Processed: {campaigns.reduce((a, b) => a + (b.metrics?.processedCount || 0), 0).toLocaleString()}</small>
          </div>
          <div className="overview-card">
            <span>Email open rate</span>
            <strong>{avgOpenRate}%</strong>
            <small><Eye size={13} /> {totalOpened.toLocaleString()} total opens</small>
          </div>
          <div className="overview-card">
            <span>Click-through rate</span>
            <strong>{avgClickRate}%</strong>
            <small><MousePointerClick size={13} /> {totalClicked.toLocaleString()} link clicks</small>
          </div>
        </div>

        {error && <p className="campaign-form-error" role="alert" style={{ margin: 18 }}>{error}</p>}

        {/* Campaign List Filter Bar */}
        <div className="campaign-list-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label className="campaign-search" style={{ margin: 0, width: 220 }}>
                <Search size={15} />
                <input
                  aria-label="Search campaigns"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search campaigns..."
                />
              </label>
              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                aria-label="Filter by folder"
                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
              >
                {folders.map((f) => (
                  <option key={f} value={f}>{f === 'All' ? 'All Folders' : `Folder: ${f}`}</option>
                ))}
              </select>
              <button
                type="button"
                className="button button-secondary"
                style={{ fontSize: 12, padding: '6px 10px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => setViewMode((v) => (v === 'list' ? 'calendar' : 'list'))}
              >
                <Calendar size={14} /> {viewMode === 'list' ? 'Calendar View' : 'List View'}
              </button>
            </div>

            <div className="campaign-filters" style={{ margin: 0, padding: 0, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              {filters.map((item) => (
                <button
                  key={item}
                  className={statusFilter === item ? 'campaign-filter-active' : ''}
                  onClick={() => setStatusFilter(item)}
                >
                  {item.replace(/_/g, ' ')}
                  <span>
                    {item === 'All'
                      ? campaigns.length
                      : campaigns.filter((c) => c.status === item.toUpperCase()).length}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {viewMode === 'calendar' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12, padding: '8px 0' }}>
              {filtered
                .slice()
                .sort((a, b) => new Date(a.scheduledAt || a.createdAt) - new Date(b.scheduledAt || b.createdAt))
                .map((c) => (
                  <div
                    key={c._id}
                    onClick={() => handleOpenDetail(c)}
                    style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: '#fff', cursor: 'pointer' }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#2563eb', marginBottom: 4 }}>
                      {new Date(c.scheduledAt || c.createdAt).toLocaleString()}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: '#0f172a', marginBottom: 6 }}>{c.campaignName}</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <CampaignBadge status={c.status} />
                      <ChannelBadge channel={c.channel} />
                      {c.folder && <span style={{ fontSize: 11, color: '#64748b' }}>• {c.folder}</span>}
                    </div>
                  </div>
                ))}
            </div>
          ) : loading ? (
            <LoadingSkeleton variant="cards" label="Loading campaign queue" />
          ) : filtered.length ? (
            <div className="campaign-card-list">
              {filtered.map((c) => {
                const total = c.metrics?.totalRecipients || 0
                const processed = c.metrics?.processedCount || 0
                const success = c.metrics?.successCount || 0
                const failed = c.metrics?.failedCount || 0
                const progress = c.metrics?.progress || 0
                const isRunning = ['PENDING', 'PROCESSING'].includes(c.status)

                return (
                  <article
                    className="campaign-record"
                    key={c._id}
                    onClick={() => handleOpenDetail(c)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="campaign-record-main">
                      <span className="campaign-record-icon">
                        {c.channel === 'email' ? <Mail size={17} /> : <MessageCircle size={17} />}
                      </span>
                      <div className="campaign-record-details">
                        <div className="campaign-name-line">
                          <h3>{c.campaignName}</h3>
                          <CampaignBadge status={c.status} />
                          <ChannelBadge channel={c.channel} />
                          {(c.emailConfig?.templateName || c.whatsappConfig?.templateName) ? (
                            <span className="badge badge-neutral" title="Attached campaign template">
                              Template: {c.emailConfig?.templateName || c.whatsappConfig?.templateName}
                            </span>
                          ) : c.emailConfig?.subject ? (
                            <span className="badge badge-neutral" title="Email subject" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              Subject: {c.emailConfig.subject}
                            </span>
                          ) : null}
                          {c.recurrence?.frequency && c.recurrence.frequency !== 'NONE' && (
                            <span className="badge badge-neutral" title="Recurring schedule">
                              Recurring: {c.recurrence.frequency} {c.recurrence.paused ? '(Paused)' : c.recurrence.cancelledAt ? '(Stopped)' : ''}
                            </span>
                          )}
                          {c.timezoneConfig?.mode === 'RECIPIENT_LOCAL' && (
                            <span className="badge badge-neutral" title="Recipient-local timezone delivery">
                              <Globe size={11} /> Local TZ
                            </span>
                          )}
                          {c.parentCampaignId && c.followUpStepIndex > 0 && (
                            <span className="badge badge-blue" title="Automated behavioral follow-up wave">
                              Wave #{c.followUpStepIndex}: {c.followUpCohort || 'Follow-Up'}
                            </span>
                          )}
                          {Array.isArray(c.followUpSequence) && c.followUpSequence.length > 0 && (
                            <span className="badge badge-green" title="4-Layer behavioral follow-up sequence attached">
                              {c.followUpSequence.length} Follow-Up Wave(s)
                            </span>
                          )}
                          {(c.scheduleRunCount || c.runVersion || 1) > 1 && (
                            <span className="badge badge-neutral" title="Total schedule / reschedule & contact attachment runs">
                              <History size={11} /> {c.scheduleRunCount || c.runVersion} Runs
                            </span>
                          )}
                          {c.pendingScheduleSummary?.pendingRecipientCount > 0 && (
                            <span
                              className="badge badge-amber"
                              style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}
                              title="Waiting contacts scheduled or queued to dispatch"
                            >
                              ⏳ {c.pendingScheduleSummary.pendingRecipientCount} Pending
                              {c.pendingScheduleSummary.nextScheduledFor
                                ? ` • ${new Date(c.pendingScheduleSummary.nextScheduledFor).toLocaleString()}`
                                : ''}
                            </span>
                          )}
                        </div>
                        <div className="campaign-date">
                          <Clock size={13} />
                          {new Date(c.createdAt).toLocaleString()}
                          {c.scheduledAt && ` • Scheduled: ${new Date(c.scheduledAt).toLocaleString()}`}
                          {c.recurrence?.nextRunAt && ` • Next Run: ${new Date(c.recurrence.nextRunAt).toLocaleString()}`}
                        </div>
                      </div>
                    </div>

                    <div className="campaign-total">
                      <strong>{total.toLocaleString()}</strong>
                      <span>RECIPIENTS</span>
                      <small>{success} Sent • {failed} Failed</small>
                    </div>

                    <div className="campaign-results">
                      <div className="campaign-result-legend">
                        <span><b>{progress}%</b> complete</span>
                        <span><b>{c.metrics?.openCount || 0}</b> opens</span>
                      </div>
                      <div className="campaign-delivery-track">
                        <span style={{ width: `${progress}%`, background: isRunning ? '#3b82f6' : '#18b875' }} />
                      </div>
                    </div>

                    <div className="campaign-card-actions" onClick={(e) => e.stopPropagation()}>
                      {canManage && c.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          className="button button-primary"
                          style={{ padding: '6px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onClick={(e) => handleApproveCampaign(c._id, e)}
                        >
                          <CheckCircle2 size={13} /> Approve
                        </button>
                      )}
                      {canManage && ['PENDING', 'SCHEDULED', 'PROCESSING', 'PAUSED', 'DRAFT'].includes(c.status) && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '6px 8px', fontSize: 12 }}
                          title={c.status === 'PAUSED' || c.status === 'DRAFT' ? 'Resume Campaign' : 'Pause Campaign'}
                          onClick={(e) => handlePauseResume(c, e)}
                        >
                          {c.status === 'PAUSED' || c.status === 'DRAFT' ? <Play size={14} /> : <Pause size={14} />}
                        </button>
                      )}
                      {isRunning ? (
                        <button
                          type="button"
                          className="button-icon-cancel"
                          title="Cancel Campaign"
                          disabled={cancellingId === c._id}
                          onClick={(e) => handleCancel(c._id, e)}
                        >
                          <X size={15} />
                        </button>
                      ) : canManage && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '6px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          title="Reschedule Campaign"
                          onClick={(e) => handleOpenReschedule(c, e)}
                        >
                          <Calendar size={14} /> Reschedule
                        </button>
                      )}
                      {canManage && (
                        <>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: '6px 8px', fontSize: 12 }}
                            title="Clone Campaign"
                            onClick={(e) => handleClone(c._id, e)}
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: '6px 8px', fontSize: 12 }}
                            title="Version History"
                            onClick={(e) => handleOpenVersions(c, e)}
                          >
                            <History size={14} />
                          </button>
                          {c.recurrence?.frequency && c.recurrence.frequency !== 'NONE' && (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '6px 9px', fontSize: 12 }}
                              title="Recurring Runs & Controls"
                              onClick={async (e) => {
                                e?.stopPropagation()
                                try {
                                  const res = await apiClient.get(`/campaigns/${c._id}/occurrences`)
                                  setOccurrencesTarget(res.data?.data?.master || c)
                                  setOccurrencesList(res.data?.data?.occurrences || [])
                                } catch {
                                  setOccurrencesTarget(c)
                                  setOccurrencesList([])
                                }
                              }}
                            >
                              <RefreshCw size={13} /> Runs
                            </button>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        className="button-icon-delete"
                        title="Delete Campaign"
                        onClick={(e) => handleDelete(c._id, e)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="campaign-empty">
              <Send size={28} />
              <strong>No campaigns found</strong>
              <span>Create your first automated email or WhatsApp broadcast with batch chunking.</span>
              {canManage && (
                <CampaignButton icon={Plus} onClick={() => navigate('/campaigns/create')}>
                  Create campaign
                </CampaignButton>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Campaign Detail & Log Modal */}
      {selectedCampaign && (
        <CampaignDetailModal
          campaignData={selectedCampaign}
          loading={detailLoading}
          onClose={() => setSelectedCampaign(null)}
          onCancel={handleCancel}
          onRefresh={(silent = true) => handleOpenDetail(selectedCampaign.campaign || selectedCampaign, silent)}
          notify={notify}
        />
      )}

      {/* Reschedule, Template Change & Add New Data Modal */}
      {rescheduleTarget && (
        <RescheduleCampaignModal
          campaign={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onSuccess={async () => {
            if (selectedCampaign?.campaign?._id === rescheduleTarget._id || selectedCampaign?._id === rescheduleTarget._id) {
              setSelectedCampaign(null)
            }
            await fetchCampaigns()
          }}
          notify={notify}
        />
      )}

      {/* Campaign Version History Modal */}
      {versionsTarget && (
        <div className="campaign-modal-backdrop" onClick={() => setVersionsTarget(null)}>
          <div className="campaign-modal-content" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <header className="modal-header">
              <div>
                <span className="eyebrow">IMMUTABLE VERSION SNAPSHOTS</span>
                <h2>{versionsTarget.campaignName}</h2>
              </div>
              <button type="button" className="close-btn" onClick={() => setVersionsTarget(null)}>
                <X size={18} />
              </button>
            </header>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {versionsList.length === 0 ? (
                <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No archived versions recorded yet for this campaign.</p>
              ) : (
                versionsList.map((v) => (
                  <div key={v._id || v.versionNumber} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <strong style={{ fontSize: 13 }}>Version v{v.versionNumber}</strong>
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>{new Date(v.createdAt).toLocaleString()}</span>
                    </div>
                    {v.subject && <div style={{ fontSize: 12, color: '#334155' }}><b>Subject:</b> {v.subject}</div>}
                    {v.notes && <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{v.notes}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recurring Occurrences & Schedule Control Modal */}
      {occurrencesTarget && (
        <div className="campaign-modal-backdrop" onClick={() => setOccurrencesTarget(null)}>
          <div className="campaign-modal-content" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <header className="modal-header">
              <div>
                <span className="eyebrow">RECURRING CAMPAIGN SCHEDULER</span>
                <h2>{occurrencesTarget.campaignName}</h2>
              </div>
              <button type="button" className="close-btn" onClick={() => setOccurrencesTarget(null)}>
                <X size={18} />
              </button>
            </header>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <div style={{ fontSize: 12.5 }}>
                  <strong>Frequency:</strong> {occurrencesTarget.recurrence?.frequency} (every {occurrencesTarget.recurrence?.intervalDays || 1} interval)
                  <br />
                  <span style={{ color: '#64748b' }}>
                    Occurrences spawned: {occurrencesTarget.recurrence?.occurrenceCount || 0}
                    {occurrencesTarget.recurrence?.maxOccurrences ? ` / ${occurrencesTarget.recurrence.maxOccurrences}` : ''}
                    {occurrencesTarget.recurrence?.nextRunAt ? ` • Next Run: ${new Date(occurrencesTarget.recurrence.nextRunAt).toLocaleString()}` : ' • No future runs scheduled'}
                  </span>
                </div>
                {canManage && !occurrencesTarget.recurrence?.cancelledAt && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12 }}
                      onClick={async () => {
                        const isPaused = occurrencesTarget.recurrence?.paused
                        const ep = isPaused ? `/campaigns/${occurrencesTarget._id}/recurrence/resume` : `/campaigns/${occurrencesTarget._id}/recurrence/pause`
                        await apiClient.put(ep)
                        const res = await apiClient.get(`/campaigns/${occurrencesTarget._id}/occurrences`)
                        setOccurrencesTarget(res.data?.data?.master)
                        setOccurrencesList(res.data?.data?.occurrences || [])
                        fetchCampaigns(true)
                        notify?.(isPaused ? 'Recurrence resumed.' : 'Recurrence paused.')
                      }}
                    >
                      {occurrencesTarget.recurrence?.paused ? <><Play size={12} /> Resume Schedule</> : <><Pause size={12} /> Pause Schedule</>}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12, color: '#dc2626', borderColor: '#fca5a5' }}
                      onClick={async () => {
                        await apiClient.put(`/campaigns/${occurrencesTarget._id}/recurrence/cancel`)
                        const res = await apiClient.get(`/campaigns/${occurrencesTarget._id}/occurrences`)
                        setOccurrencesTarget(res.data?.data?.master)
                        fetchCampaigns(true)
                        notify?.('Future recurring occurrences cancelled.')
                      }}
                    >
                      Cancel Future Runs
                    </button>
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Spawned Occurrence Executions ({occurrencesList.length})</h4>
                {occurrencesList.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>No future child occurrences have been spawned yet.</p>
                ) : (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr><th>#</th><th>Execution Name</th><th>Status</th><th>Sent</th><th>Failed</th><th>Dispatched / Created</th></tr>
                      </thead>
                      <tbody>
                        {occurrencesList.map((occ) => (
                          <tr key={occ._id}>
                            <td>{occ.recurrence?.occurrenceIndex || '—'}</td>
                            <td><strong>{occ.campaignName}</strong></td>
                            <td>{occ.status}</td>
                            <td>{occ.metrics?.successCount || 0}</td>
                            <td>{occ.metrics?.failedCount || 0}</td>
                            <td>{new Date(occ.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function CampaignDetailModal({ campaignData, loading, onClose, onCancel, onRefresh, notify }) {
  const navigate = useNavigate()
  const c = campaignData.campaign || campaignData
  const batches = campaignData.batches || []
  const scheduleRuns = campaignData.scheduleRuns || []
  const queuedRecipients = campaignData.queuedRecipients || []
  const logs = campaignData.logs || []
  const serverStats = campaignData.logStats || null
  const linkStats = campaignData.linkStats || []
  const trackingBaseUrl = campaignData.trackingBaseUrl || c.publicBaseUrl || ''
  const [logFilter, setLogFilter] = useState('ALL')
  const [clickedButtonFilter, setClickedButtonFilter] = useState(null)
  const [recipientSearch, setRecipientSearch] = useState('')
  const [deviceFilter, setDeviceFilter] = useState('ALL')
  const [engagementFilter, setEngagementFilter] = useState('ALL')
  const [contact360Id, setContact360Id] = useState(null)
  const [isManualRefreshing, setIsManualRefreshing] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [detailTab, setDetailTab] = useState('audit')
  const [selectedLogIds, setSelectedLogIds] = useState([])
  const [logActionBusyId, setLogActionBusyId] = useState('')
  const [runRecipientsModal, setRunRecipientsModal] = useState(null) // { run, loading, recipients, error, search }
  const [runActionBusyKey, setRunActionBusyKey] = useState('')
  const auditTrailSectionRef = useRef(null)

  const handleOpenRunRecipients = async (run) => {
    const campaignId = c._id || c.id
    if (!campaignId || !run?.runKey) return
    setRunRecipientsModal({ run, loading: true, recipients: [], error: '', search: '' })
    try {
      const res = await apiClient.get(`/campaigns/${campaignId}/runs/${encodeURIComponent(run.runKey)}/recipients`)
      setRunRecipientsModal({
        run,
        loading: false,
        recipients: res.data?.data?.recipients || [],
        error: '',
        search: '',
      })
    } catch (err) {
      setRunRecipientsModal({
        run,
        loading: false,
        recipients: [],
        error: err.response?.data?.message || 'Could not load recipients for this schedule run.',
        search: '',
      })
    }
  }

  const handleCancelRun = async (run) => {
    const campaignId = c._id || c.id
    if (!campaignId || !run?.runKey || runActionBusyKey) return
    if (!window.confirm(`Cancel scheduled run "${run.runLabel}" (${run.queuedCount || run.recipientCount} waiting contacts)? Completed runs will not be affected.`)) return
    setRunActionBusyKey(run.runKey)
    try {
      await apiClient.post(`/campaigns/${campaignId}/runs/${encodeURIComponent(run.runKey)}/cancel`)
      if (notify) notify('Scheduled run cancelled cleanly.')
      if (onRefresh) await onRefresh(true)
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not cancel scheduled run.', 'error')
    } finally {
      setRunActionBusyKey('')
    }
  }

  const handleSendRunNow = async (run) => {
    const campaignId = c._id || c.id
    if (!campaignId || !run?.runKey || runActionBusyKey) return
    setRunActionBusyKey(run.runKey)
    try {
      await apiClient.post(`/campaigns/${campaignId}/runs/${encodeURIComponent(run.runKey)}/send-now`)
      if (notify) notify('Scheduled contacts moved to immediate send queue!')
      if (onRefresh) await onRefresh(true)
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Could not queue run immediately.', 'error')
    } finally {
      setRunActionBusyKey('')
    }
  }

  const jumpToAuditFilter = (targetFilter) => {
    setClickedButtonFilter(null)
    setLogFilter(targetFilter)
    setSelectedLogIds([])
    auditTrailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const [selectedRecipientLog, setSelectedRecipientLog] = useState(null)
  const isRefreshingRef = useRef(false)
  const activeRecipientLog = selectedRecipientLog
    ? (logs.find((item) => item._id === selectedRecipientLog._id) || selectedRecipientLog)
    : null

  // Live real-time polling every 5 seconds when Auto-Refresh is enabled
  useEffect(() => {
    if (!onRefresh || !autoRefresh) return
    const interval = setInterval(async () => {
      if (isRefreshingRef.current) return
      isRefreshingRef.current = true
      try {
        await onRefresh(true) // Silent background update: no unmounting, no layout shift, no animations
      } catch (e) {
        // Silent error suppression on background polling
      } finally {
        isRefreshingRef.current = false
      }
    }, 5000)
    return () => clearInterval(interval)
  }, [onRefresh, autoRefresh])

  const handleDeleteLog = async (log, permanent = false) => {
    if (!log?._id || logActionBusyId) return
    if (permanent && !window.confirm(`Permanently remove audit log for ${log.recipientEmail || log.recipientPhone || 'this recipient'}?`)) {
      return
    }
    setLogActionBusyId(log._id)
    try {
      await apiClient.delete(`/campaigns/logs/${log._id}${permanent ? '?permanent=true' : ''}`)
      setSelectedLogIds((prev) => prev.filter((id) => id !== log._id))
      if (onRefresh) await onRefresh(true)
      if (notify) notify(permanent ? 'Recipient log permanently removed.' : 'Recipient log moved to Deleted.')
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Failed to delete recipient log.')
    } finally {
      setLogActionBusyId('')
    }
  }

  const handleRestoreLog = async (log) => {
    if (!log?._id || logActionBusyId) return
    setLogActionBusyId(log._id)
    try {
      await apiClient.put(`/campaigns/logs/${log._id}/restore`)
      setSelectedLogIds((prev) => prev.filter((id) => id !== log._id))
      if (onRefresh) await onRefresh(true)
      if (notify) notify('Recipient log restored.')
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Failed to restore recipient log.')
    } finally {
      setLogActionBusyId('')
    }
  }

  const handleBulkDeleteLogs = async (permanent = false) => {
    const campaignId = c._id || c.id
    if (!campaignId || !selectedLogIds.length || logActionBusyId) return
    if (permanent && !window.confirm(`Permanently remove ${selectedLogIds.length} deleted log(s)?`)) {
      return
    }
    setLogActionBusyId('BULK')
    try {
      await apiClient.post(`/campaigns/${campaignId}/logs/bulk-delete`, {
        logIds: selectedLogIds,
        permanent,
      })
      setSelectedLogIds([])
      if (onRefresh) await onRefresh(true)
      if (notify) notify(permanent ? 'Selected logs permanently removed.' : 'Selected logs moved to Deleted.')
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Failed to update selected logs.')
    } finally {
      setLogActionBusyId('')
    }
  }

  const handleManualRefresh = async () => {
    if (!onRefresh || isManualRefreshing) return
    setIsManualRefreshing(true)
    try {
      await onRefresh(true)
    } catch (err) {
      console.error('Failed to refresh audit logs:', err)
    } finally {
      setTimeout(() => setIsManualRefreshing(false), 500)
    }
  }

  const handleDownloadReport = () => {
    const escHtml = (value) =>
      String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
    const formatDateTime = (value) => (value ? new Date(value).toLocaleString() : '—')

    const makeBar = (pct) => {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))
      const filled = Math.round(clamped / 5) // 20-segment bar
      return `${'█'.repeat(filled)}${'░'.repeat(20 - filled)} ${clamped}%`
    }

    const totalBase = Math.max(1, totalDispatched)
    const deliveredPct = Math.min(100, Math.round((deliveredCount / totalBase) * 100))
    const deletedPct = Math.min(100, Math.round((filterCounts.DELETED / totalBase) * 100))
    const failedPct = Math.min(100, Math.round((failedCount / totalBase) * 100))

    const funnelRows = [
      { label: 'Total Dispatched', count: totalDispatched, pct: 100, color: '#0f172a', bg: '#f8fafc' },
      { label: 'Delivered / Sent', count: deliveredCount, pct: deliveredPct, color: '#15803d', bg: '#f0fdf4' },
      { label: 'Opened', count: displayOpens, pct: openRatePct, color: '#1d4ed8', bg: '#eff6ff' },
      { label: 'Clicked (CTA / Links)', count: displayClicks, pct: ctrPct, color: '#7e22ce', bg: '#faf5ff' },
      { label: 'Deleted', count: filterCounts.DELETED, pct: deletedPct, color: '#dc2626', bg: '#fef2f2' },
      { label: 'Failed / Bounced', count: failedCount, pct: failedPct, color: '#b91c1c', bg: '#fef2f2' },
    ]

    const statusColors = {
      CLICKED: { bg: '#f3e8ff', fg: '#7e22ce' },
      OPENED: { bg: '#dbeafe', fg: '#1d4ed8' },
      SENT: { bg: '#dcfce7', fg: '#15803d' },
      DELETED: { bg: '#fee2e2', fg: '#dc2626' },
      FAILED: { bg: '#fee2e2', fg: '#b91c1c' },
      SKIPPED: { bg: '#f1f5f9', fg: '#475569' },
      PENDING: { bg: '#fef3c7', fg: '#b45309' },
    }

    const ctaSection = linkStats.length
      ? `
        <tr><td colspan="19" style="height:14px;"></td></tr>
        <tr>
          <td colspan="19" style="background:#6b21a8;color:#ffffff;font-weight:bold;font-size:13pt;padding:8px 10px;">
            Where Users Clicked (CTA &amp; Link Performance Graph)
          </td>
        </tr>
        <tr style="background:#f3e8ff;font-weight:bold;color:#4c1d95;">
          <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;">CTA / Link Label</td>
          <td colspan="4" style="border:1px solid #cbd5e1;padding:6px 8px;">Target URL</td>
          <td style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;">Total Clicks</td>
          <td style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;">Unique Users</td>
          <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;">Click Rate Visual Graph</td>
        </tr>
        ${linkStats
          .map(
            (ls) => `
          <tr>
            <td colspan="3" style="border:1px solid #e2e8f0;padding:6px 8px;font-weight:bold;color:#1e293b;">${escHtml(ls.label || ls.url)}</td>
            <td colspan="4" style="border:1px solid #e2e8f0;padding:6px 8px;color:#2563eb;">${escHtml(ls.url)}</td>
            <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;font-weight:bold;">${ls.totalClicks || 0}</td>
            <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;">${ls.uniqueRecipients || 0}</td>
            <td colspan="3" style="border:1px solid #e2e8f0;padding:6px 8px;font-family:Consolas,monospace;color:#7e22ce;font-weight:bold;">${escHtml(makeBar(ls.clickRatePct || 0))}</td>
          </tr>`
          )
          .join('')}
      `
      : ''

    const recipientRowsHtml = logs
      .map((l) => {
        const isSent = ['SENT', 'OPENED', 'CLICKED', 'DELETED'].includes(l.status) && !l.errorMessage
        const isOpened = ['OPENED', 'CLICKED'].includes(l.status) || (l.openCount || 0) > 0
        const isDeleted = l.status === 'DELETED'
        const clickedLabels = Array.isArray(l.clickedLinks)
          ? l.clickedLinks.map((cl) => cl.label || cl.url).filter(Boolean).join(' | ')
          : ''
        const clickedUrls = Array.isArray(l.clickedLinks)
          ? l.clickedLinks.map((cl) => cl.url).filter(Boolean).join(' | ')
          : ''
        const stStyle = statusColors[l.status] || { bg: '#f1f5f9', fg: '#334155' }

        return `
        <tr>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;font-weight:bold;">${escHtml(l.recipientName || 'Customer')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(l.recipientEmail || '')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;mso-number-format:'\\@';">${escHtml(l.recipientPhone || '')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;">${escHtml((l.channel || '').toUpperCase())}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;background:${stStyle.bg};color:${stStyle.fg};font-weight:bold;">${escHtml(l.status || '')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;">${isSent ? 'Yes' : 'No'}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;">${isOpened ? 'Yes' : 'No'}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;font-weight:bold;">${l.openCount || 0}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(formatDateTime(l.firstOpenedAt))}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(formatDateTime(l.lastOpenedAt))}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(l.openDevice || '—')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(l.openIp || '—')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;font-weight:bold;">${l.clickCount || 0}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;color:#7e22ce;font-weight:bold;">${escHtml(clickedLabels || '—')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;color:#2563eb;">${escHtml(clickedUrls || '—')}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;text-align:center;">${isDeleted ? 'Yes' : 'No'}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(formatDateTime(l.deletedAt))}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;">${escHtml(formatDateTime(l.dispatchedAt))}</td>
          <td style="border:1px solid #e2e8f0;padding:6px 8px;color:#b91c1c;">${escHtml(l.errorMessage || '—')}</td>
        </tr>`
      })
      .join('')

    const excelHtml = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office"
            xmlns:x="urn:schemas-microsoft-com:office:excel"
            xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Campaign Report</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #0f172a; }
          table { border-collapse: collapse; }
        </style>
      </head>
      <body>
        <table>
          <tr>
            <td colspan="19" style="background:#0f172a;color:#ffffff;font-size:15pt;font-weight:bold;padding:12px 14px;">
              Campaign Analytics &amp; Audit Report — ${escHtml(c.campaignName || 'Campaign')}
            </td>
          </tr>
          <tr style="background:#f8fafc;">
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;font-weight:bold;">Channel</td>
            <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;">${escHtml((c.channel || '').toUpperCase())}</td>
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;font-weight:bold;">Status</td>
            <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;">${escHtml(c.status || '')}</td>
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;font-weight:bold;">Exported At</td>
            <td colspan="7" style="border:1px solid #cbd5e1;padding:6px 8px;">${escHtml(new Date().toLocaleString())}</td>
          </tr>
          <tr><td colspan="19" style="height:12px;"></td></tr>
          <tr>
            <td colspan="12" style="background:#1e3a8a;color:#ffffff;font-weight:bold;font-size:12pt;padding:8px 10px;">
              Campaign Engagement Summary &amp; Visual Graph
            </td>
          </tr>
          <tr style="background:#eff6ff;font-weight:bold;color:#1e3a8a;">
            <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;">Metric</td>
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;">Count</td>
            <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;">Rate (%)</td>
            <td colspan="5" style="border:1px solid #cbd5e1;padding:6px 8px;">Visual Progress Graph</td>
          </tr>
          ${funnelRows
            .map(
              (r) => `
            <tr style="background:${r.bg};">
              <td colspan="3" style="border:1px solid #cbd5e1;padding:6px 8px;font-weight:bold;color:${r.color};">${escHtml(r.label)}</td>
              <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;font-weight:bold;font-size:12pt;color:${r.color};">${r.count}</td>
              <td colspan="2" style="border:1px solid #cbd5e1;padding:6px 8px;text-align:center;font-weight:bold;color:${r.color};">${r.pct}%</td>
              <td colspan="5" style="border:1px solid #cbd5e1;padding:6px 8px;font-family:Consolas,monospace;font-weight:bold;color:${r.color};">${escHtml(makeBar(r.pct))}</td>
            </tr>`
            )
            .join('')}
          ${ctaSection}
          <tr><td colspan="19" style="height:14px;"></td></tr>
          <tr>
            <td colspan="19" style="background:#0f766e;color:#ffffff;font-weight:bold;font-size:12pt;padding:8px 10px;">
              Recipient Audit Trail (${logs.length} Recipients)
            </td>
          </tr>
          <tr style="background:#f1f5f9;font-weight:bold;color:#0f172a;">
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Recipient Name</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Email</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Phone</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Channel</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Status</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Sent</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Opened</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Open Count</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">First Opened</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Last Opened</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Device</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">IP Address</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Click Count</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Clicked CTAs</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Clicked URLs</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Deleted</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Deleted At</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Dispatched At</td>
            <td style="border:1px solid #cbd5e1;padding:7px 8px;">Error Message</td>
          </tr>
          ${recipientRowsHtml}
        </table>
      </body>
      </html>
    `

    const blob = new Blob(['\uFEFF', excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const safeName = (c.campaignName || 'campaign')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'campaign'
    const link = document.createElement('a')
    link.href = url
    link.download = `${safeName}-report.xls`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    if (notify) notify('Excel campaign report downloaded.')
  }

  // Dynamic filter counts (prefer full-campaign server aggregation over sliced log page)
  const localCounts = {
    ALL: logs.length,
    SENT: logs.filter((l) => ['SENT', 'OPENED', 'CLICKED'].includes(l.status)).length,
    OPENED: logs.filter((l) => ['OPENED', 'CLICKED'].includes(l.status) || (l.openCount && l.openCount > 0)).length,
    CLICKED: logs.filter((l) => l.status === 'CLICKED' || (l.clickCount && l.clickCount > 0)).length,
    DELETED: logs.filter((l) => l.status === 'DELETED').length,
    FAILED: logs.filter((l) => l.status === 'FAILED').length,
  }

  const hasNormalizedServerStats = serverStats && typeof serverStats.ALL === 'number'
  const fallbackServerOpens = (serverStats?.OPENED || 0) + (serverStats?.CLICKED || 0)
  const fallbackServerDelivered = (serverStats?.SENT || 0) + fallbackServerOpens
  const fallbackServerTotal = serverStats
    ? fallbackServerDelivered + (serverStats?.DELETED || 0) + (serverStats?.FAILED || 0) + (serverStats?.PENDING || 0)
    : 0

  const filterCounts = {
    ALL: hasNormalizedServerStats
      ? Math.max(serverStats.ALL, localCounts.ALL)
      : Math.max(fallbackServerTotal, localCounts.ALL),
    SENT: hasNormalizedServerStats
      ? Math.max(serverStats.SENT, localCounts.SENT)
      : Math.max(fallbackServerDelivered, localCounts.SENT),
    OPENED: hasNormalizedServerStats
      ? Math.max(serverStats.OPENED, localCounts.OPENED)
      : Math.max(fallbackServerOpens, localCounts.OPENED),
    CLICKED: typeof serverStats?.CLICKED === 'number'
      ? Math.max(serverStats.CLICKED, localCounts.CLICKED)
      : localCounts.CLICKED,
    DELETED: typeof serverStats?.DELETED === 'number' ? serverStats.DELETED : localCounts.DELETED,
    FAILED: typeof serverStats?.FAILED === 'number' ? serverStats.FAILED : localCounts.FAILED,
    QUEUED: typeof serverStats?.QUEUED === 'number' ? serverStats.QUEUED : queuedRecipients.length,
  }

  // Real-time dynamic filtering (Status + Clicked Button + Find User + Device + Engagement)
  const auditSourceRows = logFilter === 'QUEUED' ? queuedRecipients : logs
  const filteredLogs = auditSourceRows.filter((l) => {
    if (clickedButtonFilter && logFilter !== 'QUEUED') {
      const hasMatchingClick = Array.isArray(l.clickedLinks) && l.clickedLinks.some((cl) =>
        (clickedButtonFilter.url && cl.url === clickedButtonFilter.url) ||
        (clickedButtonFilter.label && cl.label === clickedButtonFilter.label)
      )
      if (!hasMatchingClick) return false
    }
    if (recipientSearch.trim()) {
      const q = recipientSearch.trim().toLowerCase()
      const hit =
        (l.recipientName || '').toLowerCase().includes(q) ||
        (l.recipientEmail || '').toLowerCase().includes(q) ||
        (l.recipientPhone || '').toLowerCase().includes(q) ||
        (l.messageId || '').toLowerCase().includes(q) ||
        (l.runLabel || '').toLowerCase().includes(q)
      if (!hit) return false
    }
    if (logFilter === 'QUEUED') return true
    if (deviceFilter !== 'ALL' && (l.openDevice || '') !== deviceFilter) {
      return false
    }
    if (engagementFilter === 'REPEAT_OPEN' && (l.openCount || 0) < 2) return false
    if (engagementFilter === 'MULTI_CLICK' && (l.clickCount || 0) < 2) return false
    if (engagementFilter === 'UNOPENED' && (l.status !== 'SENT' || (l.openCount || 0) > 0)) return false

    if (logFilter === 'ALL') return true
    if (logFilter === 'SENT') return ['SENT', 'OPENED', 'CLICKED'].includes(l.status)
    if (logFilter === 'OPENED') return ['OPENED', 'CLICKED'].includes(l.status) || (l.openCount && l.openCount > 0)
    if (logFilter === 'CLICKED') return l.status === 'CLICKED' || (l.clickCount && l.clickCount > 0)
    if (logFilter === 'DELETED') return l.status === 'DELETED'
    if (logFilter === 'FAILED') return l.status === 'FAILED'
    return true
  })

  // Real-time dynamic KPI calculation directly from full campaign metrics/logs
  const displayOpens = filterCounts.OPENED || c.metrics?.openCount || 0
  const displayClicks = filterCounts.CLICKED || c.metrics?.clickCount || 0
  const totalDispatched = Math.max(filterCounts.ALL, c.metrics?.totalRecipients || 0)
  const deliveredCount = filterCounts.SENT || c.metrics?.successCount || 0
  const failedCount = filterCounts.FAILED || c.metrics?.failedCount || 0
  const openRatePct = deliveredCount > 0 ? Math.min(100, Math.round((displayOpens / deliveredCount) * 100)) : 0
  const ctrPct = deliveredCount > 0 ? Math.min(100, Math.round((displayClicks / deliveredCount) * 100)) : 0
  const isLocalTracking = !trackingBaseUrl || /localhost|127\.0\.0\.1/i.test(trackingBaseUrl)
  const apiOrigin = (apiClient.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '') || trackingBaseUrl

  return (
    <div className="campaign-modal-backdrop" onClick={onClose}>
      <div className="campaign-modal-content" style={{ maxWidth: 880 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <span className="eyebrow">CAMPAIGN AUDIT & LOGS</span>
            <h2>{c.campaignName}</h2>
            {(c.emailConfig?.templateName || c.whatsappConfig?.templateName || c.emailConfig?.subject) && (
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#475569' }}>
                {(c.emailConfig?.templateName || c.whatsappConfig?.templateName) ? (
                  <>Attached Template: <strong>{c.emailConfig?.templateName || c.whatsappConfig?.templateName}</strong></>
                ) : (
                  <>Subject: <strong>{c.emailConfig?.subject}</strong></>
                )}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#475569', cursor: 'pointer', userSelect: 'none' }}>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Live Auto-Refresh (5s)
            </label>
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={handleDownloadReport}
              disabled={loading && !logs.length}
              title="Download full campaign report (CSV)"
            >
              <Download size={13} />
              Download Report
            </button>
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => {
                onClose?.()
                navigate(`/reports?campaignId=${encodeURIComponent(c._id || c.id || '')}`)
              }}
              title="Open filtered Reports & Analytics for this campaign"
            >
              Reports
            </button>
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => {
                onClose?.()
                navigate(`/email-inbox?campaignId=${encodeURIComponent(c._id || c.id || '')}`)
              }}
              title="View customer replies for this campaign"
            >
              Replies
            </button>
            <button
              type="button"
              className="button button-secondary"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => {
                onClose?.()
                navigate(`/ab-tests?fromCampaign=${encodeURIComponent(c._id || c.id || '')}`)
              }}
              title="Create A/B test based on this campaign"
            >
              A/B Test
            </button>
            {onRefresh && (
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                onClick={handleManualRefresh}
                disabled={isManualRefreshing}
                title="Refresh live audit data"
              >
                <RefreshCw size={13} className={isManualRefreshing ? 'spinning' : ''} />
                {isManualRefreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            )}
            <button type="button" className="close-btn" onClick={onClose}><X size={18} /></button>
          </div>
        </header>

        {loading && !logs.length && detailTab === 'audit' ? (
          <div style={{ padding: 30 }}><LoadingSkeleton variant="table" label="Loading campaign audit trail..." /></div>
        ) : (
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={detailTab === 'audit' ? 'button button-primary' : 'button button-secondary'}
                style={{ fontSize: 12.5, padding: '6px 12px' }}
                onClick={() => setDetailTab('audit')}
              >
                Recipient Audit &amp; Logs
              </button>
              <button
                type="button"
                className={detailTab === 'runs' ? 'button button-primary' : 'button button-secondary'}
                style={{ fontSize: 12.5, padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                onClick={() => setDetailTab('runs')}
              >
                <History size={13} />
                Schedule &amp; Runs ({scheduleRuns.length || c.runVersion || 1})
                {queuedRecipients.length > 0 && (
                  <span style={{ padding: '1px 6px', borderRadius: 999, background: detailTab === 'runs' ? 'rgba(255,255,255,0.22)' : '#fef3c7', color: detailTab === 'runs' ? '#ffffff' : '#92400e', fontSize: 11, fontWeight: 700 }}>
                    {queuedRecipients.length} pending
                  </span>
                )}
              </button>
              <button
                type="button"
                className={detailTab === 'followups' ? 'button button-primary' : 'button button-secondary'}
                style={{ fontSize: 12.5, padding: '6px 12px' }}
                onClick={() => setDetailTab('followups')}
              >
                4-Layer Follow-Up Waves {Array.isArray(c.followUpSequence) && c.followUpSequence.length ? `(${c.followUpSequence.length})` : ''}
              </button>
            </div>

            {detailTab === 'followups' ? (
              <CampaignFollowUpsPanel campaign={c} notify={notify} onRefreshParent={onRefresh} />
            ) : detailTab === 'runs' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '10px 14px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div>
                    <strong style={{ fontSize: 13.5, color: '#0f172a', display: 'block' }}>
                      Complete Schedule, Reschedule &amp; Contact Attachment History ({scheduleRuns.length || 1})
                    </strong>
                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      Every initial send, reschedule (up to 10+ runs), and newly attached contact batch is preserved here with exact numbers &amp; live status.
                    </span>
                  </div>
                </div>

                {scheduleRuns.length === 0 ? (
                  <div style={{ padding: 24, textAlign: 'center', color: '#64748b', border: '1px dashed #cbd5e1', borderRadius: 10 }}>
                    No schedule runs recorded yet for this campaign.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {scheduleRuns.map((run) => {
                      const isScheduled = run.status === 'SCHEDULED'
                      const isQueued = ['PENDING', 'PROCESSING'].includes(run.status)
                      const statusBg = isScheduled ? '#fef3c7' : isQueued ? '#dbeafe' : run.status === 'CANCELLED' ? '#f1f5f9' : run.status === 'FAILED' ? '#fee2e2' : '#dcfce7'
                      const statusColor = isScheduled ? '#92400e' : isQueued ? '#1d4ed8' : run.status === 'CANCELLED' ? '#64748b' : run.status === 'FAILED' ? '#b91c1c' : '#166534'
                      return (
                        <div
                          key={run.runKey}
                          style={{
                            border: '1px solid',
                            borderColor: isScheduled ? '#fde68a' : '#e2e8f0',
                            borderRadius: 10,
                            padding: '12px 14px',
                            background: isScheduled ? '#fffdf5' : '#ffffff',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: 13.5, color: '#0f172a' }}>{run.runLabel || `Run #${run.runNumber}`}</strong>
                                <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: statusBg, color: statusColor }}>
                                  {isScheduled ? '⏳ SCHEDULED' : isQueued ? '⚡ SENDING / QUEUED' : run.status.replace(/_/g, ' ')}
                                </span>
                                <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: '#f1f5f9', color: '#475569', fontWeight: 600 }}>
                                  {run.recipientCount} Contact{run.recipientCount === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div style={{ fontSize: 12, color: '#475569', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                                <span>
                                  <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                                  {isScheduled && run.scheduledFor
                                    ? `Scheduled for: ${new Date(run.scheduledFor).toLocaleString()}`
                                    : run.executedAt
                                      ? `Executed: ${new Date(run.executedAt).toLocaleString()}`
                                      : `Created: ${new Date(run.createdAt).toLocaleString()}`}
                                </span>
                                {run.templateName && <span>Template: <strong>{run.templateName}</strong></span>}
                                {run.triggeredByName && <span>By: <strong>{run.triggeredByName}</strong></span>}
                              </div>
                              {run.sampleRecipients?.length > 0 && (
                                <div style={{ fontSize: 11.5, color: '#334155', marginTop: 2 }}>
                                  <strong>Contacts:</strong>{' '}
                                  {run.sampleRecipients.map((sr) => sr.phone || sr.email || sr.name).filter(Boolean).join(', ')}
                                  {run.recipientCount > run.sampleRecipients.length ? ` (+${run.recipientCount - run.sampleRecipients.length} more)` : ''}
                                </div>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ fontSize: 12, padding: '5px 10px' }}
                                onClick={() => handleOpenRunRecipients(run)}
                              >
                                View {run.recipientCount} Contact{run.recipientCount === 1 ? '' : 's'} &amp; Numbers
                              </button>
                              {run.canSendNow && (
                                <button
                                  type="button"
                                  className="button button-primary"
                                  style={{ fontSize: 12, padding: '5px 10px' }}
                                  disabled={runActionBusyKey === run.runKey}
                                  onClick={() => handleSendRunNow(run)}
                                >
                                  <Play size={12} /> Send Now
                                </button>
                              )}
                              {run.canCancel && (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ fontSize: 12, padding: '5px 10px', color: '#dc2626', borderColor: '#fca5a5' }}
                                  disabled={runActionBusyKey === run.runKey}
                                  onClick={() => handleCancelRun(run)}
                                >
                                  Cancel Run
                                </button>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))', gap: 8, paddingTop: 6, borderTop: '1px solid #f1f5f9', fontSize: 12 }}>
                            <div><span style={{ color: '#64748b', display: 'block', fontSize: 10.5 }}>Waiting</span><strong>{run.queuedCount || 0}</strong></div>
                            <div><span style={{ color: '#16a34a', display: 'block', fontSize: 10.5 }}>Sent</span><strong style={{ color: '#15803d' }}>{run.sentCount || 0}</strong></div>
                            <div><span style={{ color: '#2563eb', display: 'block', fontSize: 10.5 }}>Opened</span><strong style={{ color: '#1d4ed8' }}>{run.openedCount || 0}</strong></div>
                            <div><span style={{ color: '#7e22ce', display: 'block', fontSize: 10.5 }}>Clicked</span><strong style={{ color: '#7e22ce' }}>{run.clickedCount || 0}</strong></div>
                            <div><span style={{ color: '#dc2626', display: 'block', fontSize: 10.5 }}>Failed</span><strong style={{ color: '#dc2626' }}>{run.failedCount || 0}</strong></div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {runRecipientsModal && (
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: 10, padding: 14, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 13.5, color: '#0f172a', display: 'block' }}>
                          {runRecipientsModal.run?.runLabel} — Exact Contacts &amp; Phone Numbers
                        </strong>
                        <span style={{ fontSize: 11.5, color: '#64748b' }}>
                          {runRecipientsModal.recipients.length} recipient(s) in this run
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="text"
                          value={runRecipientsModal.search}
                          onChange={(e) => setRunRecipientsModal((p) => ({ ...p, search: e.target.value }))}
                          placeholder="Filter name, number, email..."
                          style={{ padding: '5px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' }}
                        />
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11.5, padding: '5px 10px' }}
                          onClick={() => setRunRecipientsModal(null)}
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    {runRecipientsModal.loading ? (
                      <LoadingSkeleton variant="table" label="Loading run recipients..." />
                    ) : runRecipientsModal.error ? (
                      <div style={{ color: '#dc2626', fontSize: 12.5 }}>{runRecipientsModal.error}</div>
                    ) : (
                      <div className="table-scroll" style={{ maxHeight: 260, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                        <table className="logs-table" style={{ width: '100%' }}>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Name</th>
                              <th>Phone / WhatsApp</th>
                              <th>Email</th>
                              <th>Status / Scheduled For</th>
                              <th>Opens / Clicks</th>
                            </tr>
                          </thead>
                          <tbody>
                            {runRecipientsModal.recipients
                              .filter((rec) => {
                                const q = (runRecipientsModal.search || '').trim().toLowerCase()
                                if (!q) return true
                                return `${rec.name} ${rec.phone} ${rec.email} ${rec.status}`.toLowerCase().includes(q)
                              })
                              .map((rec, idx) => (
                                <tr key={`${rec.contactId || rec.email || rec.phone}-${idx}`}>
                                  <td>{idx + 1}</td>
                                  <td><strong>{rec.name || 'Recipient'}</strong></td>
                                  <td>{rec.phone || '—'}</td>
                                  <td>{rec.email || '—'}</td>
                                  <td>
                                    <CampaignBadge status={rec.status} />
                                    {rec.status === 'SCHEDULED' && rec.scheduledFor && (
                                      <small style={{ display: 'block', color: '#92400e', fontSize: 11 }}>
                                        {new Date(rec.scheduledFor).toLocaleString()}
                                      </small>
                                    )}
                                  </td>
                                  <td>{rec.openCount || 0} opens • {rec.clickCount || 0} clicks</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
            {isLocalTracking && c.channel !== 'whatsapp' && (
              <div style={{ background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', padding: '10px 14px', borderRadius: 8, fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>
                  Tracking URL is pointing to <code>{trackingBaseUrl || 'localhost'}</code>. Gmail/Zoho image proxies cannot reach localhost — use a public HTTPS tunnel (ngrok / Cloudflare Tunnel) for live webmail tracking, or use <strong>Test Open</strong> below for local verification.
                </span>
              </div>
            )}

            {/* Clickable KPI Summary Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
              {[
                { key: 'ALL', label: 'Total Dispatched', count: totalDispatched, bg: '#f8fafc', border: '#e2e8f0', activeBorder: '#0f172a', labelColor: '#64748b', countColor: '#0f172a' },
                { key: 'SENT', label: 'Delivered', count: deliveredCount, bg: '#f0fdf4', border: '#bbf7d0', activeBorder: '#16a34a', labelColor: '#166534', countColor: '#15803d' },
                { key: 'OPENED', label: `Opened (${openRatePct}%)`, count: displayOpens, bg: '#eff6ff', border: '#bfdbfe', activeBorder: '#2563eb', labelColor: '#1d4ed8', countColor: '#1e40af' },
                { key: 'CLICKED', label: `Clicked (${ctrPct}%)`, count: displayClicks, bg: '#faf5ff', border: '#e9d5ff', activeBorder: '#7c3aed', labelColor: '#7e22ce', countColor: '#9333ea' },
                { key: 'DELETED', label: 'Deleted', count: filterCounts.DELETED, bg: '#fef2f2', border: '#fecaca', activeBorder: '#dc2626', labelColor: '#b91c1c', countColor: '#dc2626' },
                { key: 'FAILED', label: 'Failed / Bounced', count: failedCount, bg: '#fef2f2', border: '#fecaca', activeBorder: '#dc2626', labelColor: '#b91c1c', countColor: '#dc2626' },
              ].map((card) => {
                const isActive = logFilter === card.key && !clickedButtonFilter
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => jumpToAuditFilter(card.key)}
                    title={`Filter audit trail by ${card.label}`}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      background: card.bg,
                      border: isActive ? `2px solid ${card.activeBorder}` : `1px solid ${card.border}`,
                      borderRadius: 8,
                      cursor: 'pointer',
                      boxShadow: isActive ? '0 4px 12px rgba(15, 23, 42, 0.08)' : 'none',
                      transition: 'transform 0.14s ease, box-shadow 0.14s ease',
                    }}
                  >
                    <div style={{ fontSize: 11, color: card.labelColor, fontWeight: isActive ? 700 : 500, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span>{card.label}</span>
                      <span style={{ fontSize: 10, opacity: isActive ? 1 : 0.6 }}>→</span>
                    </div>
                    <strong style={{ fontSize: 18, color: card.countColor, display: 'block', marginTop: 2 }}>{card.count}</strong>
                  </button>
                )
              })}
            </div>

            {/* CTA & Link Click Breakdown */}
            {linkStats.length > 0 && (
              <div style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#6b21a8', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <MousePointerClick size={14} />
                    Where Users Clicked (CTA & Links)
                  </span>
                  <span style={{ fontSize: 11, color: '#7e22ce' }}>
                    {linkStats.reduce((sum, item) => sum + (item.totalClicks || 0), 0)} total click(s)
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {linkStats.map((item, idx) => {
                    const isSelectedBtn = clickedButtonFilter &&
                      clickedButtonFilter.url === item.url &&
                      clickedButtonFilter.label === item.label
                    return (
                    <button
                      type="button"
                      key={`${item.url}-${item.label}-${idx}`}
                      onClick={() => {
                        setClickedButtonFilter(isSelectedBtn ? null : { url: item.url, label: item.label })
                        setSelectedLogIds([])
                      }}
                      style={{
                        background: isSelectedBtn ? '#faf5ff' : '#ffffff',
                        border: isSelectedBtn ? '2px solid #9333ea' : '1px solid #f3e8ff',
                        borderRadius: 8,
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                      title="Click to filter recipients who pressed this button/link"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                            <SourceBadge source={item.source} />
                            <span style={{ fontSize: 12, fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.label}
                            </span>
                          </div>
                          <span
                            style={{ fontSize: 11, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}
                            title={item.url}
                          >
                            {item.url}
                          </span>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#7e22ce' }}>
                            {item.totalClicks} click{item.totalClicks === 1 ? '' : 's'}
                          </span>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            {item.uniqueRecipients} user{item.uniqueRecipients === 1 ? '' : 's'} ({item.clickRatePct}%)
                          </div>
                        </div>
                      </div>
                      <div style={{ height: 4, background: '#f3e8ff', borderRadius: 999, overflow: 'hidden', width: '100%' }}>
                        <div style={{ height: '100%', width: `${Math.max(4, item.clickRatePct || 0)}%`, background: '#9333ea', borderRadius: 999 }} />
                      </div>
                    </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Recipient Logs Table */}
            <div className="modal-section" ref={auditTrailSectionRef}>
              <div className="logs-header-bar">
                <h3>
                  Recipient Audit Trail ({clickedButtonFilter ? filteredLogs.length : (filterCounts[logFilter] ?? filteredLogs.length)})
                  {clickedButtonFilter && (
                    <button
                      type="button"
                      onClick={() => setClickedButtonFilter(null)}
                      style={{
                        marginLeft: 8,
                        padding: '2px 8px',
                        fontSize: 11,
                        fontWeight: 600,
                        borderRadius: 999,
                        border: '1px solid #d8b4fe',
                        background: '#f3e8ff',
                        color: '#7e22ce',
                        cursor: 'pointer',
                      }}
                    >
                      Button: {clickedButtonFilter.label} ×
                    </button>
                  )}
                  {!clickedButtonFilter && filteredLogs.length < (filterCounts[logFilter] ?? 0) && (
                    <span style={{ fontSize: 11.5, fontWeight: 500, color: '#64748b', marginLeft: 6 }}>
                      • Showing {filteredLogs.length} of {filterCounts[logFilter]}
                    </span>
                  )}
                </h3>
                <div className="log-filters">
                  {['ALL', 'SENT', 'OPENED', 'CLICKED', 'DELETED', 'FAILED', ...(queuedRecipients.length ? ['QUEUED'] : [])].map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={logFilter === st ? 'active' : ''}
                      onClick={() => {
                        setLogFilter(st)
                        setSelectedLogIds([])
                      }}
                    >
                      {st === 'QUEUED' ? 'SCHEDULED / QUEUED' : st} ({filterCounts[st] ?? 0})
                    </button>
                  ))}
                </div>
              </div>

              {queuedRecipients.length > 0 && logFilter !== 'QUEUED' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 12px', marginBottom: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12, color: '#92400e' }}>
                  <span>
                    ⏳ <strong>{queuedRecipients.length}</strong> recipient(s) are currently <strong>Scheduled or Queued</strong> to send (including newly added contacts).
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 11.5, padding: '3px 9px' }}
                      onClick={() => setLogFilter('QUEUED')}
                    >
                      Show {queuedRecipients.length} Waiting Numbers
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 11.5, padding: '3px 9px' }}
                      onClick={() => setDetailTab('runs')}
                    >
                      View Schedule History
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10, padding: '8px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                  <input
                    type="text"
                    value={recipientSearch}
                    onChange={(e) => setRecipientSearch(e.target.value)}
                    placeholder="Find user by name, email, or phone..."
                    style={{ width: '100%', padding: '6px 10px 6px 30px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: '#ffffff' }}
                  />
                </div>
                <select
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff', color: '#334155' }}
                >
                  <option value="ALL">All Devices</option>
                  <option value="Desktop">Desktop</option>
                  <option value="Mobile">Mobile</option>
                  <option value="Tablet">Tablet</option>
                  <option value="Webmail Proxy">Webmail Proxy</option>
                </select>
                <select
                  value={engagementFilter}
                  onChange={(e) => setEngagementFilter(e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, background: '#ffffff', color: '#334155' }}
                >
                  <option value="ALL">All Engagement</option>
                  <option value="REPEAT_OPEN">Repeat Openers (2x+)</option>
                  <option value="MULTI_CLICK">Multi-Link Clickers (2+ Clicks)</option>
                  <option value="UNOPENED">Delivered, Not Opened</option>
                </select>
                {(recipientSearch || deviceFilter !== 'ALL' || engagementFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                    onClick={() => {
                      setRecipientSearch('')
                      setDeviceFilter('ALL')
                      setEngagementFilter('ALL')
                    }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {selectedLogIds.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', marginBottom: 8, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, fontSize: 12 }}>
                  <span style={{ color: '#991b1b', fontWeight: 600 }}>{selectedLogIds.length} recipient log(s) selected</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {logFilter === 'DELETED' ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: '4px 10px', fontSize: 12, color: '#dc2626', borderColor: '#fca5a5' }}
                        disabled={logActionBusyId === 'BULK'}
                        onClick={() => handleBulkDeleteLogs(true)}
                      >
                        <Trash2 size={13} /> Remove Permanently
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: '4px 10px', fontSize: 12, color: '#dc2626', borderColor: '#fca5a5' }}
                        disabled={logActionBusyId === 'BULK'}
                        onClick={() => handleBulkDeleteLogs(false)}
                      >
                        <Trash2 size={13} /> Move Selected to Deleted
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="table-scroll" style={{ maxHeight: 280 }}>
                <table className="logs-table">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>
                        <input
                          type="checkbox"
                          aria-label="Select all visible logs"
                          checked={filteredLogs.length > 0 && filteredLogs.every((l) => selectedLogIds.includes(l._id))}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedLogIds(filteredLogs.map((l) => l._id))
                            else setSelectedLogIds([])
                          }}
                        />
                      </th>
                      <th>Recipient</th>
                      <th>Channel</th>
                      <th>Status</th>
                      <th>Engagement</th>
                      <th>Dispatched</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((l) => (
                      <tr
                        key={l._id}
                        onClick={() => {
                          if (l.isQueuedPreview) {
                            setDetailTab('runs')
                            return
                          }
                          setSelectedRecipientLog(l)
                        }}
                        style={{ cursor: 'pointer' }}
                        title={l.isQueuedPreview ? 'View schedule run batch details' : 'Click to view full tracking details'}
                      >
                          <td onClick={(e) => e.stopPropagation()}>
                            {!l.isQueuedPreview && (
                              <input
                                type="checkbox"
                                aria-label={`Select log for ${l.recipientEmail || l.recipientName || 'recipient'}`}
                                checked={selectedLogIds.includes(l._id)}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedLogIds((prev) => [...prev, l._id])
                                  else setSelectedLogIds((prev) => prev.filter((id) => id !== l._id))
                                }}
                              />
                            )}
                          </td>
                          <td>
                            <strong>{l.recipientName || 'Customer'}</strong>
                            <small>{l.recipientPhone ? (l.recipientEmail ? `${l.recipientPhone} • ${l.recipientEmail}` : l.recipientPhone) : l.recipientEmail}</small>
                          </td>
                          <td>{l.channel?.toUpperCase()}</td>
                          <td><span className={`status-pill ${l.status?.toLowerCase()}`}>{l.status}</span></td>
                          <td>
                            {l.isQueuedPreview && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: '#92400e', fontWeight: 600 }}>
                                  {l.runLabel || (l.status === 'SCHEDULED' ? 'Scheduled Batch' : 'Waiting in Queue')}
                                </span>
                                {l.scheduledFor && (
                                  <small style={{ color: '#64748b', fontSize: 11 }}>
                                    Target: {new Date(l.scheduledFor).toLocaleString()}
                                  </small>
                                )}
                              </div>
                            )}
                            {!l.isQueuedPreview && l.status === 'CLICKED' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <span style={{ color: '#9333ea', fontWeight: 600 }}>
                                  Clicked ({l.clickCount}x){l.openDevice ? ` • ${l.openDevice}` : ''}
                                </span>
                                {Array.isArray(l.clickedLinks) && l.clickedLinks.length > 0 && (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                    {Array.from(new Set(l.clickedLinks.map((cl) => cl.label || cl.url).filter(Boolean))).map((cta, idx) => (
                                      <span
                                        key={`${l._id}-cta-${idx}`}
                                        style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#f3e8ff', color: '#7e22ce', border: '1px solid #e9d5ff', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                        title={cta}
                                      >
                                        {cta}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {l.lastOpenedAt && (
                                  <small style={{ color: '#64748b', fontSize: 11 }}>
                                    Last: {new Date(l.lastOpenedAt).toLocaleTimeString()}
                                  </small>
                                )}
                              </div>
                            )}
                            {l.status === 'OPENED' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: '#2563eb', fontWeight: 600 }}>
                                  Opened ({l.openCount}x){l.openDevice ? ` • ${l.openDevice}` : ''}
                                </span>
                                {l.firstOpenedAt && (
                                  <small style={{ color: '#64748b', fontSize: 11 }}>
                                    First: {new Date(l.firstOpenedAt).toLocaleTimeString()}
                                    {l.lastOpenedAt && l.openCount > 1 ? ` • Last: ${new Date(l.lastOpenedAt).toLocaleTimeString()}` : ''}
                                  </small>
                                )}
                              </div>
                            )}
                            {l.status === 'SENT' && <span>Delivered</span>}
                            {l.status === 'DELETED' && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: '#dc2626', fontWeight: 600 }}>Deleted</span>
                                {l.deletedAt && (
                                  <small style={{ color: '#64748b', fontSize: 11 }}>
                                    At: {new Date(l.deletedAt).toLocaleTimeString()}
                                  </small>
                                )}
                              </div>
                            )}
                            {!l.isQueuedPreview && l.status === 'FAILED' && <span style={{ color: '#dc2626' }}>{l.errorMessage || 'Failed'}</span>}
                          </td>
                          <td>{l.isQueuedPreview ? (l.scheduledFor ? new Date(l.scheduledFor).toLocaleString() : 'Queued') : (l.dispatchedAt ? new Date(l.dispatchedAt).toLocaleTimeString() : '—')}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {l.isQueuedPreview ? (
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={() => setDetailTab('runs')}
                                  title="Manage this scheduled batch in Schedule & Runs"
                                >
                                  View Run
                                </button>
                              ) : l.status === 'DELETED' ? (
                                <>
                                  <button
                                    type="button"
                                    className="button button-secondary"
                                    style={{ padding: '4px 8px', fontSize: 11 }}
                                    disabled={logActionBusyId === l._id}
                                    onClick={() => handleRestoreLog(l)}
                                    title="Restore log"
                                  >
                                    <RotateCcw size={12} /> Restore
                                  </button>
                                  <button
                                    type="button"
                                    className="button-icon-delete"
                                    disabled={logActionBusyId === l._id}
                                    onClick={() => handleDeleteLog(l, true)}
                                    title="Remove permanently"
                                    aria-label="Remove log permanently"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="button-icon-delete"
                                  disabled={logActionBusyId === l._id}
                                  onClick={() => handleDeleteLog(l, false)}
                                  title="Move log to Deleted"
                                  aria-label="Move log to Deleted"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                    ))}
                    {!filteredLogs.length && (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: 20, color: '#475569' }}>
                          {(filterCounts[logFilter] ?? 0) > 0
                            ? `${filterCounts[logFilter]} ${logFilter} record(s) exist in the database, but the running backend only returned the latest ${logs.length} logs. Restart/deploy the backend server to view all rows.`
                            : 'No logs matching this filter.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Recipient Hyperlink & Journey Sub-Modal */}
      {activeRecipientLog && (
        <RecipientJourneyModal
          initialLog={activeRecipientLog}
          onClose={() => setSelectedRecipientLog(null)}
          onOpenContact360={(cid) => {
            setSelectedRecipientLog(null)
            setContact360Id(cid)
          }}
        />
      )}

      {/* Contact 360° Cross-Campaign Engagement Modal */}
      {contact360Id && (
        <ContactEngagementModal
          contactId={contact360Id}
          onClose={() => setContact360Id(null)}
        />
      )}
    </div>
  )
}

function stripHtml(html) {
  if (!html) return ''
  const cleaned = String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '')
  const tempEl = document.createElement('div')
  tempEl.innerHTML = cleaned
  tempEl.querySelectorAll('style, script, head, title, meta, link').forEach((el) => el.remove())
  tempEl.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || ''
    const text = (a.innerText || a.textContent || '').trim()
    if (/^https?:\/\//i.test(href) && text && !text.includes(href)) {
      a.textContent = `🔗 ${text}: ${href}`
    }
  })
  return (tempEl.innerText || tempEl.textContent || '').replace(/\n\s*\n\s*\n/g, '\n\n').trim()
}

function extractHtmlImages(html) {
  if (!html) return []
  const tempEl = document.createElement('div')
  tempEl.innerHTML = String(html)
  const imgs = []
  tempEl.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || ''
    if (src && !src.includes('/track/open/') && (src.startsWith('http') || src.startsWith('data:image/'))) {
      imgs.push(src)
    }
  })
  return imgs
}

function cleanLeakedCssText(text) {
  if (!text) return ''
  return String(text)
    .replace(/@media[\s\S]*$/gi, '')
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim()
}

function formatWhatsAppMessageFromTemplate(tmpl) {
  if (!tmpl) return ''
  const wa = tmpl.whatsappContent
  const hasLeakedCss = wa?.body && (wa.body.includes('@media') || wa.body.includes('.u-row'))
  if (wa && !hasLeakedCss && (wa.header || wa.body || wa.footer || (wa.buttons && wa.buttons.length > 0))) {
    const parts = []
    if (wa.header && wa.header.trim()) {
      parts.push(`*${wa.header.trim()}*`)
    }
    if (wa.body && wa.body.trim()) {
      parts.push(wa.body.trim())
    }
    if (wa.footer && wa.footer.trim()) {
      parts.push(`_${wa.footer.trim()}_`)
    }
    if (wa.buttons && wa.buttons.length > 0) {
      const btnLines = wa.buttons.map((b) => {
        const text = typeof b === 'string' ? b : b.text
        const url = b.url ? ` (${b.url})` : ''
        return `👉 ${text}${url}`
      })
      parts.push(btnLines.join('\n'))
    }
    return parts.join('\n\n')
  }

  const plain = stripHtml(tmpl.htmlContent)
  return tmpl.subject ? `*${tmpl.subject}*\n\n${plain}` : plain
}

function WhatsAppPhonePreview({ headerText, bodyText, footerText, buttons, images = [], emptyNotice = 'Select a template to view phone preview.' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
      <div className="smartphone-shell" style={{ margin: '0 auto', width: 320, maxWidth: '100%' }}>
        <div className="phone-notch" />
        <div className="phone-screen" style={{ minHeight: 450, background: '#efeae2' }}>
          <div className="wa-chat-header">
            <div className="wa-avatar">Git</div>
            <div>
              <strong>Gitakshmi Marketing</strong>
              <small>Verified Business Account</small>
            </div>
          </div>
          <div className="wa-chat-body" style={{ flex: 1, padding: '14px 12px', justifyContent: 'flex-start', overflowY: 'auto' }}>
            {bodyText || headerText || images.length > 0 ? (
              <div className="wa-message-bubble" style={{ width: '100%', boxSizing: 'border-box' }}>
                {images.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    {images.map((src, idx) => (
                      <img
                        key={idx}
                        src={src}
                        alt="Template media"
                        style={{ width: '100%', maxHeight: 160, objectFit: 'cover', borderRadius: 6, border: '1px solid #e2e8f0' }}
                      />
                    ))}
                  </div>
                )}
                {headerText && (
                  <div className="wa-bubble-header" style={{ fontSize: 13, fontWeight: 700, color: '#111827', marginBottom: 6 }}>
                    {headerText
                      .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                      .replace(/\{\{company\}\}/gi, 'Gitakshmi Group')
                      .replace(/\{\{1\}\}/gi, 'Sanjay Patel')
                      .replace(/\{\{2\}\}/gi, 'Gitakshmi Group')}
                  </div>
                )}
                <div className="wa-bubble-body" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.45, fontSize: 12.5, color: '#1f2937' }}>
                  {(bodyText || '')
                    .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                    .replace(/\{\{company\}\}/gi, 'Gitakshmi Group')
                    .replace(/\{\{1\}\}/gi, 'Sanjay Patel')
                    .replace(/\{\{2\}\}/gi, 'Gitakshmi Group')}
                </div>
                {footerText && (
                  <div className="wa-bubble-footer" style={{ fontSize: 11, color: '#6b7280', marginTop: 8, fontStyle: 'italic' }}>
                    {footerText}
                  </div>
                )}
                {buttons && buttons.length > 0 && (
                  <div className="wa-bubble-buttons" style={{ marginTop: 10, borderTop: '1px solid #e2e8f0', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {buttons.map((btn, idx) => {
                      const btnText = typeof btn === 'string' ? btn : btn.text || 'Button'
                      const isUrl = typeof btn === 'object' && btn.type === 'URL'
                      return (
                        <div
                          key={idx}
                          className="wa-btn-item"
                          style={{
                            padding: '8px 10px',
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: 6,
                            textAlign: 'center',
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#0d9488',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                          }}
                        >
                          {isUrl && <ExternalLink size={13} />}
                          <span>{btnText}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
                <div className="wa-bubble-time" style={{ textAlign: 'right', fontSize: 10, color: '#9ca3af', marginTop: 6 }}>
                  12:00 PM • <span style={{ color: '#53bdeb' }}>✓✓</span>
                </div>
              </div>
            ) : (
              <div style={{ padding: '60px 16px', textAlign: 'center', color: '#64748b', fontSize: 13, fontStyle: 'italic' }}>
                {emptyNotice}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export function CampaignCreate({ notify, canManage }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [step, setStep] = useState(1)

  // Step 1: Info & Channel
  const [name, setName] = useState('')
  const [channel, setChannel] = useState('email')

  // Step 2: Audience
  const [audienceSource, setAudienceSource] = useState(() => {
    if (searchParams.get('contactIds')) return 'SELECTED_CONTACTS'
    if (searchParams.get('groupId')) return 'CONTACT_GROUP'
    if (searchParams.get('segmentId')) return 'DYNAMIC_SEGMENT'
    return 'ALL_CONTACTS'
  })
  const [leadStage, setLeadStage] = useState('NEW')
  const [contactGroups, setContactGroups] = useState([])
  const [selectedGroupId, setSelectedGroupId] = useState(() => searchParams.get('groupId') || '')
  const [dynamicSegments, setDynamicSegments] = useState([])
  const [selectedSegmentId, setSelectedSegmentId] = useState(() => searchParams.get('segmentId') || '')
  const [selectedContactIds, setSelectedContactIds] = useState(() => {
    const raw = searchParams.get('contactIds') || ''
    return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : []
  })
  const [pickerContacts, setPickerContacts] = useState([])
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerGroupMode, setPickerGroupMode] = useState('ALL') // 'ALL' | 'UNGROUPED' | 'GROUPED' | 'SELECTED'
  const [loadingPickerContacts, setLoadingPickerContacts] = useState(false)
  const [consentRequired, setConsentRequired] = useState(true)
  const [manualText, setManualText] = useState('')
  const [audienceCount, setAudienceCount] = useState(null)
  const [counting, setCounting] = useState(false)

  // Step 3: Message Content & Template Selection
  const [emailSubject, setEmailSubject] = useState('')
  const [emailHtml, setEmailHtml] = useState('')
  const [campaignDesignJson, setCampaignDesignJson] = useState(null)
  const [whatsappDispatchMode, setWhatsappDispatchMode] = useState('TEMPLATE') // 'DIRECT_MESSAGE' | 'TEMPLATE'
  const [whatsappCustomMessage, setWhatsappCustomMessage] = useState('')
  const [whatsappTemplate, setWhatsappTemplate] = useState('welcome_onboarding')
  const [savedEmailTemplates, setSavedEmailTemplates] = useState([])

  // Subtab for WhatsApp Channel: 'BROADCAST' (Meta approved) vs 'TEMPLATE' (Custom & Both)
  const [waSubTab, setWaSubTab] = useState('BROADCAST')

  // Selected template IDs & objects
  const [selectedEmailTmplId, setSelectedEmailTmplId] = useState('')
  const [selectedWaBroadcastTmplId, setSelectedWaBroadcastTmplId] = useState('')
  const [selectedWaCustomTmplId, setSelectedWaCustomTmplId] = useState('')
  const [selectedBothTmplId, setSelectedBothTmplId] = useState('')

  const [selectedEmailTmpl, setSelectedEmailTmpl] = useState(null)
  const [selectedBroadcastTmpl, setSelectedBroadcastTmpl] = useState(null)
  const [selectedWaCustomTmpl, setSelectedWaCustomTmpl] = useState(null)
  const [selectedBothTmpl, setSelectedBothTmpl] = useState(null)

  const [availableWaTemplates, setAvailableWaTemplates] = useState([])
  const [waVariables, setWaVariables] = useState({})
  const [customFieldKeys, setCustomFieldKeys] = useState([])

  // Toggle between Rich Visual Template (same colors and box as Email) and Mobile Chat Simulation
  const [waPreviewView, setWaPreviewView] = useState('visual') // 'visual' | 'chat'
  const [bothWaPreviewView, setBothWaPreviewView] = useState('visual') // 'visual' | 'chat'

  // Channel-scoped template subsets for Step 3 Message Content
  const bothAvailableTemplates = useMemo(() => {
    return savedEmailTemplates.filter(
      (t) => t.channelScope === 'BOTH' || (!t.channelScope && t.isOmnichannel)
    )
  }, [savedEmailTemplates])

  const emailAvailableTemplates = useMemo(() => {
    return savedEmailTemplates.filter(
      (t) => t.channelScope === 'EMAIL' || t.channelScope === 'BOTH' || (!t.channelScope && !t.whatsappContent?.body)
    )
  }, [savedEmailTemplates])

  const whatsappAvailableTemplates = useMemo(() => {
    return savedEmailTemplates.filter(
      (t) => t.channelScope === 'WHATSAPP' || t.channelScope === 'BOTH' || (!t.channelScope && t.whatsappContent?.body)
    )
  }, [savedEmailTemplates])

  // Template selection helper functions
  const handleSelectEmailTemplate = (tmplId) => {
    setSelectedEmailTmplId(tmplId)
    if (!tmplId) {
      setSelectedEmailTmpl(null)
      setEmailSubject('')
      setEmailHtml('')
      setCampaignDesignJson(null)
      return
    }
    const tmpl = savedEmailTemplates.find((t) => t._id === tmplId)
    if (tmpl) {
      setSelectedEmailTmpl(tmpl)
      setEmailSubject(tmpl.subject || tmpl.name)
      setEmailHtml(tmpl.htmlContent || '')
      setCampaignDesignJson(tmpl.designJson || null)
    }
  }

  const handleSelectBroadcastTemplate = (tName) => {
    setWhatsappTemplate(tName)
    setSelectedWaBroadcastTmplId(tName)
    if (!tName) {
      setSelectedBroadcastTmpl(null)
      return
    }
    const tmpl = availableWaTemplates.find((t) => t.name === tName || t._id === tName)
    if (tmpl) {
      setSelectedBroadcastTmpl(tmpl)
      setWhatsappDispatchMode('TEMPLATE')
      setWhatsappCustomMessage('')
    }
  }

  const handleSelectWaCustomTemplate = (tmplId) => {
    setSelectedWaCustomTmplId(tmplId)
    if (!tmplId) {
      setSelectedWaCustomTmpl(null)
      setWhatsappCustomMessage('')
      return
    }
    const tmpl = savedEmailTemplates.find((t) => t._id === tmplId)
    if (tmpl) {
      setSelectedWaCustomTmpl(tmpl)
      setWhatsappDispatchMode('DIRECT_MESSAGE')
      const msg = formatWhatsAppMessageFromTemplate(tmpl)
      setWhatsappCustomMessage(msg)
    }
  }

  const handleSelectBothTemplate = (tmplId) => {
    setSelectedBothTmplId(tmplId)
    if (!tmplId) {
      setSelectedBothTmpl(null)
      setEmailSubject('')
      setEmailHtml('')
      setCampaignDesignJson(null)
      setWhatsappCustomMessage('')
      return
    }
    const tmpl = savedEmailTemplates.find((t) => t._id === tmplId)
    if (tmpl) {
      setSelectedBothTmpl(tmpl)
      setEmailSubject(tmpl.subject || tmpl.name)
      setEmailHtml(tmpl.htmlContent || '')
      setCampaignDesignJson(tmpl.designJson || null)
      setWhatsappDispatchMode('DIRECT_MESSAGE')
      const msg = formatWhatsAppMessageFromTemplate(tmpl)
      setWhatsappCustomMessage(msg)
    }
  }

  // Load Saved Templates, Contact Groups, and Dynamic Custom Fields
  useEffect(() => {
    async function fetchTemplatesAndGroups() {
      try {
        const [emailRes, waLocalRes, waCloudRes, groupRes, customKeysRes, segRes] = await Promise.all([
          apiClient.get('/email-templates').catch(() => ({ data: { data: { templates: [] } } })),
          apiClient.get('/whatsapp-templates').catch(() => ({ data: { data: { templates: [] } } })),
          apiClient.get('/whatsapp/templates').catch(() => ({ data: { data: { templates: [] } } })),
          apiClient.get('/contacts/groups').catch(() => ({ data: { data: { groups: [] } } })),
          apiClient.get('/contacts/custom-field-keys').catch(() => ({ data: { data: { keys: [] } } })),
          apiClient.get('/contacts/segments').catch(() => ({ data: { data: { segments: [] } } })),
        ])

        const tmpls = emailRes.data.data?.templates || []
        setSavedEmailTemplates(tmpls)
        setCustomFieldKeys(customKeysRes.data?.data?.keys || [])
        const paramTmplId = searchParams.get('templateId')
        const paramGroupId = searchParams.get('groupId')
        const paramSegmentId = searchParams.get('segmentId')
        const segs = segRes.data?.data?.segments || []
        setDynamicSegments(segs)
        if (paramSegmentId && segs.some((s) => String(s._id) === paramSegmentId)) {
          setSelectedSegmentId(paramSegmentId)
          setAudienceSource('DYNAMIC_SEGMENT')
        } else if (segs.length > 0 && !selectedSegmentId) {
          setSelectedSegmentId(segs[0]._id)
        }
        const groups = groupRes.data.data?.groups || []
        setContactGroups(groups)
        if (paramGroupId) {
          const matchedGroup = groups.find((g) => (g.id || g.group_id || g.name) === paramGroupId || g.name === paramGroupId)
          if (matchedGroup) {
            setSelectedGroupId(matchedGroup.id || matchedGroup.group_id || matchedGroup.name)
            setAudienceSource('CONTACT_GROUP')
          }
        } else if (groups.length > 0 && !selectedGroupId) {
          setSelectedGroupId(groups[0].id || groups[0].group_id || groups[0].name)
        }

        const localList = waLocalRes.data?.data?.templates || []
        const cloudList = waCloudRes.data?.data?.templates || []
        const seenNames = new Set()
        const mergedWa = []

        for (const t of [...localList, ...cloudList]) {
          const tName = t.name || t.template_name
          if (tName && !seenNames.has(tName)) {
            seenNames.add(tName)
            mergedWa.push(t)
          }
        }

        const waTmpls = mergedWa.map((t) => ({
          _id: t._id || t.id || t.template_id || t.name,
          name: t.name || t.template_name,
          category: t.category || 'MARKETING',
          language: t.language || t.language_code || 'en',
          components: t.components || [],
          variableCount: t.variableCount !== undefined ? t.variableCount : (t.components?.find((c) => c.type === 'BODY')?.text?.match(/\{\{[^}]+\}\}/g)?.length || 0),
        }))
        setAvailableWaTemplates(waTmpls)

        // Pre-select first templates so UI has ready-to-view previews
        if (waTmpls.length > 0) {
          setWhatsappTemplate(waTmpls[0].name)
          setSelectedWaBroadcastTmplId(waTmpls[0].name)
          setSelectedBroadcastTmpl(waTmpls[0])
        }

        const emailTmpls = tmpls.filter(
          (t) => t.channelScope === 'EMAIL' || t.channelScope === 'BOTH' || (!t.channelScope && !t.whatsappContent?.body)
        )
        if (emailTmpls.length > 0) {
          const preselected = paramTmplId ? emailTmpls.find((t) => String(t._id) === paramTmplId) : null
          const first = preselected || emailTmpls[0]
          setSelectedEmailTmplId(first._id)
          setSelectedEmailTmpl(first)
          setEmailSubject(first.subject || first.name)
          setEmailHtml(first.htmlContent || '')
          setCampaignDesignJson(first.designJson || null)
        }

        const waCustomTmpls = tmpls.filter(
          (t) => t.channelScope === 'WHATSAPP' || t.channelScope === 'BOTH' || (!t.channelScope && t.whatsappContent?.body)
        )
        if (waCustomTmpls.length > 0) {
          const first = waCustomTmpls[0]
          setSelectedWaCustomTmplId(first._id)
          setSelectedWaCustomTmpl(first)
          setWhatsappCustomMessage(formatWhatsAppMessageFromTemplate(first))
        }

        const bothTmpls = tmpls.filter(
          (t) => t.channelScope === 'BOTH' || (!t.channelScope && t.isOmnichannel)
        )
        if (bothTmpls.length > 0) {
          const first = bothTmpls[0]
          setSelectedBothTmplId(first._id)
          setSelectedBothTmpl(first)
          setWhatsappCustomMessage(formatWhatsAppMessageFromTemplate(first))
        }

        // Load workspace Global Sending Policies so wizard inherits defaults cleanly
        const policyRes = await apiClient.get('/settings/sending-policies').catch(() => null)
        const globalP = policyRes?.data?.data?.policy || null
        if (globalP) {
          setWorkspacePolicy(globalP)
          setProviderPolicyLimits(policyRes?.data?.data?.providerLimits || null)
          setMaxPerDay(Number(globalP.maxEmailsPerContactPerDay ?? 0))
          setCampaignTimezone(globalP.defaultTimezone || 'Asia/Kolkata')
          setFallbackTimezone(globalP.defaultTimezone || 'Asia/Kolkata')
          setTzMode(globalP.defaultTimezoneMode || 'CAMPAIGN_TZ')
          setQuietHoursEnabled(Boolean(globalP.quietHours?.enabled))
          setRequireApproval(Boolean(globalP.requireManagerApproval))
        }
      } catch (err) {
        console.warn('Could not pre-load templates or groups in campaign wizard:', err)
      }
    }
    fetchTemplatesAndGroups()
  }, [])

  // Step 4: Schedule & Launch
  const [sendOption, setSendOption] = useState('now')
  const [scheduleDateTime, setScheduleDateTime] = useState('')
  const [testEmail, setTestEmail] = useState('')
  const [testPhone, setTestPhone] = useState('')
  const [testFeedback, setTestFeedback] = useState('')
  const [testing, setTesting] = useState(false)
  const [preflightResult, setPreflightResult] = useState(null)
  const [validatingPreflight, setValidatingPreflight] = useState(false)
  const [folderName, setFolderName] = useState('General')
  const [requireApproval, setRequireApproval] = useState(false)
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false)
  const [maxPerDay, setMaxPerDay] = useState(0)
  const [recurrenceFreq, setRecurrenceFreq] = useState('NONE')
  const [intervalDays, setIntervalDays] = useState(3)
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('')
  const [maxOccurrences, setMaxOccurrences] = useState(0)
  const [tzMode, setTzMode] = useState('CAMPAIGN_TZ')
  const [campaignTimezone, setCampaignTimezone] = useState(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata' } catch { return 'Asia/Kolkata' }
  })
  const [fallbackTimezone, setFallbackTimezone] = useState('Asia/Kolkata')
  const [sendAtLocalTime, setSendAtLocalTime] = useState('09:30')
  const [workspacePolicy, setWorkspacePolicy] = useState(null)
  const [providerPolicyLimits, setProviderPolicyLimits] = useState(null)
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)
  const [enableFollowUpSeq, setEnableFollowUpSeq] = useState(false)
  const [followUpSteps, setFollowUpSteps] = useState(() => makeDefault4LayerSteps())

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Load searchable contacts for individual picker mode
  useEffect(() => {
    if (audienceSource !== 'SELECTED_CONTACTS') return undefined
    let active = true
    const timer = setTimeout(async () => {
      setLoadingPickerContacts(true)
      try {
        const res = await apiClient.get('/contacts', {
          params: {
            page: 1,
            limit: 100,
            ...(pickerSearch.trim() ? { search: pickerSearch.trim() } : {}),
          },
        })
        if (active) setPickerContacts(res.data?.data?.contacts || [])
      } catch {
        if (active) setPickerContacts([])
      } finally {
        if (active) setLoadingPickerContacts(false)
      }
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [audienceSource, pickerSearch])

  // Debounced Audience Counter
  useEffect(() => {
    let active = true
    if (audienceSource === 'MANUAL') {
      const lines = manualText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      setAudienceCount(lines.length)
      return
    }
    if (audienceSource === 'SELECTED_CONTACTS' && selectedContactIds.length === 0) {
      setAudienceCount(0)
      return
    }

    const timer = setTimeout(async () => {
      setCounting(true)
      try {
        const res = await apiClient.get('/campaigns/audience/count', {
          params: {
            channel,
            source: audienceSource,
            leadStage: audienceSource === 'LEADS' ? leadStage : undefined,
            groupId: audienceSource === 'CONTACT_GROUP' ? selectedGroupId : undefined,
            segmentId: audienceSource === 'DYNAMIC_SEGMENT' ? selectedSegmentId : undefined,
            contactIds: audienceSource === 'SELECTED_CONTACTS' ? selectedContactIds.join(',') : undefined,
            consentRequired,
          },
        })
        if (active) setAudienceCount(res.data.data?.count || 0)
      } catch (err) {
        if (active) setAudienceCount(0)
      } finally {
        if (active) setCounting(false)
      }
    }, 300)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [channel, audienceSource, leadStage, selectedGroupId, selectedSegmentId, selectedContactIds, consentRequired, manualText])

  const insertVariable = (varName) => {
    setEmailHtml((prev) => `${prev} {{${varName}}}`)
  }

  const handleTestSend = async () => {
    setTestFeedback('')
    setError('')
    setTesting(true)
    try {
      await apiClient.post('/campaigns/test', {
        channel,
        testEmail,
        testPhone,
        emailConfig: { subject: emailSubject, htmlMessage: emailHtml },
        whatsappConfig: {
          dispatchMode: whatsappDispatchMode,
          templateName: whatsappDispatchMode === 'TEMPLATE' ? whatsappTemplate : (selectedWaCustomTmpl?.name || selectedBothTmpl?.name || ''),
          customMessage: whatsappDispatchMode === 'DIRECT_MESSAGE' ? whatsappCustomMessage : '',
          variableMapping: waVariables,
        },
      })
      setTestFeedback('✅ Test sample dispatched successfully!')
    } catch (err) {
      setTestFeedback(`❌ ${err.response?.data?.message || 'Test send failed.'}`)
    } finally {
      setTesting(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)

    // Parse manual recipients if manual source
    let manualList = []
    if (audienceSource === 'MANUAL') {
      const lines = manualText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      manualList = lines.map((l) => {
        const parts = l.split(',').map((p) => p.trim())
        if (parts.length === 1) {
          const val = parts[0]
          return val.includes('@')
            ? { name: val.split('@')[0], email: val, phone: '' }
            : { name: 'Customer', email: '', phone: val }
        }
        return {
          name: parts[0] || 'Customer',
          email: parts[1] && parts[1].includes('@') ? parts[1] : (parts[0].includes('@') ? parts[0] : ''),
          phone: parts[2] || (parts[1] && !parts[1].includes('@') ? parts[1] : ''),
        }
      })
    }

    const payload = {
      campaignName: name,
      channel,
      audienceFilter: {
        source: audienceSource,
        leadStage: audienceSource === 'LEADS' ? leadStage : null,
        groupId: audienceSource === 'CONTACT_GROUP' ? selectedGroupId : null,
        segmentId: audienceSource === 'DYNAMIC_SEGMENT' ? selectedSegmentId : null,
        contactIds: audienceSource === 'SELECTED_CONTACTS' ? selectedContactIds : [],
        consentRequired,
        manualList,
        manualText,
      },
      emailConfig: {
        templateId: selectedEmailTmpl?._id || selectedBothTmpl?._id || null,
        templateName: selectedEmailTmpl?.name || selectedBothTmpl?.name || '',
        subject: emailSubject,
        htmlMessage: emailHtml,
        plainText: emailHtml.replace(/<[^>]+>/g, ''),
        designJson: campaignDesignJson,
      },
      whatsappConfig: {
        dispatchMode: whatsappDispatchMode,
        templateName: whatsappDispatchMode === 'TEMPLATE' ? whatsappTemplate : (selectedWaCustomTmpl?.name || selectedBothTmpl?.name || ''),
        customMessage: whatsappDispatchMode === 'DIRECT_MESSAGE' ? whatsappCustomMessage : '',
        variableMapping: waVariables,
      },
      scheduledAt: sendOption === 'schedule' && scheduleDateTime ? new Date(scheduleDateTime).toISOString() : null,
      folder: folderName || 'General',
      requireApproval,
      saveAsDraft: sendOption === 'draft',
      quietHours: {
        enabled: quietHoursEnabled,
        startHour: workspacePolicy?.quietHours?.startHour ?? 21,
        endHour: workspacePolicy?.quietHours?.endHour ?? 8,
      },
      frequencyCap: { maxPerDay: Number(maxPerDay) || 0 },
      recurrence: {
        frequency: recurrenceFreq,
        intervalDays: recurrenceFreq === 'CUSTOM' ? Math.max(1, Number(intervalDays) || 1) : 1,
        endDate: recurrenceEndDate ? new Date(recurrenceEndDate).toISOString() : null,
        maxOccurrences: Number(maxOccurrences) || 0,
      },
      timezoneConfig: {
        mode: tzMode,
        campaignTimezone,
        fallbackTimezone,
        sendAtLocalTime: tzMode === 'RECIPIENT_LOCAL' ? sendAtLocalTime : '',
      },
      followUpSequence: enableFollowUpSeq ? followUpSteps : [],
    }

    try {
      await apiClient.post('/campaigns/create', payload)
      if (notify) notify('Campaign launched successfully!')
      navigate('/campaigns')
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create campaign.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="campaign-wizard-container panel">
        {/* Wizard Step Indicator */}
        <div className="wizard-stepper">
          {[
            { num: 1, label: 'Channel & Setup' },
            { num: 2, label: 'Target Audience' },
            { num: 3, label: 'Message Content' },
            { num: 4, label: 'Review & Launch' },
          ].map((s) => (
            <div
              key={s.num}
              className={`wizard-step-tab ${step === s.num ? 'active' : ''} ${step > s.num ? 'completed' : ''}`}
              onClick={() => {
                if (step > s.num) {
                  setError('')
                  setStep(s.num)
                }
              }}
            >
              <span className="step-circle">{step > s.num ? <Check size={13} /> : s.num}</span>
              <span className="step-label">{s.label}</span>
            </div>
          ))}
        </div>

        {error && (
          <div
            className="campaign-form-error"
            role="alert"
            style={{
              margin: '15px 24px 0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                padding: '2px 6px',
                fontSize: 16,
                fontWeight: 'bold',
                lineHeight: 1,
              }}
              title="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="wizard-form-body">
          {/* STEP 1: Campaign Details & Channel */}
          {step === 1 && (
            <div className="wizard-step-content">
              <h2>Step 1: Campaign Details & Channel</h2>
              <p>Name your campaign and select the broadcast dispatch method.</p>

              <div className="form-group">
                <label>Campaign Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Summer Promotional Offer 2026"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Dispatch Channel *</label>
                <div className="channel-selection-grid">
                  {[
                    { id: 'email', title: 'Email Broadcast', desc: 'SMTP with open pixel & link tracking', icon: Mail },
                    { id: 'whatsapp', title: 'WhatsApp Broadcast', desc: 'Approved Meta / WACM templates', icon: MessageCircle },
                    { id: 'both', title: 'Omnichannel (Both)', desc: 'Broadcast simultaneously on Email + WhatsApp', icon: Globe },
                  ].map((ch) => {
                    const Icon = ch.icon
                    const isSelected = channel === ch.id
                    return (
                      <div
                        key={ch.id}
                        className={`channel-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => setChannel(ch.id)}
                      >
                        <div className="channel-card-icon"><Icon size={22} /></div>
                        <strong>{ch.title}</strong>
                        <small>{ch.desc}</small>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="wizard-actions">
                <span />
                <CampaignButton
                  icon={ArrowRight}
                  onClick={() => {
                    if (!name.trim()) return setError('Please enter a campaign name.')
                    setError('')
                    setStep(2)
                  }}
                >
                  Continue to Audience
                </CampaignButton>
              </div>
            </div>
          )}

          {/* STEP 2: Target Audience */}
          {step === 2 && (
            <div className="wizard-step-content">
              <h2>Step 2: Target Audience Selection</h2>
              <p>Specify who should receive this broadcast. Dynamic query builder verifies contact validity.</p>

              <div className="form-group">
                <label>Audience Source</label>
                <select value={audienceSource} onChange={(e) => setAudienceSource(e.target.value)}>
                  <option value="ALL_CONTACTS">All Valid Contacts</option>
                  <option value="SELECTED_CONTACTS">Select Individual Contacts (No Group Needed)</option>
                  <option value="CONTACT_GROUP">Contact Group / List</option>
                  <option value="DYNAMIC_SEGMENT">Dynamic Segment (Rules)</option>
                  <option value="MANUAL">Manual Recipient Paste (CSV lines)</option>
                </select>
              </div>

              {audienceSource === 'SELECTED_CONTACTS' && (() => {
                const getCid = (c) => String(c?._id || c?.id || '')
                const visibleContacts = pickerContacts.filter((c) => {
                  const cid = getCid(c)
                  const hasGroups = Array.isArray(c.groups) && c.groups.length > 0
                  if (pickerGroupMode === 'UNGROUPED') return !hasGroups
                  if (pickerGroupMode === 'GROUPED') return hasGroups
                  if (pickerGroupMode === 'SELECTED') return Boolean(cid) && selectedContactIds.includes(cid)
                  return true
                })
                const toggleContact = (id) => {
                  const cleanId = String(id || '').trim()
                  if (!cleanId) return
                  setSelectedContactIds((prev) => (prev.includes(cleanId) ? prev.filter((x) => x !== cleanId) : [...prev, cleanId]))
                }
                const visibleIds = visibleContacts.map(getCid).filter(Boolean)
                const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((cid) => selectedContactIds.includes(cid))
                return (
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: 10, padding: 14, background: '#f8fafc', marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 13.5, color: '#0f172a' }}>Pick Individual Contacts ({selectedContactIds.length} selected)</strong>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>
                          Select specific contacts directly without adding them to any group.
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11.5, padding: '5px 10px' }}
                          onClick={() => {
                            if (allVisibleSelected) {
                              const visSet = new Set(visibleIds)
                              setSelectedContactIds((prev) => prev.filter((id) => !visSet.has(id)))
                            } else {
                              setSelectedContactIds((prev) => [...new Set([...prev, ...visibleIds])])
                            }
                          }}
                        >
                          {allVisibleSelected ? 'Unselect Visible' : `Select Visible (${visibleIds.length})`}
                        </button>
                        {selectedContactIds.length > 0 && (
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ fontSize: 11.5, padding: '5px 10px' }}
                            onClick={() => setSelectedContactIds([])}
                          >
                            Clear Selection
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="search"
                        aria-label="Search contacts to select"
                        placeholder="Search name, email, or phone..."
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        style={{ flex: '1 1 220px', padding: '7px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12.5 }}
                      />
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {[
                          { id: 'ALL', label: 'All Loaded' },
                          { id: 'UNGROUPED', label: 'No Group Only' },
                          { id: 'SELECTED', label: `Selected (${selectedContactIds.length})` },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className={pickerGroupMode === f.id ? 'button button-primary' : 'button button-secondary'}
                            style={{ fontSize: 11, padding: '4px 9px' }}
                            onClick={() => setPickerGroupMode(f.id)}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff' }}>
                      {loadingPickerContacts ? (
                        <div style={{ padding: 16, textAlign: 'center', fontSize: 12.5, color: '#64748b' }}>Loading contacts…</div>
                      ) : visibleContacts.length === 0 ? (
                        <div style={{ padding: 16, textAlign: 'center', fontSize: 12.5, color: '#64748b' }}>
                          No contacts match this filter.
                        </div>
                      ) : (
                        visibleContacts.map((c, idx) => {
                          const cid = getCid(c)
                          const checked = Boolean(cid) && selectedContactIds.includes(cid)
                          const hasEmail = Boolean(c.email && c.email.includes('@'))
                          const hasPhone = Boolean(c.phone && c.phone.trim())
                          const missingChannelContact = (channel === 'email' && !hasEmail) || (channel === 'whatsapp' && !hasPhone) || (channel === 'both' && !hasEmail && !hasPhone)
                          return (
                            <label
                              key={cid || `row-${idx}`}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                padding: '8px 12px',
                                borderBottom: '1px solid #f1f5f9',
                                background: checked ? '#f0fdf4' : '#ffffff',
                                cursor: 'pointer',
                                fontSize: 12.5,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleContact(cid)}
                                />
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 700, color: '#0f172a' }}>{c.name || 'Unnamed Contact'}</div>
                                  <div style={{ fontSize: 11.5, color: '#64748b' }}>
                                    {c.email || 'No email'} · {c.phone || 'No phone'}
                                  </div>
                                </div>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: c.groups?.length ? '#eff6ff' : '#f1f5f9', color: c.groups?.length ? '#1d4ed8' : '#475569' }}>
                                  {c.groups?.length ? c.groups.join(', ') : 'No group'}
                                </span>
                                {missingChannelContact && (
                                  <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: '#fef2f2', color: '#dc2626', fontWeight: 600 }}>
                                    Missing {channel === 'whatsapp' ? 'phone' : 'email'}
                                  </span>
                                )}
                                <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: c.consentStatus === 'OPTED_OUT' ? '#fef2f2' : c.consentStatus === 'OPTED_IN' ? '#dcfce7' : '#fef3c7', color: c.consentStatus === 'OPTED_OUT' ? '#b91c1c' : c.consentStatus === 'OPTED_IN' ? '#166534' : '#92400e', fontWeight: 600 }}>
                                  {c.consentStatus || 'UNKNOWN'}
                                </span>
                              </div>
                            </label>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })()}

              {audienceSource === 'CONTACT_GROUP' && (
                <div className="form-group">
                  <label>Select Contact Group *</label>
                  <select value={selectedGroupId} onChange={(e) => setSelectedGroupId(e.target.value)}>
                    <option value="">-- Choose a group --</option>
                    {contactGroups.map((g) => (
                      <option key={g.id || g.group_id || g.name} value={g.id || g.group_id || g.name}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceSource === 'DYNAMIC_SEGMENT' && (
                <div className="form-group">
                  <label>Select Dynamic Segment *</label>
                  <select value={selectedSegmentId} onChange={(e) => setSelectedSegmentId(e.target.value)}>
                    <option value="">-- Choose a saved segment --</option>
                    {dynamicSegments.map((seg) => (
                      <option key={seg._id} value={seg._id}>
                        {seg.name} ({seg.cachedCount ?? 0} matched)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceSource === 'MANUAL' && (
                <div className="form-group">
                  <label>Paste Recipients (One per line: Name, Email, Phone)</label>
                  <textarea
                    rows={4}
                    placeholder="John Doe, john@example.com, +1234567890&#10;Jane Smith, jane@example.com, +1987654321"
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                  />
                </div>
              )}

              <div className="form-group checkbox-group">
                <label>
                  <input
                    type="checkbox"
                    checked={consentRequired}
                    onChange={(e) => setConsentRequired(e.target.checked)}
                  />
                  <span>Enforce recorded opt-in consent (Prevents spamming unverified contacts)</span>
                </label>
              </div>

              {/* Dynamic Count Banner */}
              <div className="live-audience-pill">
                <Users size={18} />
                <span>
                  {counting ? 'Estimating audience size…' : (
                    <><b>{audienceCount?.toLocaleString()}</b> eligible recipients match these filters.</>
                  )}
                </span>
              </div>

              {audienceCount === 0 && !counting && audienceSource !== 'MANUAL' && (
                <div style={{ marginTop: 10, padding: '10px 14px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, fontSize: 12, color: '#c2410c' }}>
                  ℹ️ <b>No recipients found in database.</b> If you haven't added contacts yet, you can select <b>"Manual Recipient Paste"</b> above to paste emails or phone numbers directly!
                </div>
              )}

              <div className="wizard-actions">
                <CampaignButton variant="secondary" icon={ArrowLeft} onClick={() => { setError(''); setStep(1); }}>
                  Back
                </CampaignButton>
                <CampaignButton
                  icon={ArrowRight}
                  onClick={() => {
                    if (audienceSource === 'SELECTED_CONTACTS' && selectedContactIds.length === 0) {
                      return setError('Please select at least one contact before continuing.')
                    }
                    if (audienceSource === 'CONTACT_GROUP' && !selectedGroupId) {
                      return setError('Please select a contact group before continuing.')
                    }
                    if (audienceSource === 'DYNAMIC_SEGMENT' && !selectedSegmentId) {
                      return setError('Please select a dynamic segment before continuing.')
                    }
                    if (audienceCount === 0) {
                      return setError('Cannot proceed with 0 recipients. Select an audience source with contacts or paste manual recipients.')
                    }
                    setError('')
                    setStep(3)
                  }}
                >
                  Continue to Message
                </CampaignButton>
              </div>
            </div>
          )}

          {/* STEP 3: Message Template & Preview (Read-Only) */}
          {step === 3 && (
            <div className="wizard-step-content">
              <h2>Step 3: Message Template & Preview</h2>
              {/* CHANNEL 1: EMAIL BROADCAST */}
              {channel === 'email' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                    <div style={{ width: 38, height: 38, borderRadius: 10, background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
                      <Mail size={20} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>Select Email Template</h3>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                        Showing verified Email and Omnichannel templates.
                      </p>
                    </div>
                  </div>

                  <div className="form-group" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: 16, borderRadius: 10, marginBottom: 20 }}>
                    <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 8 }}>
                      Choose Email Template * ({emailAvailableTemplates.length} available)
                    </label>
                    <select
                      value={selectedEmailTmplId}
                      onChange={(e) => handleSelectEmailTemplate(e.target.value)}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: 14, background: '#fff', fontWeight: 500 }}
                    >
                      <option value="">-- Choose an Email Template --</option>
                      {emailAvailableTemplates.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.category || 'General'}) — [{t.channelScope === 'BOTH' ? 'Both Email & WhatsApp' : 'Email Template'}]
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedEmailTmpl ? (
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
                      <div style={{ padding: '14px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: 15, color: '#0f172a' }}>{selectedEmailTmpl.name}</strong>
                            <span style={{ fontSize: 11, fontWeight: 700, background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: 12 }}>
                              {selectedEmailTmpl.category || 'Marketing'}
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 700, background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: 12 }}>
                              {selectedEmailTmpl.channelScope === 'BOTH' ? 'Both' : 'Email'}
                            </span>
                          </div>
                          <div style={{ fontSize: 13, color: '#334155', marginTop: 6 }}>
                            <b>Subject:</b> {emailSubject || selectedEmailTmpl.subject}
                          </div>
                          {selectedEmailTmpl.previewSnippet && (
                            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                              <b>Preheader:</b> {selectedEmailTmpl.previewSnippet}
                            </div>
                          )}
                        </div>
                        <span style={{ fontSize: 12, color: '#16a34a', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <CheckCircle2 size={16} /> Template Loaded (Read-Only)
                        </span>
                      </div>

                      <div style={{ padding: 20, minHeight: 280, maxHeight: 480, overflowY: 'auto', background: '#ffffff' }}>
                        <div
                          dangerouslySetInnerHTML={{
                            __html: (emailHtml || selectedEmailTmpl.htmlContent || '<p style="color:#94a3b8">No HTML content in this template.</p>')
                              .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                              .replace(/\{\{company\}\}/gi, 'Gitakshmi Group')
                              .replace(/\{\{email\}\}/gi, 'sanjay@example.com'),
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, border: '2px dashed #cbd5e1' }}>
                      <Mail size={36} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                      <h4 style={{ margin: '0 0 6px', color: '#475569' }}>No Template Selected</h4>
                      <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                        Please select an email template from the dropdown above to preview.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* CHANNEL 2: WHATSAPP BROADCAST */}
              {channel === 'whatsapp' && (
                <div>
                  {/* 2 Tabs: WhatsApp Broadcast vs WhatsApp Template */}
                  <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setWaSubTab('BROADCAST')
                        setWhatsappDispatchMode('TEMPLATE')
                        if (selectedBroadcastTmpl) {
                          setWhatsappTemplate(selectedBroadcastTmpl.name)
                        } else if (availableWaTemplates.length > 0) {
                          handleSelectBroadcastTemplate(availableWaTemplates[0].name)
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '10px 18px',
                        borderRadius: 8,
                        border: waSubTab === 'BROADCAST' ? '2px solid #16a34a' : '1px solid #cbd5e1',
                        background: waSubTab === 'BROADCAST' ? '#16a34a' : '#fff',
                        color: waSubTab === 'BROADCAST' ? '#fff' : '#334155',
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Smartphone size={16} /> WhatsApp Broadcast ({availableWaTemplates.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWaSubTab('TEMPLATE')
                        setWhatsappDispatchMode('DIRECT_MESSAGE')
                        if (selectedWaCustomTmpl) {
                          handleSelectWaCustomTemplate(selectedWaCustomTmpl._id)
                        } else if (whatsappAvailableTemplates.length > 0) {
                          handleSelectWaCustomTemplate(whatsappAvailableTemplates[0]._id)
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '10px 18px',
                        borderRadius: 8,
                        border: waSubTab === 'TEMPLATE' ? '2px solid #16a34a' : '1px solid #cbd5e1',
                        background: waSubTab === 'TEMPLATE' ? '#16a34a' : '#fff',
                        color: waSubTab === 'TEMPLATE' ? '#fff' : '#334155',
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <MessageCircle size={16} /> WhatsApp Template ({whatsappAvailableTemplates.length})
                    </button>
                  </div>

                  {/* Subtab 1: Meta Approved WhatsApp Broadcast */}
                  {waSubTab === 'BROADCAST' && (
                    <div>
                      <div className="form-group" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: 16, borderRadius: 10, marginBottom: 20 }}>
                        <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 8 }}>
                          Select WhatsApp Broadcast Template (Meta Approved) *
                        </label>
                        <select
                          value={whatsappTemplate}
                          onChange={(e) => handleSelectBroadcastTemplate(e.target.value)}
                          style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: 14, background: '#fff', fontWeight: 500 }}
                        >
                          <option value="">-- Choose a Broadcast Template --</option>
                          {availableWaTemplates.map((t) => (
                            <option key={t._id || t.name} value={t.name}>
                              {t.name} ({t.category || 'MARKETING'}) — [{t.language || 'en'}] {t.variableCount ? `(${t.variableCount} vars)` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Live Phone Mockup & Template Metadata */}
                      {selectedBroadcastTmpl ? (
                        <div>
                          {/* Template Overview Card (similar to Email) */}
                          <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', marginBottom: 20 }}>
                            <div style={{ padding: '14px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <strong style={{ fontSize: 15, color: '#0f172a' }}>{selectedBroadcastTmpl.name}</strong>
                                  <span style={{ fontSize: 11, fontWeight: 700, background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 12 }}>
                                    {selectedBroadcastTmpl.category || 'MARKETING'}
                                  </span>
                                  <span style={{ fontSize: 11, fontWeight: 700, background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: 12 }}>
                                    Meta Approved ({selectedBroadcastTmpl.language || 'en'})
                                  </span>
                                </div>
                                <div style={{ fontSize: 13, color: '#334155', marginTop: 6 }}>
                                  <b>Variables:</b> {selectedBroadcastTmpl.variableCount || 0} parameter(s) mapped dynamically
                                </div>
                              </div>
                              <span style={{ fontSize: 12, color: '#16a34a', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                                <CheckCircle2 size={16} /> Meta Template Verified (Read-Only)
                              </span>
                            </div>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: 10 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: '#16a34a', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                              <Smartphone size={15} /> Meta Approved Smartphone Preview (Read-Only)
                            </div>
                            <WhatsAppPhonePreview
                              headerText={selectedBroadcastTmpl.components?.find((c) => c.type === 'HEADER')?.text}
                              bodyText={selectedBroadcastTmpl.components?.find((c) => c.type === 'BODY')?.text}
                              footerText={selectedBroadcastTmpl.components?.find((c) => c.type === 'FOOTER')?.text}
                              buttons={selectedBroadcastTmpl.components?.find((c) => c.type === 'BUTTONS')?.buttons}
                              emptyNotice="Select a Broadcast template above to view phone simulation."
                            />
                          </div>
                        </div>
                      ) : (
                        <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, border: '2px dashed #cbd5e1' }}>
                          <Smartphone size={36} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                          <h4 style={{ margin: '0 0 6px', color: '#475569' }}>No Broadcast Template Selected</h4>
                          <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                            Choose an approved WhatsApp broadcast template to preview.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Subtab 2: WhatsApp Template (Custom & Both) */}
                  {waSubTab === 'TEMPLATE' && (
                    <div>
                      <div className="form-group" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: 16, borderRadius: 10, marginBottom: 20 }}>
                        <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 8 }}>
                          Select WhatsApp Template (Custom & Both) *
                        </label>
                        <select
                          value={selectedWaCustomTmplId}
                          onChange={(e) => handleSelectWaCustomTemplate(e.target.value)}
                          style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: 14, background: '#fff', fontWeight: 500 }}
                        >
                          <option value="">-- Choose a WhatsApp Template --</option>
                          {whatsappAvailableTemplates.map((t) => (
                            <option key={t._id} value={t._id}>
                              {t.name} ({t.category || 'General'}) — [{t.channelScope === 'BOTH' ? 'Both Email & WhatsApp' : 'WhatsApp Template'}]
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Unified Card Container (identical to Email template box) */}
                      {selectedWaCustomTmpl ? (
                        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
                          <div style={{ padding: '14px 18px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <strong style={{ fontSize: 15, color: '#0f172a' }}>{selectedWaCustomTmpl.name}</strong>
                                <span style={{ fontSize: 11, fontWeight: 700, background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 12 }}>
                                  {selectedWaCustomTmpl.category || 'General'}
                                </span>
                                <span style={{ fontSize: 11, fontWeight: 700, background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: 12 }}>
                                  {selectedWaCustomTmpl.channelScope === 'BOTH' ? 'Both Email & WhatsApp' : 'WhatsApp'}
                                </span>
                              </div>
                              <div style={{ fontSize: 13, color: '#334155', marginTop: 6 }}>
                                <b>Title / Subject:</b> {selectedWaCustomTmpl.subject || selectedWaCustomTmpl.whatsappContent?.header || selectedWaCustomTmpl.name}
                              </div>
                              {selectedWaCustomTmpl.previewSnippet && (
                                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                                  <b>Preheader:</b> {selectedWaCustomTmpl.previewSnippet}
                                </div>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                              {/* Toggle between Rich Visual Template and Mobile Simulation */}
                              <div style={{ display: 'inline-flex', background: '#e2e8f0', borderRadius: 8, padding: 2 }}>
                                {/* <button
                                  type="button"
                                  onClick={() => setWaPreviewView('visual')}
                                  style={{
                                    border: 'none',
                                    padding: '5px 12px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    background: waPreviewView === 'visual' ? '#16a34a' : 'transparent',
                                    color: waPreviewView === 'visual' ? '#fff' : '#475569',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  🎨 Visual Template
                                </button> */}
                                <button
                                  type="button"
                                  onClick={() => setWaPreviewView('chat')}
                                  style={{
                                    border: 'none',
                                    padding: '5px 12px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    background: waPreviewView === 'chat' ? '#16a34a' : 'transparent',
                                    color: waPreviewView === 'chat' ? '#fff' : '#475569',
                                    transition: 'all 0.15s ease',
                                  }}
                                >
                                  📱 Mobile Chat
                                </button>
                              </div>

                              <span style={{ fontSize: 12, color: '#16a34a', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                                <CheckCircle2 size={16} /> Template Loaded (Read-Only)
                              </span>
                            </div>
                          </div>

                          {/* Content Body: Exactly matching Email visual design with colors & boxes */}
                          {waPreviewView === 'visual' ? (
                            <div style={{ padding: 20, minHeight: 280, maxHeight: 480, overflowY: 'auto', background: '#ffffff' }}>
                              <div
                                dangerouslySetInnerHTML={{
                                  __html: (selectedWaCustomTmpl.htmlContent || emailHtml || '<p style="color:#94a3b8">No visual content in this template.</p>')
                                    .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                                    .replace(/\{\{company\}\}/gi, 'Gitakshmi Group')
                                    .replace(/\{\{email\}\}/gi, 'sanjay@example.com'),
                                }}
                              />

                              {/* WhatsApp Interactive Action Buttons (Delivered with template) */}
                              {selectedWaCustomTmpl.whatsappContent?.buttons && selectedWaCustomTmpl.whatsappContent.buttons.length > 0 && (
                                <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1.5px dashed #cbd5e1' }}>
                                  <div style={{ fontSize: 11, fontWeight: 700, color: '#166534', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <MessageCircle size={14} /> WhatsApp Interactive Buttons (Delivered to contact):
                                  </div>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    {selectedWaCustomTmpl.whatsappContent.buttons.map((btn, idx) => (
                                      <div
                                        key={idx}
                                        style={{
                                          padding: '8px 14px',
                                          background: '#f0fdf4',
                                          border: '1.5px solid #86efac',
                                          borderRadius: 8,
                                          fontSize: 12,
                                          fontWeight: 700,
                                          color: '#166534',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 6,
                                        }}
                                      >
                                        {btn.type === 'URL' ? <ExternalLink size={13} /> : <MessageCircle size={13} />}
                                        <span>{btn.text || btn.title || 'Action'}</span>
                                        {btn.url && <span style={{ fontSize: 10, color: '#15803d', opacity: 0.8 }}>({btn.url})</span>}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div style={{ padding: 20, background: '#f8fafc', display: 'flex', justifyContent: 'center' }}>
                              <WhatsAppPhonePreview
                                headerText={selectedWaCustomTmpl.whatsappContent?.header || selectedWaCustomTmpl.subject}
                                bodyText={
                                  selectedWaCustomTmpl.whatsappContent?.body && !selectedWaCustomTmpl.whatsappContent.body.includes('@media') && !selectedWaCustomTmpl.whatsappContent.body.includes('.u-row')
                                    ? selectedWaCustomTmpl.whatsappContent.body
                                    : stripHtml(selectedWaCustomTmpl.htmlContent)
                                }
                                footerText={selectedWaCustomTmpl.whatsappContent?.footer}
                                buttons={selectedWaCustomTmpl.whatsappContent?.buttons}
                                images={extractHtmlImages(selectedWaCustomTmpl.htmlContent)}
                                emptyNotice="Select a WhatsApp template above to view phone simulation."
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, border: '2px dashed #cbd5e1' }}>
                          <MessageCircle size={36} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                          <h4 style={{ margin: '0 0 6px', color: '#475569' }}>No WhatsApp Template Selected</h4>
                          <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                            Choose a WhatsApp template from the dropdown to preview.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* CHANNEL 3: OMNICHANNEL (BOTH) */}
              {channel === 'both' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                    <div>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                        Showing templates configured with both Email visual layout and WhatsApp companion text.
                      </p>
                    </div>
                  </div>

                  <div className="form-group" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: 16, borderRadius: 10, marginBottom: 20 }}>
                    <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 8 }}>
                      Choose Omnichannel Template * ({bothAvailableTemplates.length} available)
                    </label>
                    <select
                      value={selectedBothTmplId}
                      onChange={(e) => handleSelectBothTemplate(e.target.value)}
                      style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: 14, background: '#fff', fontWeight: 500 }}
                    >
                      <option value="">-- Choose an Omnichannel Template --</option>
                      {bothAvailableTemplates.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.category || 'Marketing'}) — [Both Email & WhatsApp]
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedBothTmpl ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 20, alignItems: 'start' }}>
                      {/* Left: Email HTML Preview */}
                      <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
                        <div style={{ padding: '12px 16px', background: '#eff6ff', borderBottom: '1px solid #dbeafe', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1e40af', fontWeight: 700, fontSize: 13 }}>
                            <Mail size={16} /> Email Preview
                          </div>
                          <span style={{ fontSize: 11, background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: 10, fontWeight: 600 }}>
                            HTML Format
                          </span>
                        </div>
                        <div style={{ padding: '12px 16px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc', fontSize: 13 }}>
                          <div><b>Subject:</b> {emailSubject || selectedBothTmpl.subject}</div>
                          {selectedBothTmpl.previewSnippet && (
                            <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                              <b>Preheader:</b> {selectedBothTmpl.previewSnippet}
                            </div>
                          )}
                        </div>
                        <div style={{ padding: 16, minHeight: 340, maxHeight: 460, overflowY: 'auto' }}>
                          <div
                            dangerouslySetInnerHTML={{
                              __html: (emailHtml || selectedBothTmpl.htmlContent || '<p style="color:#94a3b8">No Email HTML</p>')
                                .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                                .replace(/\{\{company\}\}/gi, 'Gitakshmi Group'),
                            }}
                          />
                        </div>
                      </div>

                      {/* Right: WhatsApp Companion Preview (Matching Email Box & Colors) */}
                      <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
                        <div style={{ padding: '12px 16px', background: '#f0fdf4', borderBottom: '1px solid #dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#166534', fontWeight: 700, fontSize: 13 }}>
                            <MessageCircle size={16} /> WhatsApp Companion Preview
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ display: 'inline-flex', background: '#e2e8f0', borderRadius: 6, padding: 2 }}>
                              {/* <button
                                type="button"
                                onClick={() => setBothWaPreviewView('visual')}
                                style={{
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: 5,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  background: bothWaPreviewView === 'visual' ? '#16a34a' : 'transparent',
                                  color: bothWaPreviewView === 'visual' ? '#fff' : '#475569',
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                🎨 Visual Template
                              </button> */}
                              <button
                                type="button"
                                onClick={() => setBothWaPreviewView('chat')}
                                style={{
                                  border: 'none',
                                  padding: '4px 10px',
                                  borderRadius: 5,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  background: bothWaPreviewView === 'chat' ? '#16a34a' : 'transparent',
                                  color: bothWaPreviewView === 'chat' ? '#fff' : '#475569',
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                📱 Mobile Chat
                              </button>
                            </div>
                            <span style={{ fontSize: 11, background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 10, fontWeight: 600 }}>
                              Direct Message
                            </span>
                          </div>
                        </div>

                        {/* Matching Subject / Header sub-bar */}
                        <div style={{ padding: '12px 16px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc', fontSize: 13 }}>
                          <div><b>Title / Subject:</b> {selectedBothTmpl.subject || selectedBothTmpl.whatsappContent?.header || selectedBothTmpl.name}</div>
                          {selectedBothTmpl.previewSnippet && (
                            <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                              <b>Preheader:</b> {selectedBothTmpl.previewSnippet}
                            </div>
                          )}
                        </div>

                        {/* Content Area */}
                        {bothWaPreviewView === 'visual' ? (
                          <div style={{ padding: 16, minHeight: 340, maxHeight: 460, overflowY: 'auto', background: '#ffffff' }}>
                            <div
                              dangerouslySetInnerHTML={{
                                __html: (selectedBothTmpl.htmlContent || emailHtml || '<p style="color:#94a3b8">No content</p>')
                                  .replace(/\{\{name\}\}/gi, 'Sanjay Patel')
                                  .replace(/\{\{company\}\}/gi, 'Gitakshmi Group'),
                              }}
                            />

                            {/* WhatsApp Interactive Buttons */}
                            {selectedBothTmpl.whatsappContent?.buttons && selectedBothTmpl.whatsappContent.buttons.length > 0 && (
                              <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1.5px dashed #cbd5e1' }}>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#166534', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <MessageCircle size={14} /> WhatsApp Interactive Buttons (Delivered to contact):
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                  {selectedBothTmpl.whatsappContent.buttons.map((btn, idx) => (
                                    <div
                                      key={idx}
                                      style={{
                                        padding: '7px 12px',
                                        background: '#f0fdf4',
                                        border: '1.5px solid #86efac',
                                        borderRadius: 6,
                                        fontSize: 12,
                                        fontWeight: 700,
                                        color: '#166534',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                      }}
                                    >
                                      {btn.type === 'URL' ? <ExternalLink size={13} /> : <MessageCircle size={13} />}
                                      <span>{btn.text || btn.title || 'Action'}</span>
                                      {btn.url && <span style={{ fontSize: 10, color: '#15803d', opacity: 0.8 }}>({btn.url})</span>}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ padding: '16px 8px', background: '#f8fafc', display: 'flex', justifyContent: 'center' }}>
                            <WhatsAppPhonePreview
                              headerText={selectedBothTmpl.whatsappContent?.header || selectedBothTmpl.subject}
                              bodyText={
                                selectedBothTmpl.whatsappContent?.body && !selectedBothTmpl.whatsappContent.body.includes('@media') && !selectedBothTmpl.whatsappContent.body.includes('.u-row')
                                  ? selectedBothTmpl.whatsappContent.body
                                  : stripHtml(selectedBothTmpl.htmlContent)
                              }
                              footerText={selectedBothTmpl.whatsappContent?.footer}
                              buttons={selectedBothTmpl.whatsappContent?.buttons}
                              images={extractHtmlImages(selectedBothTmpl.htmlContent)}
                              emptyNotice="Companion WhatsApp message will appear here."
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '40px 20px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, border: '2px dashed #cbd5e1' }}>
                      <Globe size={36} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
                      <h4 style={{ margin: '0 0 6px', color: '#475569' }}>No Omnichannel Template Selected</h4>
                      <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                        Choose an Omnichannel template from the dropdown to preview both Email and WhatsApp layouts.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Step 3 Navigation Actions */}
              <div className="wizard-actions" style={{ marginTop: 24 }}>
                <CampaignButton variant="secondary" icon={ArrowLeft} onClick={() => { setError(''); setStep(2); }}>
                  Back
                </CampaignButton>
                <CampaignButton
                  icon={ArrowRight}
                  onClick={() => {
                    if (channel === 'email') {
                      if (!selectedEmailTmplId && !emailSubject.trim()) {
                        return setError('Please select an Email template to continue.')
                      }
                    }
                    if (channel === 'whatsapp') {
                      if (waSubTab === 'BROADCAST') {
                        if (!whatsappTemplate) {
                          return setError('Please select a Meta-approved WhatsApp Broadcast template to continue.')
                        }
                      } else {
                        if (!selectedWaCustomTmplId && !whatsappCustomMessage.trim()) {
                          return setError('Please select a WhatsApp Custom template to continue.')
                        }
                      }
                    }
                    if (channel === 'both') {
                      if (!selectedBothTmplId && (!emailSubject.trim() || !whatsappCustomMessage.trim())) {
                        return setError('Please select an Omnichannel (Both) template to continue.')
                      }
                    }
                    setError('')
                    setStep(4)
                  }}
                >
                  Continue to Review & Launch
                </CampaignButton>
              </div>
            </div>
          )}

          {/* STEP 4: Review, Test Send & Launch */}
          {step === 4 && (
            <div className="wizard-step-content">
              <h2>Step 4: Pre-Flight Review & Launch</h2>
              <p>Confirm campaign parameters, perform an optional test dispatch, and queue the broadcast.</p>

              <div className="review-summary-card">
                <div className="review-row"><span>Campaign:</span><strong>{name}</strong></div>
                <div className="review-row"><span>Channel:</span><ChannelBadge channel={channel} /></div>
                {channel === 'both' && (
                  <div className="review-row">
                    <span>Broadcast Strategy:</span>
                    <strong>🔗 Omnichannel Broadcast (Email HTML + WhatsApp Companion)</strong>
                  </div>
                )}
                <div className="review-row"><span>Audience Target:</span><strong>{audienceCount?.toLocaleString()} recipients</strong></div>
                {(channel === 'email' || channel === 'both') && emailSubject && (
                  <div className="review-row"><span>Email Subject:</span><strong>{emailSubject}</strong></div>
                )}
                {(channel === 'whatsapp' || channel === 'both') && (() => {
                  const previewMsg = whatsappDispatchMode === 'TEMPLATE'
                    ? (selectedBroadcastTmpl?.components?.find((c) => c.type === 'BODY')?.text || '')
                    : whatsappCustomMessage
                  if (!previewMsg) return null
                  return (
                    <div className="review-row">
                      <span>WhatsApp Message:</span>
                      <small style={{ color: '#475569', maxWidth: '60%', textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {previewMsg}
                      </small>
                    </div>
                  )
                })()}
              </div>

              {/* Test Send Box */}
              <div className="test-send-box">
                <h4><ShieldCheck size={16} /> Test Dispatch (Pre-flight verify)</h4>
                <p>Send a sample message to verify formatting and delivery before launching to the entire audience.</p>
                <div className="test-send-inputs">
                  {(channel === 'email' || channel === 'both') && (
                    <input
                      type="email"
                      placeholder="your-email@company.com"
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                    />
                  )}
                  {(channel === 'whatsapp' || channel === 'both') && (
                    <input
                      type="tel"
                      placeholder="+919876543210"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                    />
                  )}
                  <CampaignButton
                    variant="secondary"
                    icon={Send}
                    disabled={testing}
                    onClick={handleTestSend}
                  >
                    {testing ? 'Sending…' : 'Send Test'}
                  </CampaignButton>
                </div>
                {testFeedback && <p className="test-feedback-msg">{testFeedback}</p>}
              </div>

              {/* Schedule or Send Now */}
              <div className="form-group" style={{ marginTop: 20 }}>
                <label>Dispatch Timing</label>
                <div className="schedule-radio-row">
                  <label>
                    <input
                      type="radio"
                      name="sendOption"
                      value="now"
                      checked={sendOption === 'now'}
                      onChange={() => setSendOption('now')}
                    />
                    <span>Launch Instantly (Queue into 50-item batches now)</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="sendOption"
                      value="schedule"
                      checked={sendOption === 'schedule'}
                      onChange={() => setSendOption('schedule')}
                    />
                    <span>Schedule for Later</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="sendOption"
                      value="draft"
                      checked={sendOption === 'draft'}
                      onChange={() => setSendOption('draft')}
                    />
                    <span>Save as Draft</span>
                  </label>
                </div>

                {sendOption === 'schedule' && (
                  <div style={{ marginTop: 10 }}>
                    <input
                      type="datetime-local"
                      value={scheduleDateTime}
                      onChange={(e) => setScheduleDateTime(e.target.value)}
                      required
                    />
                  </div>
                )}
              </div>

              {/* Primary Visible Scheduling & Organization Controls */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginTop: 14, padding: 14, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                <div>
                  <label htmlFor="wizard-campaign-folder" style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4, color: '#1e293b' }}>
                    Campaign Folder
                  </label>
                  <input
                    id="wizard-campaign-folder"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="General"
                    style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                  />
                  <small style={{ display: 'block', marginTop: 3, fontSize: 11.5, color: '#64748b' }}>
                    Group related broadcasts for filtering and reporting.
                  </small>
                </div>

                <div>
                  <label htmlFor="wizard-recurrence-freq" style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4, color: '#1e293b' }}>
                    Recurring Schedule
                  </label>
                  <select
                    id="wizard-recurrence-freq"
                    value={recurrenceFreq}
                    onChange={(e) => setRecurrenceFreq(e.target.value)}
                    style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                  >
                    <option value="NONE">One-Time Campaign</option>
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="CUSTOM">Custom Interval (Days)</option>
                  </select>
                </div>

                {recurrenceFreq === 'CUSTOM' && (
                  <div>
                    <label htmlFor="wizard-interval-days" style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4, color: '#1e293b' }}>
                      Every N Days
                    </label>
                    <input
                      id="wizard-interval-days"
                      type="number"
                      min={1}
                      max={365}
                      value={intervalDays}
                      onChange={(e) => setIntervalDays(e.target.value)}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                    />
                  </div>
                )}

                {recurrenceFreq !== 'NONE' && (
                  <>
                    <div>
                      <label htmlFor="wizard-recurrence-end" style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4, color: '#1e293b' }}>
                        Recurrence End Date (Optional)
                      </label>
                      <input
                        id="wizard-recurrence-end"
                        type="date"
                        value={recurrenceEndDate}
                        onChange={(e) => setRecurrenceEndDate(e.target.value)}
                        style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>
                    <div>
                      <label htmlFor="wizard-max-occ" style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4, color: '#1e293b' }}>
                        Max Occurrences (0 = until End)
                      </label>
                      <input
                        id="wizard-max-occ"
                        type="number"
                        min={0}
                        max={500}
                        value={maxOccurrences}
                        onChange={(e) => setMaxOccurrences(e.target.value)}
                        style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Inherited Workspace Policies & Effective Policy Summary */}
              {(() => {
                const wp = workspacePolicy || {}
                const globalCap = Number(wp.maxEmailsPerContactPerDay || 0)
                const allowFreqOvr = wp.allowCampaignFrequencyOverride !== false
                const reqCap = Number(maxPerDay || 0)
                const effCap = globalCap > 0
                  ? (allowFreqOvr && reqCap > 0 ? Math.min(globalCap, reqCap) : globalCap)
                  : (allowFreqOvr && reqCap > 0 ? reqCap : 0)

                const globalQuietOn = Boolean(wp.quietHours?.enabled)
                const allowQuietOvr = wp.allowCampaignQuietHoursOverride !== false
                const effQuietOn = globalQuietOn || (allowQuietOvr && quietHoursEnabled)
                const quietHoursStart = wp.quietHours?.startHour ?? 21
                const quietHoursEnd = wp.quietHours?.endHour ?? 8

                const globalApproval = Boolean(wp.requireManagerApproval)
                const allowApprovalOvr = wp.allowCampaignApprovalOverride !== false
                const effApproval = globalApproval || (allowApprovalOvr && requireApproval)

                const allowTzOvr = wp.allowCampaignTimezoneOverride !== false
                const effTzMode = allowTzOvr ? tzMode : (wp.defaultTimezoneMode || 'CAMPAIGN_TZ')
                const effTz = allowTzOvr
                  ? (effTzMode === 'RECIPIENT_LOCAL' ? fallbackTimezone : campaignTimezone)
                  : (wp.defaultTimezone || 'Asia/Kolkata')

                const freqCapWeakened = globalCap > 0 && (reqCap === 0 || reqCap > globalCap)

                return (
                  <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ padding: 14, borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                        <strong style={{ fontSize: 13, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <ShieldCheck size={15} color="#0f766e" />
                          Effective Sending Policy Summary
                        </strong>
                        <span style={{ fontSize: 11.5, color: '#0f766e', background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: 999, padding: '2px 8px', fontWeight: 600 }}>
                          Inherited from Workspace Policy
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, fontSize: 12.5, color: '#334155' }}>
                        <div>
                          <span style={{ color: '#64748b', display: 'block', fontSize: 11.5 }}>Daily Limit per Contact</span>
                          <strong>{effCap > 0 ? `${effCap} email(s)/day` : 'Unlimited (0 = off)'}</strong>
                          <span style={{ display: 'block', fontSize: 11, color: '#64748b' }}>
                            Resets midnight ({wp.defaultTimezone || 'Asia/Kolkata'})
                          </span>
                        </div>
                        <div>
                          <span style={{ color: '#64748b', display: 'block', fontSize: 11.5 }}>Effective Quiet Hours</span>
                          <strong>{effQuietOn ? `Active (${quietHoursStart}:00–${quietHoursEnd}:00)` : 'Off'}</strong>
                          {globalQuietOn && <span style={{ display: 'block', fontSize: 11, color: '#0f766e' }}>Mandatory workspace protection</span>}
                        </div>
                        <div>
                          <span style={{ color: '#64748b', display: 'block', fontSize: 11.5 }}>Timezone Strategy</span>
                          <strong>{effTzMode === 'RECIPIENT_LOCAL' ? `Recipient Local (${effTz} fallback)` : effTz}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#64748b', display: 'block', fontSize: 11.5 }}>Approval Gate</span>
                          <strong>{effApproval ? 'Manager Approval Required' : 'Direct Launch Allowed'}</strong>
                          {globalApproval && <span style={{ display: 'block', fontSize: 11, color: '#0f766e' }}>Enforced by workspace policy</span>}
                        </div>
                      </div>
                      {providerPolicyLimits && (
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #f1f5f9', fontSize: 11.5, color: '#64748b' }}>
                          Provider Limits: Max {providerPolicyLimits.estimatedMaxPerMinute || 'Unlimited'} emails/min • {providerPolicyLimits.maxConcurrentBatches} concurrent batch workers.
                        </div>
                      )}
                    </div>

                    {/* Enable 4-Layer Behavioral Follow-Up Sequence */}
                    <div style={{ border: '1px solid #cbd5e1', borderRadius: 8, background: '#f8fafc', padding: 12 }}>
                      <label htmlFor="wizard-enable-4layer" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
                        <input
                          id="wizard-enable-4layer"
                          type="checkbox"
                          checked={enableFollowUpSeq}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setEnableFollowUpSeq(checked)
                            if (checked) {
                              setFollowUpSteps(makeDefault4LayerSteps(emailSubject, emailHtml))
                            }
                          }}
                          style={{ marginTop: 2 }}
                        />
                        <span>
                          Enable 4-Layer Smart Behavioral Follow-Up Sequence
                          <small style={{ display: 'block', fontWeight: 400, color: '#475569', fontSize: 12, marginTop: 2 }}>
                            Automatically sends targeted follow-up waves to Unopened, Opened-No-Click, Clicked-No-Reply (WhatsApp), and Bounced-to-WhatsApp cohorts. Stops immediately when a contact replies, converts, or unsubscribes.
                          </small>
                        </span>
                      </label>

                      {enableFollowUpSeq && (
                        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                          {followUpSteps.map((st, idx) => (
                            <div key={st.stepIndex} style={{ padding: 10, borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 12 }}>
                              <strong style={{ display: 'block', marginBottom: 4 }}>{st.name}</strong>
                              <div style={{ color: '#475569', marginBottom: 6 }}>
                                Cohort: <strong>{st.conditionCohort}</strong> • Channel: <strong>{st.channel.toUpperCase()}</strong>
                              </div>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                                <span>Delay (hrs):</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={720}
                                  value={st.delayHours}
                                  onChange={(e) => {
                                    const val = Math.max(1, Number(e.target.value) || 24)
                                    setFollowUpSteps((prev) => prev.map((row, ri) => (ri === idx ? { ...row, delayHours: val } : row)))
                                  }}
                                  style={{ width: 64, padding: '3px 6px', borderRadius: 4, border: '1px solid #cbd5e1' }}
                                />
                              </label>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Collapsible Advanced Campaign Settings Accordion */}
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, background: '#f8fafc', overflow: 'hidden' }}>
                      <button
                        type="button"
                        aria-expanded={showAdvancedSettings}
                        onClick={() => setShowAdvancedSettings((prev) => !prev)}
                        style={{
                          width: '100%',
                          padding: '11px 14px',
                          background: 'transparent',
                          border: 'none',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: '#0f172a',
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {showAdvancedSettings ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          Advanced Campaign Settings (Optional Policy Restrictions & IANA Overrides)
                        </span>
                        <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500 }}>
                          {showAdvancedSettings ? 'Hide technical options' : 'Customize delivery rules'}
                        </span>
                      </button>

                      {showAdvancedSettings && (
                        <div style={{ padding: '0 14px 14px', borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, paddingTop: 12 }}>
                            <div>
                              <label htmlFor="wizard-max-per-day" style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                                <span>Maximum Marketing Emails per Contact per Day</span>
                                {!allowFreqOvr && <Lock size={12} color="#64748b" />}
                              </label>
                              <input
                                id="wizard-max-per-day"
                                type="number"
                                min={0}
                                max={globalCap > 0 ? globalCap : 100}
                                disabled={!allowFreqOvr}
                                value={maxPerDay}
                                onChange={(e) => setMaxPerDay(e.target.value)}
                                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: `1px solid ${freqCapWeakened ? '#f59e0b' : '#cbd5e1'}`, fontSize: 12.5, background: allowFreqOvr ? '#ffffff' : '#f1f5f9' }}
                              />
                              <small style={{ display: 'block', marginTop: 3, fontSize: 11, color: freqCapWeakened ? '#b45309' : '#64748b' }}>
                                {!allowFreqOvr
                                  ? `Locked by workspace policy (${globalCap > 0 ? `${globalCap}/day` : 'Off'}).`
                                  : globalCap > 0
                                    ? `Workspace ceiling: max ${globalCap}/day per contact. Overrides are capped at ${globalCap}.`
                                    : 'Applies individually per contact across workspace campaigns (0 = off).'}
                              </small>
                            </div>

                            <div>
                              <label htmlFor="wizard-tz-mode" style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                                <span>Timezone Mode (IANA)</span>
                                {!allowTzOvr && <Lock size={12} color="#64748b" />}
                              </label>
                              <select
                                id="wizard-tz-mode"
                                disabled={!allowTzOvr}
                                value={tzMode}
                                onChange={(e) => setTzMode(e.target.value)}
                                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: allowTzOvr ? '#ffffff' : '#f1f5f9' }}
                              >
                                <option value="CAMPAIGN_TZ">Campaign Timezone (Single Window)</option>
                                <option value="RECIPIENT_LOCAL">Recipient Local Timezone (Per-Contact)</option>
                              </select>
                            </div>

                            <div>
                              <label htmlFor="wizard-iana-tz" style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                                <span>{tzMode === 'RECIPIENT_LOCAL' ? 'Fallback IANA Timezone' : 'Campaign IANA Timezone'}</span>
                                {!allowTzOvr && <Lock size={12} color="#64748b" />}
                              </label>
                              <select
                                id="wizard-iana-tz"
                                disabled={!allowTzOvr}
                                value={tzMode === 'RECIPIENT_LOCAL' ? fallbackTimezone : campaignTimezone}
                                onChange={(e) => (tzMode === 'RECIPIENT_LOCAL' ? setFallbackTimezone(e.target.value) : setCampaignTimezone(e.target.value))}
                                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5, background: allowTzOvr ? '#ffffff' : '#f1f5f9' }}
                              >
                                {['Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai', 'Asia/Singapore', 'Australia/Sydney', 'UTC'].map((tz) => (
                                  <option key={tz} value={tz}>{tz}</option>
                                ))}
                              </select>
                            </div>

                            {tzMode === 'RECIPIENT_LOCAL' && (
                              <div>
                                <label htmlFor="wizard-local-send-time" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                                  Recipient Local Send Time (HH:MM)
                                </label>
                                <input
                                  id="wizard-local-send-time"
                                  type="time"
                                  disabled={!allowTzOvr}
                                  value={sendAtLocalTime}
                                  onChange={(e) => setSendAtLocalTime(e.target.value)}
                                  style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                                />
                              </div>
                            )}
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5, paddingTop: 4 }}>
                            <label htmlFor="wizard-quiet-hours" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: globalQuietOn || !allowQuietOvr ? 'not-allowed' : 'pointer', color: '#1e293b' }}>
                              <input
                                id="wizard-quiet-hours"
                                type="checkbox"
                                disabled={globalQuietOn || !allowQuietOvr}
                                checked={effQuietOn}
                                onChange={(e) => setQuietHoursEnabled(e.target.checked)}
                              />
                              <span>Respect Quiet Hours ({quietHoursStart}:00–{quietHoursEnd}:00 {tzMode === 'RECIPIENT_LOCAL' ? 'Local' : campaignTimezone})</span>
                              {(globalQuietOn || !allowQuietOvr) && <Lock size={12} color="#0f766e" />}
                            </label>

                            <label htmlFor="wizard-require-approval" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: globalApproval || !allowApprovalOvr ? 'not-allowed' : 'pointer', color: '#1e293b' }}>
                              <input
                                id="wizard-require-approval"
                                type="checkbox"
                                disabled={globalApproval || !allowApprovalOvr}
                                checked={effApproval}
                                onChange={(e) => setRequireApproval(e.target.checked)}
                              />
                              <span>Require Manager Approval</span>
                              {(globalApproval || !allowApprovalOvr) && <Lock size={12} color="#0f766e" />}
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}

              <div style={{ marginTop: 12 }}>
                <CampaignButton
                  variant="secondary"
                  icon={ShieldCheck}
                  disabled={validatingPreflight}
                  onClick={async () => {
                    setValidatingPreflight(true)
                    try {
                      const res = await apiClient.post('/campaigns/validate', {
                        channel,
                        emailConfig: {
                          subject: emailSubject,
                          previewText: selectedEmailTmpl?.previewText || selectedBothTmpl?.previewText || '',
                          htmlMessage: emailHtml,
                          plainText: emailHtml.replace(/<[^>]+>/g, ''),
                        },
                        whatsappConfig: { dispatchMode: whatsappDispatchMode, templateName: whatsappTemplate, customMessage: whatsappCustomMessage },
                        audienceFilter: {
                          source: audienceSource,
                          leadStage: audienceSource === 'LEADS' ? leadStage : null,
                          groupId: audienceSource === 'CONTACT_GROUP' ? selectedGroupId : null,
                          segmentId: audienceSource === 'DYNAMIC_SEGMENT' ? selectedSegmentId : null,
                          contactIds: audienceSource === 'SELECTED_CONTACTS' ? selectedContactIds : [],
                          consentRequired,
                          manualText,
                        },
                        frequencyCap: { maxPerDay: Number(maxPerDay) || 0 },
                        quietHours: { enabled: quietHoursEnabled, startHour: workspacePolicy?.quietHours?.startHour ?? 21, endHour: workspacePolicy?.quietHours?.endHour ?? 8 },
                        timezoneConfig: {
                          mode: tzMode,
                          campaignTimezone,
                          fallbackTimezone,
                          sendAtLocalTime: tzMode === 'RECIPIENT_LOCAL' ? sendAtLocalTime : '',
                        },
                        requireApproval,
                        approval: { required: Boolean(workspacePolicy?.requireManagerApproval || requireApproval), status: (workspacePolicy?.requireManagerApproval || requireApproval) ? 'PENDING' : 'NOT_REQUIRED' },
                      })
                      setPreflightResult(res.data?.data || null)
                    } catch {
                      setPreflightResult(null)
                    } finally {
                      setValidatingPreflight(false)
                    }
                  }}
                >
                  {validatingPreflight ? 'Checking…' : 'Run Pre-flight Validation'}
                </CampaignButton>
                {preflightResult && (
                  <div style={{ marginTop: 8, padding: 10, borderRadius: 8, border: `1px solid ${preflightResult.readyToSend ? '#bbf7d0' : '#fecaca'}`, background: preflightResult.readyToSend ? '#f0fdf4' : '#fef2f2', fontSize: 12 }}>
                    <strong>{preflightResult.readyToSend ? 'Pre-flight Passed' : 'Pre-flight Issues Detected'}</strong> • Eligible recipients: {preflightResult.recipientCount}
                    <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                      {(preflightResult.checks || []).map((ck) => (
                        <li key={ck.key} style={{ color: ck.passed ? '#166534' : ck.severity === 'error' ? '#b91c1c' : '#92400e' }}>
                          [{ck.passed ? 'OK' : ck.severity.toUpperCase()}] {ck.label}: {ck.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {audienceCount === 0 && (
                <div style={{ marginTop: 14, padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, fontSize: 12, color: '#b91c1c' }}>
                  ⚠️ <b>Cannot launch broadcast with 0 recipients.</b> Please go back to Step 2 to paste manual recipient emails or select an audience with existing contacts.
                </div>
              )}

              <div className="wizard-actions">
                <CampaignButton variant="secondary" icon={ArrowLeft} onClick={() => { setError(''); setStep(3); }}>
                  Back
                </CampaignButton>
                <CampaignButton icon={Play} type="submit" disabled={saving || audienceCount === 0}>
                  {saving
                    ? 'Queueing Broadcast…'
                    : sendOption === 'draft'
                      ? 'Save Campaign Draft'
                      : (workspacePolicy?.requireManagerApproval || requireApproval)
                        ? 'Submit for Manager Approval'
                        : sendOption === 'schedule'
                          ? 'Schedule Broadcast'
                          : 'Launch Broadcast Now'}
                </CampaignButton>
              </div>
            </div>
          )}
        </form>

      </section>
    </>
  )
}

export function ApiCampaigns({ canManage }) {
  const navigate = useNavigate()
  return (
    <>
      <section className="api-campaign-panel panel">
        <header className="api-campaign-header">
          <div>
            <p className="eyebrow">DEVELOPER APIS</p>
            <h1>API Mass Messaging Integration</h1>
          </div>
          <div>
            {/* {canManage && (
              <CampaignButton icon={Send} onClick={() => navigate('/campaigns/create')}>
                New Campaign
              </CampaignButton>
            )} */}
          </div>
        </header>
        <div className="api-campaign-intro">
          <div className="api-intro-title">
            <span><Command size={17} /></span>
            <div>
              <h2>Trigger Mass Broadcasts from your CRM or Webhooks</h2>
            </div>
          </div>
          <div className="api-guide-content">
            <pre>
              <code>
{`POST /api/v1/campaigns/create
Authorization: Bearer <company-token>
Content-Type: application/json

{
  "campaignName": "Onboarding Welcome",
  "channel": "both",
  "audienceFilter": { "source": "LEADS", "leadStage": "NEW" },
  "emailConfig": {
    "subject": "Welcome {{name}}!",
    "htmlMessage": "<p>Hi {{name}}, welcome to Gitakshmi.</p>"
  }
}`}
              </code>
            </pre>
          </div>
        </div>
      </section>
    </>
  )
}
