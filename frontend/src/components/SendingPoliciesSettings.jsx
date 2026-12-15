import { useEffect, useState } from 'react'
import { Globe, Lock, RefreshCw, Save, ShieldCheck, Users } from 'lucide-react'
import apiClient from '../api/client'
import LoadingSkeleton from './LoadingSkeleton.jsx'

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Singapore',
  'Australia/Sydney',
  'UTC',
]

export default function SendingPoliciesSettings({ notify }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [canEdit, setCanEdit] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [providerLimits, setProviderLimits] = useState(null)

  const [maxEmailsPerContactPerDay, setMaxEmailsPerContactPerDay] = useState(0)
  const [defaultTimezone, setDefaultTimezone] = useState('Asia/Kolkata')
  const [defaultTimezoneMode, setDefaultTimezoneMode] = useState('CAMPAIGN_TZ')
  const [quietEnabled, setQuietEnabled] = useState(false)
  const [quietStartHour, setQuietStartHour] = useState(21)
  const [quietEndHour, setQuietEndHour] = useState(8)
  const [requireManagerApproval, setRequireManagerApproval] = useState(false)
  const [providerMaxEmailsPerMinute, setProviderMaxEmailsPerMinute] = useState(0)

  const [allowCampaignFrequencyOverride, setAllowCampaignFrequencyOverride] = useState(true)
  const [allowCampaignQuietHoursOverride, setAllowCampaignQuietHoursOverride] = useState(true)
  const [allowCampaignTimezoneOverride, setAllowCampaignTimezoneOverride] = useState(true)
  const [allowCampaignApprovalOverride, setAllowCampaignApprovalOverride] = useState(true)

  const loadPolicies = async (showSpinner = true) => {
    if (showSpinner) setLoading(true)
    setFeedback(null)
    try {
      const res = await apiClient.get('/settings/sending-policies')
      const data = res.data?.data || {}
      const p = data.policy || {}
      setCanEdit(Boolean(data.canEdit))
      setProviderLimits(data.providerLimits || null)
      setMaxEmailsPerContactPerDay(Number(p.maxEmailsPerContactPerDay ?? 0))
      setDefaultTimezone(p.defaultTimezone || 'Asia/Kolkata')
      setDefaultTimezoneMode(p.defaultTimezoneMode || 'CAMPAIGN_TZ')
      setQuietEnabled(Boolean(p.quietHours?.enabled))
      setQuietStartHour(Number(p.quietHours?.startHour ?? 21))
      setQuietEndHour(Number(p.quietHours?.endHour ?? 8))
      setRequireManagerApproval(Boolean(p.requireManagerApproval))
      setProviderMaxEmailsPerMinute(Number(p.providerMaxEmailsPerMinute ?? 0))
      setAllowCampaignFrequencyOverride(p.allowCampaignFrequencyOverride !== false)
      setAllowCampaignQuietHoursOverride(p.allowCampaignQuietHoursOverride !== false)
      setAllowCampaignTimezoneOverride(p.allowCampaignTimezoneOverride !== false)
      setAllowCampaignApprovalOverride(p.allowCampaignApprovalOverride !== false)
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to load sending policies.' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    apiClient.get('/settings/sending-policies')
      .then((res) => {
        if (!active) return
        const data = res.data?.data || {}
        const p = data.policy || {}
        setCanEdit(Boolean(data.canEdit))
        setProviderLimits(data.providerLimits || null)
        setMaxEmailsPerContactPerDay(Number(p.maxEmailsPerContactPerDay ?? 0))
        setDefaultTimezone(p.defaultTimezone || 'Asia/Kolkata')
        setDefaultTimezoneMode(p.defaultTimezoneMode || 'CAMPAIGN_TZ')
        setQuietEnabled(Boolean(p.quietHours?.enabled))
        setQuietStartHour(Number(p.quietHours?.startHour ?? 21))
        setQuietEndHour(Number(p.quietHours?.endHour ?? 8))
        setRequireManagerApproval(Boolean(p.requireManagerApproval))
        setProviderMaxEmailsPerMinute(Number(p.providerMaxEmailsPerMinute ?? 0))
        setAllowCampaignFrequencyOverride(p.allowCampaignFrequencyOverride !== false)
        setAllowCampaignQuietHoursOverride(p.allowCampaignQuietHoursOverride !== false)
        setAllowCampaignTimezoneOverride(p.allowCampaignTimezoneOverride !== false)
        setAllowCampaignApprovalOverride(p.allowCampaignApprovalOverride !== false)
      })
      .catch((err) => {
        if (!active) return
        setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to load sending policies.' })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const handleSave = async (e) => {
    e.preventDefault()
    if (!canEdit) return
    setSaving(true)
    setFeedback(null)
    try {
      const res = await apiClient.put('/settings/sending-policies', {
        maxEmailsPerContactPerDay: Number(maxEmailsPerContactPerDay) || 0,
        defaultTimezone,
        defaultTimezoneMode,
        quietHours: {
          enabled: Boolean(quietEnabled),
          startHour: Number(quietStartHour),
          endHour: Number(quietEndHour),
        },
        requireManagerApproval: Boolean(requireManagerApproval),
        providerMaxEmailsPerMinute: Number(providerMaxEmailsPerMinute) || 0,
        allowCampaignFrequencyOverride,
        allowCampaignQuietHoursOverride,
        allowCampaignTimezoneOverride,
        allowCampaignApprovalOverride,
      })
      const data = res.data?.data || {}
      if (data.providerLimits) setProviderLimits(data.providerLimits)
      setFeedback({ type: 'success', text: 'Workspace sending policies updated. New campaigns and active dispatchers enforce these rules immediately.' })
      notify?.('Workspace sending policies saved.')
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Could not update sending policies.' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingSkeleton count={3} />

  return (
    <section className="panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <span className="eyebrow" style={{ color: '#0f766e', fontWeight: 700, fontSize: 11, letterSpacing: '0.06em' }}>
            WORKSPACE GOVERNANCE
          </span>
          <h2 style={{ margin: '4px 0 4px', fontSize: 20, color: '#0f172a' }}>Global Sending Policies</h2>
          <p style={{ margin: 0, fontSize: 13.5, color: '#475569', maxWidth: 700 }}>
            Set workspace-wide frequency caps, default quiet hours, IANA timezone behavior, manager approvals, and override boundaries. Campaign settings inherit these policies automatically and can never weaken mandatory workspace protections.
          </p>
        </div>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => loadPolicies(true)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {!canEdit && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lock size={15} />
          <span>Read-only view. Only Company Owners and Company Admins can modify workspace sending policies.</span>
        </div>
      )}

      {feedback && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: 13,
            background: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
            color: feedback.type === 'error' ? '#b91c1c' : '#166534',
          }}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* 1. Per-Contact Daily Frequency Cap */}
        <div style={{ padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={16} color="#0f766e" />
              <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>Contact Frequency Cap</h3>
            </div>
            <span style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, background: maxEmailsPerContactPerDay > 0 ? '#dcfce7' : '#e2e8f0', color: maxEmailsPerContactPerDay > 0 ? '#166534' : '#334155', fontWeight: 600 }}>
              {maxEmailsPerContactPerDay > 0 ? `Max ${maxEmailsPerContactPerDay} / contact / day` : 'No daily cap (0 = off)'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <div>
              <label htmlFor="policy-max-per-day" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Maximum Marketing Emails per Contact per Day
              </label>
              <input
                id="policy-max-per-day"
                type="number"
                min={0}
                max={100}
                disabled={!canEdit}
                value={maxEmailsPerContactPerDay}
                onChange={(e) => setMaxEmailsPerContactPerDay(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13.5, background: canEdit ? '#ffffff' : '#f1f5f9' }}
              />
              <small style={{ display: 'block', marginTop: 4, fontSize: 12, color: '#475569' }}>
                Applies individually per recipient email across all campaigns, recurring runs, A/B tests, and automations. Set to 0 to disable. Daily counters reset at midnight in the workspace timezone ({defaultTimezone}).
              </small>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', paddingTop: 22 }}>
              <label htmlFor="policy-allow-freq-override" style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: '#1e293b', cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-allow-freq-override"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allowCampaignFrequencyOverride}
                  onChange={(e) => setAllowCampaignFrequencyOverride(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  Allow campaigns to set a stricter frequency cap
                  <small style={{ display: 'block', color: '#475569', fontSize: 12 }}>
                    Campaign overrides can lower the daily limit or add a cap when workspace cap is 0, but can never exceed this workspace ceiling.
                  </small>
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* 2. Default Timezone & Quiet Hours */}
        <div style={{ padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={16} color="#1d4ed8" />
            <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>Default Timezone & Quiet Hours</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            <div>
              <label htmlFor="policy-default-tz" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Default Campaign Timezone (IANA)
              </label>
              <select
                id="policy-default-tz"
                disabled={!canEdit}
                value={defaultTimezone}
                onChange={(e) => setDefaultTimezone(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13.5, background: canEdit ? '#ffffff' : '#f1f5f9' }}
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
              <small style={{ display: 'block', marginTop: 4, fontSize: 12, color: '#475569' }}>
                Also controls the daily frequency-cap reset boundary at midnight.
              </small>
            </div>

            <div>
              <label htmlFor="policy-tz-mode" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Default Timezone Mode
              </label>
              <select
                id="policy-tz-mode"
                disabled={!canEdit}
                value={defaultTimezoneMode}
                onChange={(e) => setDefaultTimezoneMode(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13.5, background: canEdit ? '#ffffff' : '#f1f5f9' }}
              >
                <option value="CAMPAIGN_TZ">Campaign Timezone (Single Window)</option>
                <option value="RECIPIENT_LOCAL">Recipient Local Timezone (Per-Contact)</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center' }}>
              <label htmlFor="policy-allow-tz-override" style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: '#1e293b', cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-allow-tz-override"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allowCampaignTimezoneOverride}
                  onChange={(e) => setAllowCampaignTimezoneOverride(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>Allow campaign-level timezone overrides</span>
              </label>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, alignItems: 'end' }}>
            <div>
              <label htmlFor="policy-quiet-enabled" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#1e293b', cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-quiet-enabled"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={quietEnabled}
                  onChange={(e) => setQuietEnabled(e.target.checked)}
                />
                <span>Enforce Default Quiet Hours</span>
              </label>
              <small style={{ display: 'block', marginTop: 4, fontSize: 12, color: '#475569' }}>
                When enabled, batch dispatch and automation emails pause automatically during quiet hours.
              </small>
            </div>

            <div>
              <label htmlFor="policy-quiet-start" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Quiet Start Hour (0–23)
              </label>
              <input
                id="policy-quiet-start"
                type="number"
                min={0}
                max={23}
                disabled={!canEdit}
                value={quietStartHour}
                onChange={(e) => setQuietStartHour(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>

            <div>
              <label htmlFor="policy-quiet-end" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Quiet End Hour (0–23)
              </label>
              <input
                id="policy-quiet-end"
                type="number"
                min={0}
                max={23}
                disabled={!canEdit}
                value={quietEndHour}
                onChange={(e) => setQuietEndHour(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>

            <div>
              <label htmlFor="policy-allow-quiet-override" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#1e293b', cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-allow-quiet-override"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allowCampaignQuietHoursOverride}
                  onChange={(e) => setAllowCampaignQuietHoursOverride(e.target.checked)}
                />
                <span>Allow extra campaign quiet hours</span>
              </label>
            </div>
          </div>
        </div>

        {/* 3. Manager Approval & Provider Sending Limits */}
        <div style={{ padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={16} color="#0f766e" />
            <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>Approval Governance & Provider Throughput</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <div>
              <label htmlFor="policy-require-approval" style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8, fontSize: 13, fontWeight: 600, color: '#1e293b', cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-require-approval"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={requireManagerApproval}
                  onChange={(e) => setRequireManagerApproval(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  Require Manager Approval for All Campaigns
                  <small style={{ display: 'block', fontWeight: 400, color: '#475569', fontSize: 12, marginTop: 2 }}>
                    Mandatory approval cannot be disabled by individual campaigns.
                  </small>
                </span>
              </label>

              <label htmlFor="policy-allow-approval-override" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#334155', marginTop: 10, cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                <input
                  id="policy-allow-approval-override"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allowCampaignApprovalOverride}
                  onChange={(e) => setAllowCampaignApprovalOverride(e.target.checked)}
                />
                <span>Allow campaigns to opt-in to approval when policy is optional</span>
              </label>
            </div>

            <div>
              <label htmlFor="policy-provider-rpm" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                Provider Rate Ceiling (Emails / Minute, 0 = runtime default)
              </label>
              <input
                id="policy-provider-rpm"
                type="number"
                min={0}
                max={5000}
                disabled={!canEdit}
                value={providerMaxEmailsPerMinute}
                onChange={(e) => setProviderMaxEmailsPerMinute(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13.5, background: canEdit ? '#ffffff' : '#f1f5f9' }}
              />
              {providerLimits && (
                <small style={{ display: 'block', marginTop: 4, fontSize: 12, color: '#475569' }}>
                  Runtime baseline: {providerLimits.maxConcurrentBatches} concurrent batch(es), {providerLimits.throttleMs}ms min delay • Estimated ceiling: {providerLimits.estimatedMaxPerMinute || 'Unlimited'} emails/min
                  {providerLimits.envMaxPerHour > 0 ? ` • Env SMTP cap: ${providerLimits.envMaxPerHour}/hr` : ''}.
                </small>
              )}
            </div>
          </div>
        </div>

        {canEdit && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="submit"
              className="button button-primary"
              disabled={saving}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Save size={15} />
              {saving ? 'Saving Policies…' : 'Save Global Sending Policies'}
            </button>
          </div>
        )}
      </form>
    </section>
  )
}
