import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Building, CheckCheck, Download, MapPin, MessageSquare,
  RefreshCw, Search, ShieldCheck, Target, Trash2, Users, X,
} from 'lucide-react'
import apiClient from '../api/client'
import { roleLabels } from '../auth/roleAccess'
import { useAuth } from '../auth/useAuth'
import LoadingSkeleton from '../components/LoadingSkeleton.jsx'

const STAGES = ['NEW', 'CONTACTED', 'QUALIFIED', 'WON', 'LOST']

function csvEscape(value) {
  const str = String(value ?? '')
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}

function getInterestTone(interest) {
  const norm = String(interest || '').toUpperCase()
  if (norm === 'YES') return 'success'
  if (norm === 'NO' || norm === 'NOT_INTERESTED') return 'danger'
  return 'neutral'
}

function getCrmSyncTone(status) {
  const norm = String(status || '').toUpperCase()
  if (norm === 'SYNCED') return 'success'
  if (norm === 'FAILED') return 'danger'
  return 'neutral'
}

function getStageTone(stage) {
  if (stage === 'WON') return 'success'
  if (stage === 'LOST') return 'danger'
  return 'neutral'
}

function formatIstDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

function renderFormattedText(rawText) {
  let cleaned = String(rawText || '')
  // Clean legacy synthetic final summary line so chat bubble stays readable
  const legacyMatch = cleaned.match(/^Interest:\s*[^.]+\.\s*Phone:\s*[^.]+\.\s*Location:\s*[^.]+\.\s*Note:\s*(.*)$/i)
  if (legacyMatch) {
    cleaned = legacyMatch[1]?.trim() || '✨ Submitted inquiry'
  }
  return cleaned.split('**').map((part, idx) => (idx % 2 === 1 ? <strong key={idx}>{part}</strong> : part))
}

function parseConversationNotesMeta(rawNotes) {
  const text = String(rawNotes || '').trim()
  if (!text) return { customerNote: '', coordinates: '', ip: '' }

  const coordMatch = text.match(/Coordinates:\s*([-\d.]+,\s*[-\d.]+)/i)
  const ipMatch = text.match(/IP:\s*([^)\n]+)/i)
  const coordinates = coordMatch ? coordMatch[1].trim() : ''
  const ip = ipMatch ? ipMatch[1].trim() : ''

  if (!text.startsWith('Inbound Chatbot Interaction:')) {
    return { customerNote: text, coordinates, ip }
  }

  const noteMatch = text.match(/Customer Notes:\s*([\s\S]*?)(?:\n---\s*Full Conversation Transcript\s*---|$)/i)
  let customerNote = noteMatch ? noteMatch[1].trim() : ''
  if (
    !customerNote ||
    customerNote === 'None provided' ||
    customerNote === 'Direct inquiry submitted' ||
    customerNote === '✨ Submit my inquiry directly'
  ) {
    customerNote = ''
  }

  return { customerNote, coordinates, ip }
}

function parseLocationDetails(locationStr, fallbackCity) {
  const raw = String(locationStr || fallbackCity || '').trim()
  if (!raw || raw === 'Browser Verified' || raw === 'Location Verified (Browser)') {
    return { display: raw || 'Browser Verified', parts: [] }
  }
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

  if (parts.length >= 4) {
    return {
      display: raw,
      parts: [
        { label: 'Area', value: parts[0] },
        { label: 'City', value: parts[1] },
        { label: 'State', value: parts[2] },
        { label: 'Country', value: parts.slice(3).join(', ') },
      ],
    }
  }
  if (parts.length === 3) {
    return {
      display: raw,
      parts: [
        { label: 'Area / City', value: parts[0] },
        { label: 'State', value: parts[1] },
        { label: 'Country', value: parts[2] },
      ],
    }
  }
  return { display: raw, parts: [] }
}

function getInitials(name) {
  const words = String(name || 'V').trim().split(/\s+/)
  return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase() || 'V'
}

