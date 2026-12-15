import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import apiClient from '../../api/client'

const COHORT_OPTIONS = [
  { id: 'UNOPENED', label: 'Unopened (Non-Openers)', desc: 'Delivered emails with 0 opens across prior waves', channel: 'email' },
  { id: 'OPENED_NO_CLICK', label: 'Opened, Not Clicked', desc: 'Opened prior email(s) but did not click CTA link', channel: 'email' },
  { id: 'CLICKED_NO_REPLY', label: 'Clicked CTA, No Reply', desc: 'Clicked link with zero reply or form conversion', channel: 'whatsapp' },
  { id: 'BOUNCED_FALLBACK_WA', label: 'Email Bounced → WhatsApp', desc: 'Failed/bounced email recovered via valid WhatsApp', channel: 'whatsapp' },
  { id: 'ALL_NON_RESPONDERS', label: 'All Non-Responders', desc: 'All delivered contacts with no reply or conversion', channel: 'email' },
]

export default function CampaignFollowUpsPanel({ campaign, notify, onRefreshParent }) {
  const campaignId = campaign?._id || campaign?.id
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)

  const [showComposer, setShowComposer] = useState(false)
  const [waveName, setWaveName] = useState('Follow-Up Wave')
  const [cohort, setCohort] = useState('UNOPENED')
  const [channel, setChannel] = useState('email')
  const [subject, setSubject] = useState(`Re: ${campaign?.emailConfig?.subject || campaign?.campaignName || 'Quick Follow-up'}`)
  const [htmlMessage, setHtmlMessage] = useState('<p>Hi {{name}}, following up on our previous email. Let us know if you would like to connect.</p>')
  const [whatsappTemplateName, setWhatsappTemplateName] = useState('')
  const [delayHours, setDelayHours] = useState(48)
  const [minGapHours, setMinGapHours] = useState(24)
  const [launchNow, setLaunchNow] = useState(true)
  const [stopOnReply, setStopOnReply] = useState(true)
  const [stopOnConversion, setStopOnConversion] = useState(true)

  const reload = useCallback(async () => {
    if (!campaignId) return
    setLoading(true)
    try {
      const res = await apiClient.get(`/campaigns/${campaignId}/follow-ups`)
      setData(res.data?.data || null)
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [campaignId])

  useEffect(() => {
    let active = true
    if (!campaignId) return undefined
    apiClient.get(`/campaigns/${campaignId}/follow-ups`)
      .then((res) => { if (active) setData(res.data?.data || null) })
      .catch(() => { if (active) setData(null) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [campaignId])

  const apply4LayerPreset = async () => {
    setBusy(true)
    try {
      await apiClient.post(`/campaigns/${campaignId}/follow-ups`, { action: 'APPLY_4LAYER_PRESET' })
      notify?.('4-Layer Behavioral Follow-Up Sequence attached cleanly.')
      await reload()
      onRefreshParent?.(true)
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not apply 4-Layer preset.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleLaunchOrScheduleWave = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await apiClient.post(`/campaigns/${campaignId}/follow-ups`, {
        name: waveName.trim() || `Follow-Up: ${cohort}`,
        conditionCohort: cohort,
        channel,
        subject: subject.trim(),
        htmlMessage,
        whatsappTemplateName: whatsappTemplateName.trim(),
        delayHours: launchNow ? 0 : Number(delayHours || 48),
        minGapHoursFromLastTouch: Number(minGapHours ?? 24),
        launchNow,
        stopOnReply,
        stopOnConversion,
      })
      notify?.(res.data?.data?.message || 'Follow-up wave saved.')
      setShowComposer(false)
      await reload()
      onRefreshParent?.(true)
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to schedule follow-up wave.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleCancelWave = async (stepIndex) => {
    setBusy(true)
    try {
      await apiClient.patch(`/campaigns/${campaignId}/follow-ups/${stepIndex}/cancel`)
      notify?.(`Follow-up wave #${stepIndex} cancelled.`)
      await reload()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not cancel wave.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const cohortCounts = data?.cohortCounts || {}
  const sequence = data?.sequence || []
  const waves = data?.waves || []
  const uplift = data?.uplift || {}

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Uplift Banner + Quick Preset */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '12px 14px', borderRadius: 10, background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
        <div style={{ fontSize: 12.5, color: '#14532d' }}>
          <strong>4-Layer Follow-Up Uplift:</strong>{' '}
          {uplift.wavesSent || 0} wave(s) triggered • +{uplift.incrementalRecipients || 0} contacts reached • +{uplift.incrementalOpens || 0} opens • +{uplift.incrementalClicks || 0} clicks • +{uplift.incrementalReplies || 0} replies
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {sequence.length === 0 && (
            <button type="button" className="button button-primary" style={{ fontSize: 12 }} onClick={apply4LayerPreset} disabled={busy}>
              <Sparkles size={13} /> Enable 4-Layer Preset
            </button>
          )}
          <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={() => setShowComposer((v) => !v)}>
            <Plus size={13} /> {showComposer ? 'Hide Wave Builder' : 'New Follow-Up Wave'}
          </button>
          <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={reload} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spinning' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Live Cumulative Cohort Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {COHORT_OPTIONS.map((opt) => {
          const cnt = cohortCounts[opt.id] ?? 0
          return (
            <div key={opt.id} style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0f172a' }}>{opt.label}</span>
                <strong style={{ fontSize: 17, color: cnt > 0 ? '#0f766e' : '#64748b' }}>{cnt}</strong>
              </div>
              <p style={{ margin: 0, fontSize: 11.5, color: '#64748b', lineHeight: 1.4 }}>{opt.desc}</p>
              <button
                type="button"
                className="button button-secondary"
                style={{ fontSize: 11.5, padding: '4px 8px', marginTop: 'auto' }}
                disabled={cnt === 0}
                onClick={() => {
                  setCohort(opt.id)
                  setChannel(opt.channel)
                  setWaveName(`Follow-Up: ${opt.label}`)
                  setShowComposer(true)
                }}
              >
                <Send size={11} /> Target Cohort ({cnt})
              </button>
            </div>
          )
        })}
      </div>

      {/* New / Custom Follow-Up Wave Form */}
      {showComposer && (
        <form onSubmit={handleLaunchOrScheduleWave} style={{ padding: 14, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Wave Name</label>
              <input value={waveName} onChange={(e) => setWaveName(e.target.value)} style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Target Cohort</label>
              <select
                value={cohort}
                onChange={(e) => {
                  const v = e.target.value
                  setCohort(v)
                  if (v === 'BOUNCED_FALLBACK_WA') setChannel('whatsapp')
                }}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
              >
                {COHORT_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label} ({cohortCounts[o.id] ?? 0})</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Channel</label>
              <select value={channel} onChange={(e) => setChannel(e.target.value)} style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Cooldown Gap (Hours)</label>
              <input type="number" min={0} max={720} value={minGapHours} onChange={(e) => setMinGapHours(e.target.value)} style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </div>
          </div>

          {channel === 'email' ? (
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Follow-Up Email Subject</label>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} required style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </div>
          ) : (
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Approved WhatsApp Template Name (Optional; blank = Direct Message)</label>
              <input value={whatsappTemplateName} onChange={(e) => setWhatsappTemplateName(e.target.value)} placeholder="Leave blank for Direct Message" style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </div>
          )}

          <div>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Message Copy ({'{{name}}'}, {'{{company}}'} supported)</label>
            <textarea rows={3} value={htmlMessage} onChange={(e) => setHtmlMessage(e.target.value)} style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', fontSize: 12.5 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={launchNow} onChange={(e) => setLaunchNow(e.target.checked)} />
              <span>Send Immediately</span>
            </label>
            {!launchNow && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span>Wait (Hours):</span>
                <input type="number" min={1} max={720} value={delayHours} onChange={(e) => setDelayHours(e.target.value)} style={{ width: 70, padding: '4px 6px', borderRadius: 5, border: '1px solid #cbd5e1' }} />
              </label>
            )}
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={stopOnReply} onChange={(e) => setStopOnReply(e.target.checked)} />
              <span>Stop on Reply</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={stopOnConversion} onChange={(e) => setStopOnConversion(e.target.checked)} />
              <span>Stop on Form Conversion</span>
            </label>
            <button type="submit" className="button button-primary" style={{ marginLeft: 'auto', fontSize: 12.5 }} disabled={busy}>
              <Play size={13} /> {busy ? 'Processing…' : launchNow ? 'Launch Follow-Up Wave' : 'Schedule Wave'}
            </button>
          </div>
        </form>
      )}

      {/* Multi-Step Sequence Timeline */}
      <div>
        <h4 style={{ margin: '0 0 8px', fontSize: 13.5, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Zap size={14} color="#0f766e" /> Configured Sequence &amp; Triggered Waves ({Math.max(sequence.length, waves.length)})
        </h4>
        {sequence.length === 0 && waves.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>
            No follow-up waves configured yet. Click <strong>Enable 4-Layer Preset</strong> or target any cohort above.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sequence.map((st) => {
              const child = waves.find((w) => String(w._id) === String(st.childCampaignId))
              const sk = st.skippedBreakdown || {}
              return (
                <div key={st.stepIndex} style={{ padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>{st.name}</strong>
                      <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: '#f1f5f9', color: '#334155', fontWeight: 600 }}>
                        {st.conditionCohort}
                      </span>
                      <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: st.channel === 'whatsapp' ? '#dcfce7' : '#dbeafe', color: st.channel === 'whatsapp' ? '#15803d' : '#1d4ed8', fontWeight: 600 }}>
                        {st.channel === 'whatsapp' ? <MessageCircle size={10} style={{ marginRight: 3 }} /> : <Mail size={10} style={{ marginRight: 3 }} />}
                        {st.channel.toUpperCase()}
                      </span>
                      <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: st.status === 'TRIGGERED' ? '#dcfce7' : st.status === 'CANCELLED' ? '#fee2e2' : '#fef3c7', color: st.status === 'TRIGGERED' ? '#15803d' : st.status === 'CANCELLED' ? '#b91c1c' : '#b45309', fontWeight: 700 }}>
                        {st.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>
                      <Clock size={11} style={{ marginRight: 4 }} />
                      Delay: +{st.delayHours}h ({st.delayAnchor === 'PARENT_COMPLETED' ? 'after parent' : 'after previous wave'}) • Cooldown: {st.minGapHoursFromLastTouch}h
                      {st.scheduledTriggerAt && ` • Trigger: ${new Date(st.scheduledTriggerAt).toLocaleString()}`}
                    </div>
                    {child && (
                      <div style={{ fontSize: 12, color: '#0f766e', fontWeight: 600 }}>
                        <CheckCircle2 size={12} style={{ marginRight: 4 }} />
                        Wave Sent: {child.metrics?.successCount || 0} / {child.metrics?.totalRecipients || 0} • Opens: {child.metrics?.openCount || 0} • Clicks: {child.metrics?.clickCount || 0} • Replies: {child.repliesCount || 0}
                      </div>
                    )}
                    {(sk.replied > 0 || sk.converted > 0 || sk.suppressed > 0 || sk.cooldownOrCap > 0) && (
                      <div style={{ fontSize: 11, color: '#475569' }}>
                        Auto-stopped: {sk.replied || 0} replied, {sk.converted || 0} converted, {sk.suppressed || 0} suppressed, {sk.cooldownOrCap || 0} cooldown/capped
                      </div>
                    )}
                  </div>

                  {st.status === 'SCHEDULED' && (
                    <button type="button" className="button button-secondary" style={{ fontSize: 11.5, color: '#dc2626' }} onClick={() => handleCancelWave(st.stepIndex)} disabled={busy}>
                      <Trash2 size={12} /> Cancel Wave
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
