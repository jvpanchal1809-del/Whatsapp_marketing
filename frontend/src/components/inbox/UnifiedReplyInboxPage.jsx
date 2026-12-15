import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Bot,
  Briefcase,
  CheckCircle2,
  Clock,
  Inbox,
  Mail,
  MailOpen,
  RefreshCw,
  Send,
  Sparkles,
  StickyNote,
  UserCheck,
} from 'lucide-react'
import apiClient from '../../api/client'
import ContactEngagementModal from '../ContactEngagementModal.jsx'
import {
  EmptyState,
  ErrorState,
  IntegrationStatus,
  PageHeader,
  SearchInput,
  StatusBadge,
} from '../ui/EnterpriseUI.jsx'

const FOLDERS = [
  { key: 'all', label: 'All Replies' },
  { key: 'unread', label: 'Unread' },
  { key: 'mine', label: 'Assigned to Me' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'ooo', label: 'Out of Office' },
]

export default function UnifiedReplyInboxPage({ notify }) {
  const [searchParams] = useSearchParams()
  const [threads, setThreads] = useState([])
  const [folderCounts, setFolderCounts] = useState({})
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [folder, setFolder] = useState('all')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState(() => searchParams.get('q') || '')
  const [campaignFilter, setCampaignFilter] = useState(() => searchParams.get('campaignId') || '')

  const [replyText, setReplyText] = useState('')
  const [noteText, setNoteText] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [syncStatus, setSyncStatus] = useState(null)
  const [syncingImap, setSyncingImap] = useState(false)
  const [agents, setAgents] = useState([])
  const [aiAnalysis, setAiAnalysis] = useState(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [creatingLead, setCreatingLead] = useState(false)
  const [contact360Id, setContact360Id] = useState(null)

  const loadSyncStatus = useCallback(() => {
    apiClient
      .get('/email-inbox/sync-status')
      .then((res) => setSyncStatus(res.data?.data || null))
      .catch(() => {})
  }, [])

  const loadThreads = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiClient.get('/email-inbox/threads', {
        params: {
          status: statusFilter,
          folder,
          search: search.trim() || undefined,
          campaignId: campaignFilter || undefined,
        },
      })
      const rows = res.data?.data?.threads || []
      setThreads(rows)
      setFolderCounts(res.data?.data?.folderCounts || {})
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load inbox threads.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, folder, search, campaignFilter])

  useEffect(() => {
    loadThreads()
  }, [loadThreads])

  useEffect(() => {
    loadSyncStatus()
    apiClient
      .get('/crm/agents')
      .then((res) => setAgents(res.data?.data?.agents || []))
      .catch(() => setAgents([]))
  }, [loadSyncStatus])

  const openThread = async (id) => {
    setSelectedId(id)
    setAiAnalysis(null)
    try {
      const res = await apiClient.get(`/email-inbox/threads/${id}`)
      setDetail(res.data?.data || null)
      setThreads((prev) => prev.map((t) => (t._id === id ? { ...t, unread: false } : t)))
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not open thread.', 'error')
    }
  }

  const handleSyncNow = async () => {
    setSyncingImap(true)
    try {
      const res = await apiClient.post('/email-inbox/sync-now')
      const d = res.data?.data
      if (!d?.configured) {
        notify?.(d?.reason || 'IMAP credentials not configured.', 'error')
      } else {
        notify?.('IMAP mailbox synchronization checked.')
      }
      loadSyncStatus()
      await loadThreads()
    } catch (err) {
      notify?.(err.response?.data?.message || 'IMAP sync failed.', 'error')
    } finally {
      setSyncingImap(false)
    }
  }

  const handleReply = async (e) => {
    e.preventDefault()
    if (!selectedId || !replyText.trim() || sending) return
    setSending(true)
    try {
      await apiClient.post(`/email-inbox/threads/${selectedId}/reply`, { bodyText: replyText.trim() })
      setReplyText('')
      notify?.('Reply dispatched with email thread headers.')
      await openThread(selectedId)
      await loadThreads()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to send reply.', 'error')
    } finally {
      setSending(false)
    }
  }

  const handleUpdateThreadMeta = async (patch) => {
    if (!selectedId) return
    try {
      await apiClient.put(`/email-inbox/threads/${selectedId}/status`, patch)
      notify?.('Conversation updated.')
      await openThread(selectedId)
      await loadThreads()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not update conversation.', 'error')
    }
  }

  const handleAddNote = async (e) => {
    e.preventDefault()
    if (!selectedId || !noteText.trim()) return
    try {
      await apiClient.post(`/email-inbox/threads/${selectedId}/notes`, { text: noteText.trim() })
      setNoteText('')
      await openThread(selectedId)
      notify?.('Internal note added.')
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to add note.', 'error')
    }
  }

  const handleAnalyzeWithGyanvi = async () => {
    if (!messages.length || aiBusy) return
    setAiBusy(true)
    try {
      const latestInbound = [...messages].reverse().find((m) => m.direction === 'INBOUND') || messages[messages.length - 1]
      const res = await apiClient.post('/ai/reply-intent', { text: latestInbound?.bodyText || activeThread?.subject || '' })
      setAiAnalysis(res.data?.data || null)
    } catch {
      notify?.('Gyanvi reply classifier unavailable.', 'error')
    } finally {
      setAiBusy(false)
    }
  }

  const handleCreateLeadFromThread = async () => {
    if (!selectedId || creatingLead) return
    setCreatingLead(true)
    try {
      await apiClient.post(`/email-inbox/threads/${selectedId}/create-crm-lead`, {})
      notify?.('CRM lead created from this conversation.')
      await openThread(selectedId)
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to create CRM lead.', 'error')
    } finally {
      setCreatingLead(false)
    }
  }

  const activeThread = detail?.thread
  const messages = detail?.messages || []
  const crmLeads = detail?.crmLeads || []
  const contact = activeThread?.contactId

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PageHeader
        eyebrow="OMNICHANNEL CUSTOMER REPLIES"
        title="Unified Email Reply Inbox"
        subtitle="Manage campaign replies, assign owners, analyze intent with Gyanvi, and convert leads into CRM."
        actions={
          <>
            {syncStatus && (
              <IntegrationStatus
                name="IMAP Mailbox Sync"
                status={syncStatus.configured ? 'CONNECTED' : 'DISCONNECTED'}
                detail={
                  syncStatus.lastSyncedAt
                    ? `Last synced ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}`
                    : syncStatus.configured
                      ? `${syncStatus.accountCount} account(s) ready`
                      : 'Not configured'
                }
              />
            )}
            <button type="button" className="button button-secondary" onClick={handleSyncNow} disabled={syncingImap}>
              <RefreshCw size={14} className={syncingImap ? 'spinning' : ''} /> {syncingImap ? 'Syncing…' : 'Sync Mailboxes'}
            </button>
          </>
        }
      />

      {campaignFilter && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: 12.5 }}>
          <span>Filtered to replies for campaign ID: <code>{campaignFilter}</code></span>
          <button type="button" className="button button-secondary" style={{ fontSize: 11.5, padding: '4px 10px' }} onClick={() => setCampaignFilter('')}>
            Clear Campaign Filter
          </button>
        </div>
      )}

      {error && <ErrorState title="Could not load inbox" message={error} onRetry={loadThreads} />}

      <div className="panel gaxis-3col-inbox" style={{ padding: 14 }}>
        {/* Left Panel: Folders + Search + Conversation List */}
        <div style={{ borderRight: '1px solid #e2e8f0', paddingRight: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {FOLDERS.map((f) => {
              const count = folderCounts[f.key]
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFolder(f.key)}
                  style={{
                    fontSize: 11.5,
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    background: folder === f.key ? '#16a34a' : '#f8fafc',
                    color: folder === f.key ? '#ffffff' : '#334155',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {f.label}{typeof count === 'number' ? ` (${count})` : ''}
                </button>
              )
            })}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search sender or subject..." />
            <select
              aria-label="Filter reply status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
            >
              <option value="ALL">All Statuses</option>
              <option value="NEW">New</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="WAITING">Waiting</option>
              <option value="RESOLVED">Resolved</option>
            </select>
          </div>

          <div style={{ maxHeight: 560, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {threads.length === 0 && !loading ? (
              <EmptyState icon={Inbox} title="No matching replies" description="Inbound campaign replies synced via IMAP appear here." />
            ) : (
              threads.map((t) => (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => openThread(t._id)}
                  style={{
                    textAlign: 'left',
                    padding: 10,
                    borderRadius: 8,
                    border: `1px solid ${selectedId === t._id ? '#16a34a' : '#e2e8f0'}`,
                    background: selectedId === t._id ? '#f0fdf4' : t.unread ? '#fffbeb' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 6 }}>
                    <strong style={{ color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.unread ? '● ' : ''}{t.contactId?.name || t.fromEmail}
                    </strong>
                    <StatusBadge status={t.status} />
                  </div>
                  <div style={{ fontSize: 12, color: '#334155', marginTop: 3, fontWeight: t.unread ? 700 : 500 }}>
                    {t.subject || '(No subject)'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginTop: 4 }}>
                    <span>{t.campaignId?.campaignName || 'Direct Mail'}</span>
                    <span>{t.lastMessageAt ? new Date(t.lastMessageAt).toLocaleDateString() : ''}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Center Panel: Thread History + Quick Actions + Composer */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          {!activeThread ? (
            <EmptyState
              icon={Mail}
              title="Select a conversation"
              description="Choose an inbound reply from the left pane to read the thread, inspect campaign attribution, or dispatch a tracked response."
            />
          ) : (
            <>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>{activeThread.subject}</strong>
                    <StatusBadge status={activeThread.status} />
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    From: <strong>{activeThread.fromEmail}</strong>
                    {activeThread.campaignId?.campaignName ? ` · Campaign: ${activeThread.campaignId.campaignName}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '5px 9px' }}
                    onClick={() => handleUpdateThreadMeta({ unread: !activeThread.unread })}
                  >
                    <MailOpen size={12} /> Mark Unread
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '5px 9px' }}
                    onClick={() => handleUpdateThreadMeta({ status: 'WAITING' })}
                  >
                    <Clock size={12} /> Snooze / Waiting
                  </button>
                  {activeThread.status !== 'RESOLVED' ? (
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ fontSize: 11.5, padding: '5px 9px' }}
                      onClick={() => handleUpdateThreadMeta({ status: 'RESOLVED' })}
                    >
                      <CheckCircle2 size={12} /> Resolve
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 11.5, padding: '5px 9px' }}
                      onClick={() => handleUpdateThreadMeta({ status: 'OPEN' })}
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>

              {/* Message Thread */}
              <div style={{ maxHeight: 330, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
                {messages.map((m) => {
                  const outbound = m.direction === 'OUTBOUND'
                  return (
                    <div
                      key={m._id}
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: outbound ? '#eff6ff' : '#f8fafc',
                        border: `1px solid ${outbound ? '#bfdbfe' : '#e2e8f0'}`,
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginBottom: 4 }}>
                        <span>
                          <strong>{outbound ? 'Sent by Team' : `Reply from ${m.fromEmail || activeThread.fromEmail}`}</strong>
                        </span>
                        <span>{new Date(m.receivedAt).toLocaleString()}</span>
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, color: '#0f172a' }}>{m.bodyText}</div>
                    </div>
                  )
                })}
              </div>

              {/* Gyanvi AI Reply Assistant */}
              <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Bot size={14} color="#2563eb" /> Gyanvi Reply Assistant
                  </span>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '4px 10px' }}
                    disabled={aiBusy}
                    onClick={handleAnalyzeWithGyanvi}
                  >
                    <Sparkles size={12} /> {aiBusy ? 'Analyzing…' : 'Classify Intent'}
                  </button>
                </div>
                {aiAnalysis && (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div>
                      <strong>Intent:</strong> {aiAnalysis.intent} ({aiAnalysis.confidence} confidence)
                    </div>
                    <div>
                      <strong>Recommended Action:</strong> {aiAnalysis.recommendedAction}
                    </div>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ alignSelf: 'flex-start', fontSize: 11.5, padding: '3px 9px', marginTop: 2 }}
                      onClick={() =>
                        setReplyText(
                          `Hi ${contact?.name || 'there'},\n\nThank you for your reply regarding "${activeThread.subject}". I would be happy to share next steps or schedule a brief call at your convenience.\n\nBest regards,\nGitakshmi Team`
                        )
                      }
                    >
                      Insert Draft Response (Review Before Sending)
                    </button>
                  </div>
                )}
              </div>

              {/* Reply Composer */}
              <form onSubmit={handleReply} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="inbox-reply-textarea" style={{ fontSize: 12, fontWeight: 700 }}>
                  Reply to {activeThread.fromEmail}
                </label>
                <textarea
                  id="inbox-reply-textarea"
                  rows={3}
                  placeholder="Write an email reply (preserves Message-ID / In-Reply-To threading headers)..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="button button-primary" disabled={sending || !replyText.trim()}>
                    <Send size={13} /> {sending ? 'Sending…' : 'Send Threaded Reply'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Right Panel: Contact Context, Assignment, CRM Lead & Notes */}
        <div style={{ borderLeft: '1px solid #e2e8f0', paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!activeThread ? (
            <div style={{ fontSize: 12.5, color: '#64748b', padding: 12 }}>
              Contact intelligence, CRM linkage, and agent assignment appear here when a thread is selected.
            </div>
          ) : (
            <>
              <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Contact Profile</div>
                <strong style={{ display: 'block', marginTop: 4, fontSize: 14, color: '#0f172a' }}>
                  {contact?.name || activeThread.fromEmail}
                </strong>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{activeThread.fromEmail}</div>
                {contact?.phone && <div style={{ fontSize: 12, color: '#475569' }}>{contact.phone}</div>}
                {contact?.companyName && <div style={{ fontSize: 12, color: '#475569' }}>{contact.companyName}</div>}
                {contact && (
                  <div style={{ marginTop: 6, fontSize: 11.5, color: '#334155' }}>
                    Lead Score: <b>{contact.leadScore ?? 0}</b> ({contact.leadCategory || 'UNENGAGED'})
                  </div>
                )}
                {contact?._id && (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ marginTop: 8, width: '100%', fontSize: 11.5, padding: '5px 10px' }}
                    onClick={() => setContact360Id(contact._id)}
                  >
                    Open Contact 360° Profile
                  </button>
                )}
              </div>

              {/* Agent Assignment */}
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                <label htmlFor="inbox-assign-agent" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                  <UserCheck size={13} /> Assigned Owner
                </label>
                <select
                  id="inbox-assign-agent"
                  value={activeThread.assignedAgentId?._id || activeThread.assignedAgentId || ''}
                  onChange={(e) => handleUpdateThreadMeta({ assignedAgentId: e.target.value || null })}
                  style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                >
                  <option value="">Unassigned</option>
                  {agents.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name || a.email} ({a.role})
                    </option>
                  ))}
                </select>
              </div>

              {/* CRM Linkage */}
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Briefcase size={13} /> CRM Leads ({crmLeads.length})
                  </span>
                  <Link to="/crm" style={{ fontSize: 11.5, color: '#16a34a', fontWeight: 600 }}>Open CRM</Link>
                </div>
                {crmLeads.map((l) => (
                  <div key={l._id} style={{ fontSize: 11.5, padding: 6, borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <strong>{l.title}</strong>
                    <div style={{ color: '#64748b' }}>Stage: {l.stage}</div>
                  </div>
                ))}
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ fontSize: 11.5, padding: '6px 10px' }}
                  disabled={creatingLead}
                  onClick={handleCreateLeadFromThread}
                >
                  <Briefcase size={12} /> {creatingLead ? 'Creating…' : 'Create / Sync CRM Lead'}
                </button>
              </div>

              {/* Internal Notes */}
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <StickyNote size={13} color="#f59e0b" /> Internal Team Notes
                </div>
                <form onSubmit={handleAddNote} style={{ display: 'flex', gap: 6 }}>
                  <input
                    aria-label="Add internal note"
                    placeholder="Add private note..."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                  />
                  <button type="submit" className="button button-secondary" style={{ fontSize: 11.5 }}>Save</button>
                </form>
                <div style={{ maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(activeThread.notes || []).map((n, i) => (
                    <div key={i} style={{ fontSize: 11.5, color: '#475569', background: '#f8fafc', padding: 6, borderRadius: 6 }}>
                      <strong>{n.authorName}:</strong> {n.text}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {contact360Id && <ContactEngagementModal contactId={contact360Id} onClose={() => setContact360Id(null)} />}
    </section>
  )
}