export default function ConversationsPage({ notify, isSuperAdmin = false }) {
  const { user } = useAuth()
  const role = user?.role || 'AGENT'

  const isSuper = isSuperAdmin || role === 'SUPER_ADMIN'
  const isOwner = role === 'COMPANY_OWNER'
  const canAssignAgents = role === 'COMPANY_OWNER' || role === 'COMPANY_ADMIN'
  const canUpdateStage = role === 'COMPANY_OWNER' || role === 'COMPANY_ADMIN' || role === 'AGENT'
  const canArchive = isOwner

  const [conversations, setConversations] = useState([])
  const [agents, setAgents] = useState([])
  const [companies, setCompanies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Filters
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState('ALL')
  const [interestFilter, setInterestFilter] = useState('ALL')
  const [companyFilter, setCompanyFilter] = useState('ALL')

  // Modals & Busy States
  const [selectedConversation, setSelectedConversation] = useState(null)
  const [archiveTarget, setArchiveTarget] = useState(null)
  const [updatingId, setUpdatingId] = useState('')

  const loadConversations = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (isSuper) {
        const res = await apiClient.get('/platform/conversations', { params: { limit: 300 } })
        setConversations(res.data?.data?.conversations || [])
        setCompanies(res.data?.data?.companies || [])
        setAgents([])
      } else {
        const requests = [apiClient.get('/crm/conversations', { params: { limit: 300 } })]
        if (canAssignAgents) {
          requests.push(apiClient.get('/crm/agents'))
        }
        const [convRes, agentRes] = await Promise.all(requests)
        setConversations(convRes.data?.data?.conversations || [])
        setAgents(agentRes?.data?.data?.agents || [])
      }
    } catch (loadErr) {
      setError(loadErr.response?.data?.message || 'Could not load completed chatbot conversations.')
    } finally {
      setLoading(false)
    }
  }, [isSuper, canAssignAgents])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) loadConversations()
    })
    return () => { active = false }
  }, [loadConversations])

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase()
    return conversations.filter((item) => {
      if (stageFilter !== 'ALL' && item.stage !== stageFilter) return false
      if (interestFilter !== 'ALL' && String(item.interest || '').toUpperCase() !== interestFilter) return false
      if (isSuper && companyFilter !== 'ALL' && item.company?.id !== companyFilter) return false
      if (q) {
        const haystack = [
          item.customer?.name,
          item.customer?.email,
          item.customer?.phone,
          item.location,
          item.city,
          item.templateName,
          item.sourceGroup,
          item.notes,
          item.company?.name,
          item.assignedAgent?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [conversations, search, stageFilter, interestFilter, companyFilter, isSuper])

  const stats = useMemo(() => {
    const total = conversations.length
    const interestedYes = conversations.filter((c) => String(c.interest || '').toUpperCase() === 'YES').length
    const gpsVerified = conversations.filter((c) => Boolean(c.location)).length
    const wonCount = conversations.filter((c) => c.stage === 'WON').length
    return { total, interestedYes, gpsVerified, wonCount }
  }, [conversations])

  async function handleStageUpdate(conversation, nextStage) {
    if (!canUpdateStage || !conversation.leadId) return
    setUpdatingId(conversation.leadId)
    setError('')
    try {
      await apiClient.put(`/crm/leads/${conversation.leadId}`, { stage: nextStage })
      setConversations((prev) =>
        prev.map((row) => (row.leadId === conversation.leadId ? { ...row, stage: nextStage } : row))
      )
      if (selectedConversation?.leadId === conversation.leadId) {
        setSelectedConversation((prev) => (prev ? { ...prev, stage: nextStage } : prev))
      }
      if (notify) notify(`Stage updated to ${nextStage}.`)
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update conversation stage.')
    } finally {
      setUpdatingId('')
    }
  }

  async function handleAssignAgent(conversation, agentId) {
    if (!canAssignAgents || !conversation.leadId) return
    setUpdatingId(conversation.leadId)
    setError('')
    try {
      await apiClient.put(`/crm/leads/${conversation.leadId}`, { assignedAgentId: agentId || null })
      const matchedAgent = agents.find((a) => a.id === agentId) || null
      setConversations((prev) =>
        prev.map((row) =>
          row.leadId === conversation.leadId ? { ...row, assignedAgent: matchedAgent } : row
        )
      )
      if (notify) notify(matchedAgent ? `Assigned to ${matchedAgent.name}.` : 'Agent unassigned.')
    } catch (err) {
      setError(err.response?.data?.message || 'Could not reassign agent.')
    } finally {
      setUpdatingId('')
    }
  }

  async function handleArchiveConfirm() {
    if (!canArchive || !archiveTarget?.leadId) return
    setUpdatingId(archiveTarget.leadId)
    setError('')
    try {
      await apiClient.delete(`/crm/leads/${archiveTarget.leadId}`)
      setConversations((prev) => prev.filter((row) => row.leadId !== archiveTarget.leadId))
      if (selectedConversation?.leadId === archiveTarget.leadId) {
        setSelectedConversation(null)
      }
      setArchiveTarget(null)
      if (notify) notify('Conversation record archived.')
    } catch (err) {
      setError(err.response?.data?.message || 'Could not archive conversation record.')
    } finally {
      setUpdatingId('')
    }
  }

  function handleExportCsv() {
    const headers = [
      'Name',
      'Email',
      'Phone',
      ...(isSuper ? ['Company'] : []),
      'Location',
      'Campaign / Template',
      'Source Group',
      'Group Status',
      'Interest',
      'Stage',
      'Assigned Agent',
      'Notes',
      'Completed At (IST)',
    ]

    const lines = [
      headers.map(csvEscape).join(','),
      ...filteredConversations.map((c) =>
        [
          c.customer?.name || '',
          c.customer?.email || '',
          c.customer?.phone || '',
          ...(isSuper ? [c.company?.name || ''] : []),
          c.location || c.city || '',
          c.templateName || 'Direct Inbound Chat',
          c.sourceGroup || '',
          c.groupValidationStatus || (c.groupValidated ? 'Verified' : 'Direct'),
          c.interest || '',
          c.stage || 'NEW',
          c.assignedAgent?.name || 'Unassigned',
          c.notes || '',
          formatIstDateTime(c.createdAt),
        ]
          .map(csvEscape)
          .join(',')
      ),
    ]

    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `gyanvi-conversations-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    if (notify) notify(`Exported ${filteredConversations.length} conversation records.`)
  }

  const roleDescription = isSuper
    ? 'Platform-wide oversight of all completed Gyanvi chatbot conversations across active workspaces (read-only).'
    : isOwner
    ? 'Full owner access to all completed chatbot conversations, GPS locations, transcripts, agent assignment, and archiving.'
    : canAssignAgents
    ? 'Company-wide completed chatbot conversations. Assign agents, update stages, and export transcripts.'
    : 'Agent view: showing only completed chatbot conversations assigned directly to your account.'

  const accessBadgeText = isSuper
    ? 'Super Admin • All Workspaces (Read-Only)'
    : isOwner
    ? 'Company Owner • Full Access'
    : canAssignAgents
    ? 'Company Admin • Manage & Assign'
    : 'Agent • Assigned Records Only'

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{roleLabels[role]?.toUpperCase() || 'CHATBOT RECORDS'}</p>
          <h1>Completed Conversations</h1>
          <p className="page-description">{roleDescription}</p>
        </div>

        <div className="heading-actions">
          <span className="badge badge-neutral" title="Active Role-Based Access Scope">
            <ShieldCheck size={13} color="#0d9f6e" /> {accessBadgeText}
          </span>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleExportCsv}
            disabled={loading || !filteredConversations.length}
          >
            <Download size={16} /> Export CSV
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={async () => {
              await loadConversations()
              if (notify) notify('Completed conversations refreshed.')
            }}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? 'spinning' : ''} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <p className="campaign-form-error" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <LoadingSkeleton variant="metrics" count={4} label="Loading conversation metrics" />
      ) : (
        <div
          className="contact-stat-row"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))' }}
        >
          <div className="contact-stat">
            <MessageSquare size={17} />
            <span>Completed chats</span>
            <strong>{stats.total}</strong>
            <small className="subtle-small">{role === 'AGENT' ? 'Assigned to you' : 'Total recorded'}</small>
          </div>
          <div className="contact-stat">
            <CheckCheck size={17} />
            <span>Interested (YES)</span>
            <strong>{stats.interestedYes}</strong>
            <small className="subtle-small">High-intent visitors</small>
          </div>
          <div className="contact-stat">
            <MapPin size={17} />
            <span>Location verified</span>
            <strong>{stats.gpsVerified}</strong>
            <small className="subtle-small">Captured browser GPS</small>
          </div>
          <div className="contact-stat">
            <Target size={17} />
            <span>Won conversions</span>
            <strong>{stats.wonCount}</strong>
            <small className="subtle-small">Closed in CRM</small>
          </div>
        </div>
      )}

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h2>
              Chatbot Conversation Records {!loading && `(${filteredConversations.length})`}
            </h2>
            <p>
              {isSuper
                ? 'Cross-company completed chatbot audit log'
                : canAssignAgents
                ? 'Verified visitors who completed the Gyanvi chatbot flow'
                : 'Completed chatbot conversations assigned to you'}
            </p>
          </div>

          <div className="table-controls">
            <label className="table-search" aria-label="Search conversations">
              <Search size={15} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, email, city…"
              />
            </label>

            {isSuper && (
              <select
                className="filter-select"
                aria-label="Filter by company"
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
              >
                <option value="ALL">All companies</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <select
              className="filter-select"
              aria-label="Filter by stage"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
            >
              <option value="ALL">All stages</option>
              {STAGES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              aria-label="Filter by interest"
              value={interestFilter}
              onChange={(e) => setInterestFilter(e.target.value)}
            >
              <option value="ALL">All interest</option>
              <option value="YES">Interested (YES)</option>
              <option value="NEED_DETAILS">Need Details</option>
              <option value="NO">Not Interested (NO)</option>
              <option value="IN_PROGRESS">In Progress / Drop-off</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton variant="table" label="Loading completed chatbot conversations" />
        ) : (
          <div className="table-scroll">
            <table className="conversations-table">
              <thead>
                <tr>
                  <th>Visitor &amp; Contact</th>
                  {isSuper && <th>Company</th>}
                  <th>Verified Location</th>
                  <th>Campaign &amp; Group</th>
                  <th>Interest</th>
                  <th>CRM_Business</th>
                  <th>Stage</th>
                  <th>Assigned Agent</th>
                  <th>Completed (IST)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredConversations.map((conv) => {
                  const isBusy = updatingId === conv.leadId
                  const isGroupInvalid =
                    conv.groupValidationStatus === 'INVALID_GROUP' ||
                    conv.groupValidationStatus === 'INVALID_CAMPAIGN_GROUP'

                  return (
                    <tr key={conv.leadId}>
                      <td>
                        <div className="table-person">
                          <div>
                            <strong>{conv.customer?.name || conv.title || 'Chatbot Visitor'}</strong>
                            <span>
                              {conv.customer?.phone || 'No phone'} &bull; {conv.customer?.email || 'No email'}
                            </span>
                          </div>
                        </div>
                      </td>

                      {isSuper && (
                        <td>
                          <span className="badge badge-neutral">
                            <Building size={12} /> {conv.company?.name || 'Workspace'}
                          </span>
                        </td>
                      )}

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: '#0f172a', fontWeight: 500 }}>
                          <MapPin size={13} color="#16a34a" style={{ flexShrink: 0 }} />
                          <span>{conv.location || conv.city || 'Browser Verified'}</span>
                        </div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className="badge badge-neutral" style={{ alignSelf: 'flex-start', fontSize: 11 }}>
                            {conv.templateName || 'Direct Inbound Chat'}
                          </span>
                          {conv.sourceGroup && (
                            <span
                              className={`badge ${
                                isGroupInvalid ? 'badge-danger' : conv.groupValidated ? 'badge-success' : 'badge-neutral'
                              }`}
                              style={{ alignSelf: 'flex-start', fontSize: 11 }}
                              title={conv.groupValidationStatus || 'Source Group'}
                            >
                              <Users size={11} /> {conv.sourceGroup}
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <span className={`badge badge-${getInterestTone(conv.interest)}`}>
                          {conv.interest || 'N/A'}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span
                            className={`badge badge-${getCrmSyncTone(conv.externalCrmSync?.status)}`}
                            title={conv.externalCrmSync?.lastError || 'External CRM_Business push status'}
                          >
                            {conv.externalCrmSync?.status || 'PENDING'}
                          </span>
                          {!isSuper && conv.externalCrmSync?.status !== 'SYNCED' && (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ fontSize: 10.5, padding: '2px 7px' }}
                              disabled={isBusy}
                              onClick={async () => {
                                setUpdatingId(conv.leadId)
                                try {
                                  const res = await apiClient.post(`/crm/conversations/${conv.leadId}/retry-sync`)
                                  const syncData = res.data?.data?.externalCrmSync
                                  setConversations((prev) =>
                                    prev.map((item) => (item.leadId === conv.leadId ? { ...item, externalCrmSync: syncData } : item))
                                  )
                                  if (notify) {
                                    notify(
                                      syncData?.status === 'SYNCED'
                                        ? 'Conversation synced to CRM_Business.'
                                        : syncData?.lastError || `CRM sync status: ${syncData?.status || 'FAILED'}`
                                    )
                                  }
                                } catch (err) {
                                  if (notify) notify(err.response?.data?.message || 'CRM sync retry failed.')
                                } finally {
                                  setUpdatingId('')
                                }
                              }}
                            >
                              Sync CRM
                            </button>
                          )}
                        </div>
                      </td>

                      <td>
                        {canUpdateStage ? (
                          <select
                            aria-label={`Stage for ${conv.customer?.name || conv.title}`}
                            value={conv.stage || 'NEW'}
                            disabled={isBusy}
                            onChange={(e) => handleStageUpdate(conv, e.target.value)}
                          >
                            {STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`badge badge-${getStageTone(conv.stage)}`}>
                            {conv.stage || 'NEW'}
                          </span>
                        )}
                      </td>

                      <td>
                        {canAssignAgents ? (
                          <select
                            aria-label={`Assign agent for ${conv.customer?.name || conv.title}`}
                            value={conv.assignedAgent?.id || ''}
                            disabled={isBusy}
                            onChange={(e) => handleAssignAgent(conv, e.target.value)}
                          >
                            <option value="">Unassigned</option>
                            {agents.map((ag) => (
                              <option key={ag.id} value={ag.id}>
                                {ag.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: 12.5, color: '#475569' }}>
                            {conv.assignedAgent?.name || (role === 'AGENT' ? 'Assigned to you' : 'Unassigned')}
                          </span>
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap', fontSize: 12.5, color: '#475569' }}>
                        {formatIstDateTime(conv.createdAt)}
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ fontSize: 11.5, padding: '4px 9px' }}
                            onClick={() => setSelectedConversation(conv)}
                            title="View full conversation transcript"
                          >
                            <MessageSquare size={13} /> View Chat
                          </button>
                          {canArchive && (
                            <button
                              type="button"
                              className="button-icon-delete"
                              onClick={() => setArchiveTarget(conv)}
                              disabled={isBusy}
                              title="Archive conversation record"
                              aria-label={`Archive ${conv.customer?.name || 'conversation'}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {!filteredConversations.length && (
              <div className="empty-state">
                <MessageSquare size={22} />
                <strong>No completed conversations found</strong>
                <span>
                  {role === 'AGENT'
                    ? 'Conversations assigned to your account will appear here once visitors complete the chatbot.'
                    : 'Completed visitor conversations from the Gyanvi chatbot will automatically appear here.'}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Transcript & Details Modal */}
      {selectedConversation && (() => {
        const meta = parseConversationNotesMeta(selectedConversation.notes)
        const locDetails = parseLocationDetails(selectedConversation.location, selectedConversation.city)
        const visitorName = selectedConversation.customer?.name || selectedConversation.title || 'Chatbot Visitor'
        const isGroupVerified = Boolean(selectedConversation.groupValidated)
        const transcriptList = Array.isArray(selectedConversation.conversationTranscript)
          ? selectedConversation.conversationTranscript
          : []

        return (
          <div
            className="modal-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelectedConversation(null)
            }}
          >
            <section
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="conv-modal-title"
              style={{ width: 'min(100%, 640px)', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
            >
              {/* Clean Polished Modal Header */}
              <header
                style={{
                  padding: '16px 20px',
                  background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
                  borderBottom: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #092ea0 0%, #2563eb 100%)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: 15,
                      flexShrink: 0,
                      boxShadow: '0 4px 10px rgba(9, 46, 160, 0.2)',
                    }}
                  >
                    {getInitials(visitorName)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2 id="conv-modal-title" style={{ margin: 0, fontSize: 16.5, color: '#0f172a' }}>
                      {visitorName}
                    </h2>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                      Completed on {formatIstDateTime(selectedConversation.createdAt)}
                      {selectedConversation.company?.name ? ` • ${selectedConversation.company.name}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setSelectedConversation(null)}
                  aria-label="Close transcript dialog"
                >
                  <X size={18} />
                </button>
              </header>

              <div style={{ padding: '16px 20px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Structured 2x2 Summary Cards */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 10,
                  }}
                >
                  {/* Card 1: Visitor Contact */}
                  <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '11px 13px' }}>
                    <span style={{ color: '#64748b', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>
                      VISITOR DETAILS
                    </span>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: '#0f172a', marginBottom: 3 }}>
                      {visitorName}
                    </div>
                    <div style={{ fontSize: 12.5, color: '#334155', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {selectedConversation.customer?.phone ? (
                        <a href={`tel:${selectedConversation.customer.phone}`} style={{ color: '#1d4ed8', textDecoration: 'none', fontWeight: 600 }}>
                          {selectedConversation.customer.phone}
                        </a>
                      ) : (
                        <span>No phone</span>
                      )}
                      {selectedConversation.customer?.email ? (
                        <a href={`mailto:${selectedConversation.customer.email}`} style={{ color: '#475569', textDecoration: 'none', wordBreak: 'break-all' }}>
                          {selectedConversation.customer.email}
                        </a>
                      ) : (
                        <span>No email</span>
                      )}
                    </div>
                  </div>

                  {/* Card 2: Verified Location Breakdown */}
                  <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '11px 13px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ color: '#64748b', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.04em' }}>
                        VERIFIED LOCATION
                      </span>
                      {meta.coordinates && (
                        <a
                          href={`https://www.google.com/maps?q=${encodeURIComponent(meta.coordinates.replace(/\s+/g, ''))}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 11, fontWeight: 600, color: '#2563eb', textDecoration: 'none' }}
                        >
                          Open Map ↗
                        </a>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 5, color: '#0f172a', fontWeight: 600, fontSize: 13 }}>
                      <MapPin size={14} color="#16a34a" style={{ marginTop: 2, flexShrink: 0 }} />
                      <span>{locDetails.display}</span>
                    </div>

                    {locDetails.parts.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                        {locDetails.parts.map((part) => (
                          <span
                            key={part.label}
                            style={{
                              fontSize: 11,
                              background: '#f1f5f9',
                              border: '1px solid #e2e8f0',
                              borderRadius: 6,
                              padding: '2px 7px',
                              color: '#334155',
                            }}
                          >
                            <strong style={{ color: '#64748b', fontWeight: 600 }}>{part.label}:</strong> {part.value}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Card 3: Campaign & Group */}
                  <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '11px 13px' }}>
                    <span style={{ color: '#64748b', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.04em', display: 'block', marginBottom: 4 }}>
                      CAMPAIGN &amp; SOURCE GROUP
                    </span>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1d4ed8', marginBottom: 5 }}>
                      {selectedConversation.templateName || 'Direct Inbound Chat'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className={`badge ${isGroupVerified ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: 11 }}>
                        <Users size={11} /> {selectedConversation.sourceGroup || 'Inbound Chatbot Leads'}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 600, color: isGroupVerified ? '#15803d' : '#64748b' }}>
                        {isGroupVerified ? 'Verified Contact' : 'Direct Visitor'}
                      </span>
                    </div>
                  </div>

                  {/* Card 4: Interest, Stage & Agent */}
                  <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '11px 13px' }}>
                    <span style={{ color: '#64748b', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.04em', display: 'block', marginBottom: 5 }}>
                      INTEREST &amp; PIPELINE STAGE
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className={`badge badge-${getInterestTone(selectedConversation.interest)}`}>
                        {selectedConversation.interest || 'N/A'}
                      </span>
                      {canUpdateStage ? (
                        <select
                          aria-label="Update lead stage"
                          value={selectedConversation.stage || 'NEW'}
                          disabled={updatingId === selectedConversation.leadId}
                          onChange={(e) => handleStageUpdate(selectedConversation, e.target.value)}
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            padding: '4px 8px',
                            borderRadius: 7,
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                          }}
                        >
                          {STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`badge badge-${getStageTone(selectedConversation.stage)}`}>
                          {selectedConversation.stage || 'NEW'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 6 }}>
                      Assigned: <strong style={{ color: '#334155' }}>{selectedConversation.assignedAgent?.name || 'Unassigned'}</strong>
                    </div>
                  </div>
                </div>

                {/* Clean Customer Note (Only shown if visitor typed actual requirements) */}
                {meta.customerNote && (
                  <div
                    style={{
                      background: '#fffbeb',
                      border: '1px solid #fde68a',
                      borderRadius: 10,
                      padding: '10px 13px',
                      fontSize: 12.5,
                      color: '#78350f',
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>Visitor Requirement:</strong> {meta.customerNote}
                  </div>
                )}

                {/* Polished Chat Transcript Feed */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ color: '#475569', fontSize: 11.5, fontWeight: 700, letterSpacing: '0.04em' }}>
                      CONVERSATION TRANSCRIPT ({transcriptList.length})
                    </span>
                    {meta.coordinates && (
                      <span style={{ color: '#64748b', fontSize: 11 }}>
                        GPS: {meta.coordinates}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      maxHeight: 290,
                      overflowY: 'auto',
                      background: '#f1f5f9',
                      border: '1px solid #e2e8f0',
                      borderRadius: 12,
                      padding: 14,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {transcriptList.length > 0 ? (
                      transcriptList.map((msg, idx) => {
                        const isBot = String(msg.sender || '').toLowerCase() === 'bot'
                        return (
                          <div
                            key={`${msg.sender}-${idx}`}
                            style={{
                              alignSelf: isBot ? 'flex-start' : 'flex-end',
                              maxWidth: '82%',
                              background: isBot ? '#ffffff' : 'linear-gradient(135deg, #092ea0 0%, #1d4ed8 100%)',
                              color: isBot ? '#1e293b' : '#ffffff',
                              border: isBot ? '1px solid #e2e8f0' : 'none',
                              borderRadius: isBot ? '14px 14px 14px 4px' : '14px 14px 4px 14px',
                              padding: '9px 13px',
                              fontSize: 12.5,
                              lineHeight: 1.5,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                letterSpacing: '0.03em',
                                opacity: isBot ? 0.6 : 0.8,
                                marginBottom: 3,
                              }}
                            >
                              {isBot ? 'GYANVI BOT' : visitorName.toUpperCase()}
                            </div>
                            <div>{renderFormattedText(msg.text)}</div>
                          </div>
                        )
                      })
                    ) : (
                      <span style={{ fontSize: 12.5, color: '#64748b' }}>
                        No step-by-step chat messages stored for this record.
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )
      })()}

      {/* Owner-Only Archive Confirmation Modal */}
      {archiveTarget && canArchive && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setArchiveTarget(null)
          }}
        >
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="archive-modal-title">
            <header>
              <div>
                <h2 id="archive-modal-title">Archive Conversation Record?</h2>
                <p>
                  This will archive the completed conversation for{' '}
                  <strong>{archiveTarget.customer?.name || archiveTarget.title}</strong>.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setArchiveTarget(null)}
                aria-label="Cancel archive"
              >
                <X size={18} />
              </button>
            </header>
            <div className="modal-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setArchiveTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-primary"
                style={{ background: '#dc2626', borderColor: '#dc2626' }}
                disabled={updatingId === archiveTarget.leadId}
                onClick={handleArchiveConfirm}
              >
                {updatingId === archiveTarget.leadId ? 'Archiving…' : 'Archive Record'}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
