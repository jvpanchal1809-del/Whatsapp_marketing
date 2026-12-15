import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  Building2,
  Clock,
  Eye,
  Globe,
  Link2,
  Mail,
  MapPin,
  MousePointerClick,
  Phone,
  Route,
  ShieldAlert,
  Tag,
  User,
  X,
} from 'lucide-react'
import apiClient from '../api/client'

const SOURCE_LABELS = {
  email_cta: { text: 'Email CTA', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  chatbot_button: { text: 'Chatbot Button', bg: '#f3e8ff', color: '#7e22ce', border: '#e9d5ff' },
  chatbot_open: { text: 'Chatbot Opened', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' },
  website_nav: { text: 'Website Page', bg: '#fef3c7', color: '#b45309', border: '#fde68a' },
  website_click: { text: 'Website Click', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' },
  whatsapp_cta: { text: 'WhatsApp Link', bg: '#dcfce7', color: '#15803d', border: '#bbf7d0' },
}

export function SourceBadge({ source }) {
  const meta = SOURCE_LABELS[source] || { text: 'Link Click', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 7px',
        borderRadius: 999,
        fontSize: 10,
        fontWeight: 700,
        background: meta.bg,
        color: meta.color,
        border: `1px solid ${meta.border}`,
        whiteSpace: 'nowrap',
      }}
    >
      {meta.text}
    </span>
  )
}

function isTrackableEmailHref(rawHref = '') {
  const clean = String(rawHref || '').trim()
  if (!/^(https?:\/\/|\/chat(?:\?|$))/i.test(clean)) return false
  if (
    clean.includes('/api/public/track/') ||
    clean.includes('/api/v1/email/track/') ||
    clean.includes('/api/public/campaigns/view/')
  ) {
    return false
  }
  return true
}

function buildAnnotatedEmailHtml(renderedHtml = '', hyperlinks = [], focusedPosition = null) {
  if (!renderedHtml) return ''
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(renderedHtml, 'text/html')
    const anchors = Array.from(doc.querySelectorAll('a[href]'))
    const emailLinks = (hyperlinks || []).filter((cl) => !cl.source || cl.source === 'email_cta')

    let pos = 0
    anchors.forEach((a) => {
      const rawHref = (a.getAttribute('href') || '').trim()
      if (!isTrackableEmailHref(rawHref)) return
      pos += 1

      // Strict position-based matching first; fallback to URL ONLY for legacy clicks lacking position
      const matched = emailLinks.filter((cl) => {
        if (cl.position && Number(cl.position) > 0) {
          return Number(cl.position) === pos
        }
        return cl.url && rawHref && rawHref === cl.url
      })
      const count = matched.reduce((sum, item) => sum + (item.clickCount || 1), 0)

      if (count > 0) {
        const onlyScanner = matched.every((m) => Boolean(m.scannerSuspected))
        const isFocused = focusedPosition !== null && Number(focusedPosition) === pos
        const ringColor = isFocused ? '#ea580c' : onlyScanner ? '#d97706' : '#7c3aed'
        const badgeBg = isFocused ? '#ea580c' : onlyScanner ? '#b45309' : '#7c3aed'

        a.setAttribute('data-gaxis-pos', String(pos))
        a.style.outline = `${isFocused ? '4px' : '3px'} solid ${ringColor}`
        a.style.outlineOffset = '3px'
        a.style.boxShadow = isFocused
          ? '0 0 0 6px rgba(234, 88, 12, 0.28)'
          : onlyScanner
            ? '0 0 0 4px rgba(217, 119, 6, 0.18)'
            : '0 0 0 5px rgba(124, 58, 237, 0.22)'

        const badge = doc.createElement('span')
        badge.textContent = onlyScanner ? `#${pos} • ${count}x SCAN` : `#${pos} • ${count}x CLICKED`
        badge.style.cssText =
          `display:inline-block;margin-left:6px;padding:2px 7px;border-radius:999px;background:${badgeBg};color:#ffffff;font-size:10px;font-weight:700;font-family:Arial,sans-serif;vertical-align:middle;line-height:1.2;`
        a.appendChild(badge)
      }
    })

    return `<!DOCTYPE html><html><head>${doc.head?.innerHTML || ''}</head><body>${doc.body?.innerHTML || renderedHtml}</body></html>`
  } catch {
    return renderedHtml
  }
}

