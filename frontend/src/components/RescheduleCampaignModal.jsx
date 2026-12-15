import { useEffect, useState } from 'react'
import { Calendar, CheckCircle2, FileText, Play, RefreshCw, Upload, Users, X } from 'lucide-react'
import apiClient from '../api/client'

export default function RescheduleCampaignModal({ campaign, onClose, onSuccess, notify }) {
  const defaultFuture = new Date(Date.now() + 15 * 60 * 1000)
  const defaultLocalIso = new Date(defaultFuture.getTime() - defaultFuture.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)

  const [activeTab, setActiveTab] = useState('timing') // 'timing' | 'template' | 'audience'
  const [sendNow, setSendNow] = useState(false)
  const [scheduledAt, setScheduledAt] = useState(defaultLocalIso)
  const [campaignName, setCampaignName] = useState(campaign?.campaignName || '')

  // Email / WhatsApp config state initialized from current campaign
  const [emailSubject, setEmailSubject] = useState(campaign?.emailConfig?.subject || '')
  const [emailHtml, setEmailHtml] = useState(campaign?.emailConfig?.htmlMessage || '')
  const [emailPlain, setEmailPlain] = useState(campaign?.emailConfig?.plainText || '')
  const [emailFromName, setEmailFromName] = useState(campaign?.emailConfig?.fromName || '')
  const [selectedEmailTmplId, setSelectedEmailTmplId] = useState(campaign?.emailConfig?.templateId || '')
  const [emailTemplateName, setEmailTemplateName] = useState(campaign?.emailConfig?.templateName || '')

  const [waMode, setWaMode] = useState(campaign?.whatsappConfig?.dispatchMode || 'TEMPLATE')
  const [waTemplateName, setWaTemplateName] = useState(campaign?.whatsappConfig?.templateName || campaign?.whatsappConfig?.templateId || '')
  const [waCustomMessage, setWaCustomMessage] = useState(campaign?.whatsappConfig?.customMessage || '')

  // Audience & new data state
  const [audienceMode, setAudienceMode] = useState('KEEP_AND_ADD') // 'KEEP_AND_ADD' | 'CHANGE_SOURCE'
  const [source, setSource] = useState(campaign?.audienceFilter?.source || 'CONTACT_GROUP')
  const [groupId, setGroupId] = useState(campaign?.audienceFilter?.groupId || '')
  const [segmentId, setSegmentId] = useState(campaign?.audienceFilter?.segmentId || '')
  const [leadStage, setLeadStage] = useState(campaign?.audienceFilter?.leadStage || '')
  const [appendManualText, setAppendManualText] = useState('')
  const [recipientMode, setRecipientMode] = useState(
    campaign?.status === 'COMPLETED' ? 'NEW_ONLY' : 'ALL'
  )

  const [emailTemplates, setEmailTemplates] = useState([])
  const [waTemplates, setWaTemplates] = useState([])
  const [groups, setGroups] = useState([])
  const [segments, setSegments] = useState([])
  const [previewCounts, setPreviewCounts] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const showEmail = campaign?.channel === 'email' || campaign?.channel === 'both'
  const showWa = campaign?.channel === 'whatsapp' || campaign?.channel === 'both'

  useEffect(() => {
    let mounted = true
    Promise.all([
      apiClient.get('/email-templates').catch(() => ({ data: { data: { templates: [] } } })),
      apiClient.get('/whatsapp-templates').catch(() => ({ data: { data: { templates: [] } } })),
      apiClient.get('/whatsapp/templates').catch(() => ({ data: { data: { templates: [] } } })),
      apiClient.get('/contacts/groups').catch(() => ({ data: { data: { groups: [] } } })),
      apiClient.get('/contacts/segments').catch(() => ({ data: { data: { segments: [] } } })),
    ]).then(([emailRes, waLocalRes, waCloudRes, groupRes, segRes]) => {
      if (!mounted) return
      setEmailTemplates(emailRes.data?.data?.templates || [])
      const mergedWa = [
        ...(waLocalRes.data?.data?.templates || []),
        ...(waCloudRes.data?.data?.templates || []),
      ]
      const uniqueNames = new Set()
      const cleanWa = []
      for (const item of mergedWa) {
        const name = item.name || item.template_name
        if (name && !uniqueNames.has(name)) {
          uniqueNames.add(name)
          cleanWa.push({ ...item, name })
        }
      }
      setWaTemplates(cleanWa)
      setGroups(groupRes.data?.data?.groups || [])
      setSegments(segRes.data?.data?.segments || [])
    })
    return () => {
      mounted = false
    }
  }, [])

  const buildAudienceFilterPayload = () => {
    if (audienceMode === 'KEEP_AND_ADD') {
      return undefined
    }
    return {
      source,
      groupId: source === 'CONTACT_GROUP' ? groupId : null,
      segmentId: source === 'DYNAMIC_SEGMENT' ? segmentId : null,
      leadStage: source === 'LEADS' ? (leadStage || null) : null,
      consentRequired: campaign?.audienceFilter?.consentRequired ?? true,
    }
  }

  const refreshPreview = async () => {
    if (!campaign?._id) return
    setPreviewLoading(true)
    try {
      const res = await apiClient.post(`/campaigns/${campaign._id}/reschedule-preview`, {
        audienceFilter: buildAudienceFilterPayload(),
        appendManualContacts: appendManualText,
        recipientMode,
      })
      setPreviewCounts(res.data?.data || null)
    } catch {
      setPreviewCounts(null)
    } finally {
      setPreviewLoading(false)
    }
  }

  useEffect(() => {
    refreshPreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceMode, source, groupId, segmentId, leadStage, recipientMode, appendManualText])

  const handleApplyEmailTemplate = (tmplId) => {
    setSelectedEmailTmplId(tmplId)
    const tmpl = emailTemplates.find((t) => String(t._id || t.id) === String(tmplId))
    if (!tmpl) return
    setEmailTemplateName(tmpl.name || '')
    if (tmpl.subject) setEmailSubject(tmpl.subject)
    if (tmpl.htmlContent) setEmailHtml(tmpl.htmlContent)
    if (tmpl.plainText) setEmailPlain(tmpl.plainText)
  }

  const handleCsvUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '')
      const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !/^name\s*,\s*email/i.test(line))
      if (lines.length) {
        setAppendManualText((prev) => (prev ? `${prev.trim()}\n${lines.join('\n')}` : lines.join('\n')))
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    if (!sendNow) {
      const targetDate = new Date(scheduledAt)
      if (!scheduledAt || Number.isNaN(targetDate.getTime()) || targetDate <= new Date()) {
        setErrorMsg('Please select a future date & time or toggle Send Immediately.')
        setActiveTab('timing')
        return
      }
    }

    if (showEmail && !emailSubject.trim()) {
      setErrorMsg('Email subject cannot be empty.')
      setActiveTab('template')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        sendNow,
        scheduledAt: sendNow ? undefined : new Date(scheduledAt).toISOString(),
        campaignName: campaignName.trim() || campaign.campaignName,
        recipientMode,
        audienceFilter: buildAudienceFilterPayload(),
        appendManualContacts: appendManualText.trim() || undefined,
      }

      if (showEmail) {
        payload.emailConfig = {
          templateId: selectedEmailTmplId || undefined,
          templateName: emailTemplateName || undefined,
          subject: emailSubject,
          htmlMessage: emailHtml,
          plainText: emailPlain,
          fromName: emailFromName,
        }
      }
      if (showWa) {
        payload.whatsappConfig = {
          dispatchMode: waMode,
          templateName: waTemplateName,
          customMessage: waCustomMessage,
        }
      }

      const res = await apiClient.put(`/campaigns/${campaign._id}/reschedule`, payload)
      if (notify) {
        notify(res.data?.data?.message || `Campaign "${campaign.campaignName}" updated & scheduled.`)
      }
      if (onSuccess) await onSuccess()
      onClose()
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Failed to update & reschedule campaign.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="campaign-modal-backdrop" onClick={onClose}>
      <div className="campaign-modal-content" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <span className="eyebrow">RESCHEDULE • EDIT TEMPLATE • ADD NEW DATA</span>
            <h2>{campaign?.campaignName}</h2>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </header>

        <div style={{ display: 'flex', gap: 6, padding: '10px 20px 0', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          {[
            { id: 'timing', label: '1. Schedule & Timing', icon: Calendar },
            { id: 'template', label: '2. Template & Content', icon: FileText },
            { id: 'audience', label: '3. Audience & New Data', icon: Users },
          ].map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  fontSize: 12.5,
                  fontWeight: active ? 700 : 600,
                  color: active ? '#0f172a' : '#64748b',
                  background: active ? '#ffffff' : 'transparent',
                  border: '1px solid',
                  borderColor: active ? '#cbd5e1' : 'transparent',
                  borderBottomColor: active ? '#ffffff' : 'transparent',
                  borderRadius: '8px 8px 0 0',
                  marginBottom: -1,
                  cursor: 'pointer',
                }}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            )
          })}
        </div>

        <form onSubmit={handleSubmit} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {errorMsg && (
            <div style={{ padding: '9px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#b91c1c', fontSize: 12.5 }}>
              {errorMsg}
            </div>
          )}

          {activeTab === 'timing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 6 }}>
                  Campaign Name
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setSendNow(false)}
                  style={{
                    padding: '12px',
                    borderRadius: 8,
                    border: !sendNow ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: !sendNow ? '#eff6ff' : '#ffffff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Calendar size={15} color="#2563eb" /> Schedule Future Time
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3 }}>
                    Pick exact date and time to auto-launch.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSendNow(true)}
                  style={{
                    padding: '12px',
                    borderRadius: 8,
                    border: sendNow ? '2px solid #16a34a' : '1px solid #cbd5e1',
                    background: sendNow ? '#f0fdf4' : '#ffffff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Play size={15} color="#16a34a" /> Send Immediately
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3 }}>
                    Queue &amp; start sending within 15 seconds.
                  </div>
                </button>
              </div>

              {!sendNow && (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 6 }}>
                    Scheduled Date &amp; Time *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={scheduledAt}
                    min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                  />
                </div>
              )}
            </div>
          )}

          {activeTab === 'template' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {showEmail && (
                <>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 6 }}>
                      Load Different Email Template (Optional)
                    </label>
                    <select
                      value={selectedEmailTmplId}
                      onChange={(e) => handleApplyEmailTemplate(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff' }}
                    >
                      <option value="">-- Keep current email design or choose template --</option>
                      {emailTemplates.map((t) => (
                        <option key={t._id || t.id} value={t._id || t.id}>
                          {t.name} {t.subject ? `(${t.subject})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                        Email Subject *
                      </label>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                        Sender Name
                      </label>
                      <input
                        type="text"
                        value={emailFromName}
                        placeholder="Gitakshmi Group"
                        onChange={(e) => setEmailFromName(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                      Email HTML Body
                    </label>
                    <textarea
                      rows={5}
                      value={emailHtml}
                      onChange={(e) => setEmailHtml(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, fontFamily: 'monospace' }}
                    />
                  </div>
                </>
              )}

              {showWa && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                        WhatsApp Mode
                      </label>
                      <select
                        value={waMode}
                        onChange={(e) => setWaMode(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="TEMPLATE">Approved Template</option>
                        <option value="DIRECT_MESSAGE">Direct Custom Message</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                        WhatsApp Template
                      </label>
                      <select
                        value={waTemplateName}
                        onChange={(e) => setWaTemplateName(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="">-- Select Template --</option>
                        {waTemplates.map((t) => (
                          <option key={t._id || t.id || t.name} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {waMode === 'DIRECT_MESSAGE' && (
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 5 }}>
                        WhatsApp Message Text
                      </label>
                      <textarea
                        rows={4}
                        value={waCustomMessage}
                        onChange={(e) => setWaCustomMessage(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'audience' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setAudienceMode('KEEP_AND_ADD')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: audienceMode === 'KEEP_AND_ADD' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: audienceMode === 'KEEP_AND_ADD' ? '#eff6ff' : '#ffffff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>Re-Sync Existing Group + Add Data</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>Pulls any newly imported contacts automatically.</div>
                </button>
                <button
                  type="button"
                  onClick={() => setAudienceMode('CHANGE_SOURCE')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: audienceMode === 'CHANGE_SOURCE' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: audienceMode === 'CHANGE_SOURCE' ? '#eff6ff' : '#ffffff',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>Switch Group / Audience Source</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>Pick another contact group or CRM stage.</div>
                </button>
              </div>

              {audienceMode === 'CHANGE_SOURCE' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                      Audience Source
                    </label>
                    <select
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                    >
                      <option value="CONTACT_GROUP">Contact Group</option>
                      <option value="DYNAMIC_SEGMENT">Dynamic Segment</option>
                      <option value="ALL_CONTACTS">All Opted-in Contacts</option>
                      <option value="LEADS">CRM Leads</option>
                      <option value="MANUAL">Manual List Only</option>
                    </select>
                  </div>

                  {source === 'DYNAMIC_SEGMENT' && (
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Dynamic Segment
                      </label>
                      <select
                        value={segmentId}
                        onChange={(e) => setSegmentId(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="">-- Select Segment --</option>
                        {segments.map((seg) => (
                          <option key={seg._id} value={seg._id}>
                            {seg.name} ({seg.cachedCount ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {source === 'CONTACT_GROUP' && (
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Contact Group
                      </label>
                      <select
                        value={groupId}
                        onChange={(e) => setGroupId(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="">-- Select Group --</option>
                        {groups.map((g) => (
                          <option key={g._id || g.id || g.name} value={g.name || g.id || g._id}>
                            {g.name} ({g.contactCount ?? g.count ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {source === 'LEADS' && (
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Lead Stage
                      </label>
                      <select
                        value={leadStage}
                        onChange={(e) => setLeadStage(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="">All Stages</option>
                        <option value="NEW">NEW</option>
                        <option value="CONTACTED">CONTACTED</option>
                        <option value="QUALIFIED">QUALIFIED</option>
                        <option value="PROPOSAL">PROPOSAL</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                    Add Extra / New Contacts (Name, Email, Phone per line)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: '#2563eb', fontWeight: 600, cursor: 'pointer' }}>
                    <Upload size={13} /> Import CSV Rows
                    <input type="file" accept=".csv,.txt" style={{ display: 'none' }} onChange={handleCsvUpload} />
                  </label>
                </div>
                <textarea
                  rows={4}
                  placeholder={'Ravi Sharma,ravi@company.com,+919876543210\nAnita Patel,anita@enterprise.in'}
                  value={appendManualText}
                  onChange={(e) => setAppendManualText(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, fontFamily: 'monospace' }}
                />
              </div>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
                  Who Should Receive This Run?
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer', fontWeight: recipientMode === 'NEW_ONLY' ? 700 : 500 }}>
                    <input
                      type="radio"
                      name="recipientMode"
                      checked={recipientMode === 'NEW_ONLY'}
                      onChange={() => setRecipientMode('NEW_ONLY')}
                    />
                    Only New / Unsent Contacts (Recommended)
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer', fontWeight: recipientMode === 'ALL' ? 700 : 500 }}>
                    <input
                      type="radio"
                      name="recipientMode"
                      checked={recipientMode === 'ALL'}
                      onChange={() => setRecipientMode('ALL')}
                    />
                    Re-send to All Recipients
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Live Audience Summary Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#166534' }}>
              <CheckCircle2 size={15} />
              {previewLoading ? (
                <span>Calculating target recipients…</span>
              ) : previewCounts ? (
                <span>
                  <strong>{previewCounts.targetCount}</strong> recipient(s) queued for this run
                  {previewCounts.alreadySentCount > 0 && recipientMode === 'NEW_ONLY'
                    ? ` (${previewCounts.alreadySentCount} already sent skipped)`
                    : ''}
                  {previewCounts.extraManualCount > 0 ? ` • +${previewCounts.extraManualCount} newly added` : ''}
                </span>
              ) : (
                <span>Ready to reconfigure &amp; dispatch</span>
              )}
            </div>
            <button
              type="button"
              onClick={refreshPreview}
              style={{ border: 'none', background: 'transparent', color: '#15803d', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 600 }}
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
            <button type="button" className="button button-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={submitting}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {sendNow ? <Play size={14} /> : <Calendar size={14} />}
              {submitting ? 'Saving…' : sendNow ? 'Update & Send Now' : 'Confirm Reschedule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