export default function RecipientJourneyModal({ initialLog, onClose, onOpenContact360 }) {
  const [fullLog, setFullLog] = useState(initialLog)
  const [contactProfile, setContactProfile] = useState(null)
  const [campaignInfo, setCampaignInfo] = useState(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [tab, setTab] = useState('map') // 'map' | 'timeline'
  const [focusedPosition, setFocusedPosition] = useState(null)
  const iframeRef = useRef(null)

  useEffect(() => {
    if (!initialLog?._id) return
    let mounted = true
    queueMicrotask(() => {
      if (!mounted) return
      setFullLog(initialLog)
      setContactProfile(null)
      setCampaignInfo(null)
      setFocusedPosition(null)
      setLoadingDetail(true)
    })
    apiClient
      .get(`/campaigns/logs/${initialLog._id}`)
      .then((res) => {
        if (!mounted) return
        const d = res.data?.data || {}
        if (d.log) setFullLog(d.log)
        if (d.contactProfile) setContactProfile(d.contactProfile)
        if (d.campaignInfo) setCampaignInfo(d.campaignInfo)
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingDetail(false)
      })
    return () => {
      mounted = false
    }
  }, [initialLog])

  const log = fullLog || initialLog
  const hyperlinkStats = useMemo(() => (Array.isArray(log?.hyperlinkStats) ? log.hyperlinkStats : []), [log])
  const clickedLinks = useMemo(() => (Array.isArray(log?.clickedLinks) ? log.clickedLinks : []), [log])
  const journeyEvents = useMemo(() => (Array.isArray(log?.journeyEvents) ? log.journeyEvents : []), [log])

  // Group hyperlinks preserving exact position (#1, #2...) so duplicate destination URLs stay distinguishable
  const hyperlinkRows = useMemo(() => {
    if (hyperlinkStats.length > 0) {
      return [...hyperlinkStats].sort((a, b) => (b.clickCount || 1) - (a.clickCount || 1))
    }
    const map = new Map()
    for (const cl of clickedLinks) {
      const url = cl.url || ''
      const label = cl.label || url
      const pos = cl.position ? Number(cl.position) : null
      const key = pos ? `${url}::pos::${pos}` : `${url}::${label}`
      const existing = map.get(key)
      if (existing) {
        existing.clickCount += 1
        existing.lastClickedAt = cl.clickedAt || existing.lastClickedAt
        if (!cl.scannerSuspected) existing.scannerSuspected = false
        if (cl.device) existing.lastDevice = cl.device
      } else {
        map.set(key, {
          url,
          label,
          source: cl.source || 'email_cta',
          position: pos,
          clickCount: 1,
          scannerSuspected: Boolean(cl.scannerSuspected),
          firstClickedAt: cl.clickedAt || null,
          lastClickedAt: cl.clickedAt || null,
          lastDevice: cl.device || '',
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.clickCount - a.clickCount)
  }, [hyperlinkStats, clickedLinks])

  const emailLinkPositions = useMemo(
    () => hyperlinkRows.filter((h) => (!h.source || h.source === 'email_cta') && h.position),
    [hyperlinkRows]
  )

  const totalHyperlinkClicks = useMemo(
    () => hyperlinkRows.reduce((sum, item) => sum + (item.clickCount || 1), 0),
    [hyperlinkRows]
  )

  const hasScannerClicks = useMemo(
    () => hyperlinkRows.some((h) => h.scannerSuspected) || clickedLinks.some((c) => c.scannerSuspected),
    [hyperlinkRows, clickedLinks]
  )

  const annotatedEmailHtml = useMemo(
    () => buildAnnotatedEmailHtml(log?.renderedHtml || '', hyperlinkRows, focusedPosition),
    [log?.renderedHtml, hyperlinkRows, focusedPosition]
  )

  const handleFocusPosition = (pos) => {
    setFocusedPosition(pos)
    try {
      const doc = iframeRef.current?.contentDocument
      const target = doc?.querySelector(`[data-gaxis-pos="${pos}"]`)
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    } catch {
      // Ignore cross-origin sandbox limits if any
    }
  }

  if (!log) return null

  const displayName = contactProfile?.name || log.recipientName || (log.recipientEmail ? log.recipientEmail.split('@')[0] : 'Customer')
  const displayEmail = contactProfile?.email || log.recipientEmail || ''
  const displayPhone = contactProfile?.phone || log.recipientPhone || ''
  const companyName = contactProfile?.companyName || ''
  const customFieldEntries = Object.entries(contactProfile?.customFields || {}).filter(
    ([k, v]) => v !== null && v !== undefined && String(v).trim() !== '' && !['company', 'companyname', 'organization'].includes(k.toLowerCase())
  )
  const resolvedContactId = contactProfile?.contactId || log.recipientId

  return (
    <div className="campaign-modal-backdrop" onClick={onClose} style={{ zIndex: 1100 }}>
      <div className="campaign-modal-content" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <header className="modal-header" style={{ alignItems: 'flex-start', gap: 12 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <span className="eyebrow">RECIPIENT ENGAGEMENT &amp; CLICK AUDIT</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
              <h2 style={{ margin: 0 }}>{displayName}</h2>
              {companyName && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                    fontSize: 11.5,
                    fontWeight: 700,
                  }}
                >
                  <Building2 size={12} /> {companyName}
                </span>
              )}
              {contactProfile?.lifecycleStage && (
                <span className="badge badge-neutral" style={{ fontSize: 10.5 }}>
                  {contactProfile.lifecycleStage}
                </span>
              )}
              <span className={`badge ${log.status === 'CLICKED' ? 'badge-blue' : log.status === 'OPENED' ? 'badge-green' : 'badge-neutral'}`} style={{ fontSize: 10.5 }}>
                {log.status}
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 6, fontSize: 12, color: '#475569' }}>
              {displayEmail && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Mail size={12} color="#64748b" /> {displayEmail}
                </span>
              )}
              {displayPhone && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Phone size={12} color="#64748b" /> {displayPhone}
                </span>
              )}
              {contactProfile?.designation && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <User size={12} color="#64748b" /> {contactProfile.designation}
                </span>
              )}
              {(contactProfile?.city || contactProfile?.country) && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} color="#64748b" /> {[contactProfile.city, contactProfile.country].filter(Boolean).join(', ')}
                </span>
              )}
              {contactProfile?.groups?.length > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Tag size={12} color="#64748b" /> Group: <strong>{contactProfile.groups.join(', ')}</strong>
                </span>
              )}
            </div>

            {(campaignInfo || customFieldEntries.length > 0) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {campaignInfo?.campaignName && (
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#334155' }}>
                    Campaign: <strong>{campaignInfo.campaignName}</strong>
                  </span>
                )}
                {campaignInfo?.templateName && (
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }}>
                    Template: <strong>{campaignInfo.templateName}</strong>
                  </span>
                )}
                {contactProfile?.tags?.map((t) => (
                  <span key={t} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#92400e' }}>
                    #{t}
                  </span>
                ))}
                {customFieldEntries.slice(0, 6).map(([k, v]) => (
                  <span key={k} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#475569' }}>
                    {k}: <strong>{String(v)}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {resolvedContactId && onOpenContact360 && (
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '6px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => onOpenContact360(resolvedContactId)}
              >
                <BarChart3 size={14} /> Contact 360°
              </button>
            )}
            <button type="button" className="close-btn" onClick={onClose} aria-label="Close modal">
              <X size={18} />
            </button>
          </div>
        </header>

        <div style={{ display: 'flex', gap: 6, padding: '10px 20px 0', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          {[
            { id: 'map', label: `Email Click Map (${emailLinkPositions.length || hyperlinkRows.length})`, icon: Eye },
            { id: 'timeline', label: `Activity Timeline (${Math.max(journeyEvents.length, clickedLinks.length)})`, icon: Route },
          ].map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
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
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '70vh', overflowY: 'auto' }}>
          {/* Summary Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, background: '#f8fafc', padding: 12, borderRadius: 8, fontSize: 12 }}>
            <div><span style={{ color: '#64748b', display: 'block' }}>Dispatched</span><strong>{log.dispatchedAt ? new Date(log.dispatchedAt).toLocaleString() : '—'}</strong></div>
            <div><span style={{ color: '#64748b', display: 'block' }}>Opens</span><strong>{log.openCount || 0}x</strong> {log.openDevice ? `• ${log.openDevice}` : ''}</div>
            <div><span style={{ color: '#64748b', display: 'block' }}>Unique Links Clicked</span><strong>{hyperlinkRows.length}</strong></div>
            <div><span style={{ color: '#64748b', display: 'block' }}>Total Link Clicks</span><strong style={{ color: '#7e22ce' }}>{Math.max(log.clickCount || 0, totalHyperlinkClicks)}x</strong></div>
          </div>

          {hasScannerClicks && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12, color: '#92400e' }}>
              <ShieldAlert size={15} style={{ flexShrink: 0 }} />
              <span>
                Multiple link positions were hit simultaneously in a rapid burst — likely an automated corporate email security scanner checking links. Exact element positions remain highlighted individually below.
              </span>
            </div>
          )}

          {loadingDetail && (
            <div style={{ fontSize: 12, color: '#64748b' }}>Loading full recipient profile &amp; click map…</div>
          )}

          {tab === 'map' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Exact Clicked Position Quick-Jump Bar */}
              {emailLinkPositions.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Link2 size={13} /> Exact Clicked Elements:
                  </span>
                  {emailLinkPositions.map((h, i) => {
                    const isActive = focusedPosition === Number(h.position)
                    return (
                      <button
                        key={`${h.position}-${i}`}
                        type="button"
                        onClick={() => handleFocusPosition(Number(h.position))}
                        style={{
                          padding: '3px 9px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: '1px solid',
                          borderColor: isActive ? '#ea580c' : h.scannerSuspected ? '#fcd34d' : '#c4b5fd',
                          background: isActive ? '#ffedd5' : h.scannerSuspected ? '#fffbeb' : '#faf5ff',
                          color: isActive ? '#c2410c' : h.scannerSuspected ? '#b45309' : '#6b21a8',
                        }}
                      >
                        #{h.position} {String(h.label || h.url).slice(0, 28)} ({h.clickCount}x{h.scannerSuspected ? ' Scan' : ''})
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Clean Exact Email Click Map */}
              {log.renderedHtml ? (
                <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '10px 14px', background: '#0f172a', color: '#ffffff', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Eye size={14} /> Email Link Click Map (Exact Clicked Position Highlighted)
                    </span>
                    <span style={{ fontSize: 11, color: '#cbd5e1' }}>
                      {hyperlinkRows.filter((h) => !h.source || h.source === 'email_cta').length} distinct element(s) clicked
                    </span>
                  </div>
                  <iframe
                    ref={iframeRef}
                    title="Email Link Click Map"
                    sandbox="allow-same-origin"
                    srcDoc={annotatedEmailHtml}
                    style={{ width: '100%', height: 440, border: 0, display: 'block', background: '#ffffff' }}
                  />
                </div>
              ) : (
                <div style={{ padding: 20, borderRadius: 10, border: '1px dashed #cbd5e1', textAlign: 'center', fontSize: 12.5, color: '#64748b' }}>
                  No rendered email preview stored for this log. Switch to the Activity Timeline tab for link click details.
                </div>
              )}
            </div>
          )}

          {tab === 'timeline' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Hyperlinks Clicked by Recipient Table moved cleanly into Activity Timeline */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '10px 14px', background: '#faf5ff', borderBottom: '1px solid #e9d5ff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#6b21a8', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <MousePointerClick size={14} /> Hyperlinks Clicked by Recipient (Storage-Free Report)
                  </span>
                  <span style={{ fontSize: 11.5, color: '#7e22ce', fontWeight: 600 }}>
                    {totalHyperlinkClicks} total click(s)
                  </span>
                </div>

                {hyperlinkRows.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="logs-table" style={{ width: '100%', fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th>Pos &amp; Hyperlink / CTA</th>
                          <th>Source</th>
                          <th>Clicks</th>
                          <th>Share</th>
                          <th>First Click</th>
                          <th>Last Click</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hyperlinkRows.map((h, idx) => {
                          const sharePct = totalHyperlinkClicks > 0 ? Math.round(((h.clickCount || 1) / totalHyperlinkClicks) * 100) : 0
                          return (
                            <tr key={`${h.url}-${h.position || idx}-${idx}`}>
                              <td style={{ maxWidth: 280 }}>
                                <div style={{ fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  {h.position ? (
                                    <span style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 999, background: '#f3e8ff', color: '#7e22ce', fontWeight: 800 }}>
                                      #{h.position}
                                    </span>
                                  ) : null}
                                  <span>{h.label || h.url}</span>
                                  {h.scannerSuspected && (
                                    <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 700 }}>
                                      Scanner Burst
                                    </span>
                                  )}
                                </div>
                                <a
                                  href={h.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ fontSize: 11, color: '#2563eb', wordBreak: 'break-all', textDecoration: 'none' }}
                                >
                                  {h.url}
                                </a>
                              </td>
                              <td><SourceBadge source={h.source} /></td>
                              <td>
                                <span style={{ padding: '2px 8px', borderRadius: 999, background: '#f3e8ff', color: '#7e22ce', fontWeight: 700 }}>
                                  {h.clickCount || 1}x
                                </span>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <div style={{ width: 48, height: 5, background: '#f1f5f9', borderRadius: 999, overflow: 'hidden' }}>
                                    <div style={{ width: `${sharePct}%`, height: '100%', background: '#7c3aed' }} />
                                  </div>
                                  <span style={{ fontSize: 11, color: '#475569' }}>{sharePct}%</span>
                                </div>
                              </td>
                              <td style={{ fontSize: 11, color: '#64748b' }}>
                                {h.firstClickedAt ? new Date(h.firstClickedAt).toLocaleString() : '—'}
                              </td>
                              <td style={{ fontSize: 11, color: '#64748b' }}>
                                {h.lastClickedAt ? new Date(h.lastClickedAt).toLocaleString() : '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, padding: 16, fontSize: 12, color: '#64748b' }}>
                    No hyperlink clicks recorded for this recipient yet.
                  </p>
                )}
              </div>

              {/* Chronological Activity Timeline */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={14} color="#2563eb" /> Chronological Activity Timeline
                </div>
                {journeyEvents.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {[...journeyEvents].reverse().map((ev, idx) => (
                      <div
                        key={ev._id || idx}
                        style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <SourceBadge source={ev.source} />
                            <strong style={{ fontSize: 12, color: '#0f172a' }}>{ev.label || ev.eventType}</strong>
                            {(ev.scannerSuspected || ev.device === 'Security Scanner') && (
                              <span style={{ fontSize: 10, padding: '1px 6px', background: '#fef3c7', color: '#92400e', borderRadius: 999, fontWeight: 700 }}>
                                Automated Security Scanner
                              </span>
                            )}
                            {ev.scrollDepthPct !== null && ev.scrollDepthPct !== undefined && (
                              <span style={{ fontSize: 10.5, padding: '1px 6px', background: '#fef3c7', color: '#92400e', borderRadius: 999 }}>
                                Scroll {ev.scrollDepthPct}%
                              </span>
                            )}
                            {ev.durationSec ? (
                              <span style={{ fontSize: 10.5, padding: '1px 6px', background: '#e0f2fe', color: '#0369a1', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Clock size={10} /> {ev.durationSec}s
                              </span>
                            ) : null}
                          </div>
                          {ev.pageUrl && (
                            <div style={{ fontSize: 11, color: '#2563eb', marginTop: 2, wordBreak: 'break-all' }}>{ev.pageUrl}</div>
                          )}
                          {ev.detail && (
                            <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{ev.detail}</div>
                          )}
                        </div>
                        <div style={{ textAlign: 'right', fontSize: 11, color: '#64748b', flexShrink: 0 }}>
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : clickedLinks.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {[...clickedLinks].reverse().map((cl, idx) => (
                      <div key={cl._id || idx} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', display: 'flex', justifyContent: 'space-between' }}>
                        <div>
                          <SourceBadge source={cl.source} />{' '}
                          {cl.position ? <strong style={{ fontSize: 11.5, color: '#7e22ce' }}>#{cl.position} </strong> : null}
                          <strong style={{ fontSize: 12 }}>{cl.label || cl.url}</strong>
                          <div style={{ fontSize: 11, color: '#2563eb' }}>{cl.url}</div>
                        </div>
                        <span style={{ fontSize: 11, color: '#64748b' }}>{cl.clickedAt ? new Date(cl.clickedAt).toLocaleString() : '—'}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>No open or link activity logged yet.</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
