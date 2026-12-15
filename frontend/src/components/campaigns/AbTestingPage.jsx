import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Smartphone,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react'
import apiClient from '../../api/client'
import {
  ConfirmationDialog,
  Drawer,
  EmptyState,
  ErrorState,
  FilterBar,
  FormField,
  HelpTooltip,
  MetricCard,
  PageHeader,
  SearchInput,
  StatusBadge,
  StepWizard,
} from '../ui/EnterpriseUI.jsx'

const TEST_VARIABLES = [
  { value: 'SUBJECT', label: 'Subject Line', desc: 'Tests two subject lines with identical email body and sender.' },
  { value: 'SENDER', label: 'Sender Display Name', desc: 'Tests how From Name impacts trust and response.' },
  { value: 'PREHEADER', label: 'Preheader / Preview Text', desc: 'Tests inbox preview snippet right after the subject.' },
  { value: 'CONTENT', label: 'Email Content / Template', desc: 'Tests two full HTML message variations.' },
]

const WINNER_METRICS = [
  { value: 'UNIQUE_CLICKS', label: 'Qualified Unique Click Rate', hint: 'Recommended. Measures deliberate link engagement.' },
  { value: 'REPLY_RATE', label: 'Human Reply Rate', hint: 'Measures genuine inbound replies to this campaign.' },
  { value: 'CONVERSIONS', label: 'Conversion Rate', hint: 'Tracks verified downstream goal completions.' },
  { value: 'OPEN_RATE', label: 'Observed Open Rate (Caution)', hint: 'Apple Mail Privacy Protection & image blocking can inflate/undercount opens.' },
]

export default function AbTestingPage({ notify }) {
  const [searchParams] = useSearchParams()
  const [tests, setTests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  // Wizard modal state
  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardStep, setWizardStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)

  // Experiment fields
  const [name, setName] = useState('')
  const [objective, setObjective] = useState('Increase click-through engagement')
  const [description, setDescription] = useState('')
  const [sourceCampaignId, setSourceCampaignId] = useState('')
  const [testVariable, setTestVariable] = useState('SUBJECT')

  // Audience state
  const [audienceSource, setAudienceSource] = useState('ALL_CONTACTS')
  const [groups, setGroups] = useState([])
  const [segments, setSegments] = useState([])
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [selectedSegmentId, setSelectedSegmentId] = useState('')
  const [consentRequired, setConsentRequired] = useState(true)
  const [audiencePreview, setAudiencePreview] = useState(null)

  // Split & rules
  const [samplePct, setSamplePct] = useState(20)
  const [variantARatioPct, setVariantARatioPct] = useState(50)
  const [winnerMetric, setWinnerMetric] = useState('UNIQUE_CLICKS')
  const [testDurationHours, setTestDurationHours] = useState(24)
  const [confidenceThresholdPct, setConfidenceThresholdPct] = useState(90)
  const [autoRollout, setAutoRollout] = useState(true)
  const [fallbackPolicy, setFallbackPolicy] = useState('MANUAL_REVIEW')

  // Variants
  const [templates, setTemplates] = useState([])
  const [previewMode, setPreviewMode] = useState('desktop')
  const [variantA, setVariantA] = useState({
    subject: '',
    previewText: '',
    fromName: '',
    htmlMessage: '<p>Hello {{name}},</p><p>Discover how Gitakshmi helps streamline operations.</p>',
    templateId: '',
  })
  const [variantB, setVariantB] = useState({
    subject: '',
    previewText: '',
    fromName: '',
    htmlMessage: '<p>Hello {{name}},</p><p>See our tailored enterprise walkthrough inside.</p>',
    templateId: '',
  })

  // Detail & confirm drawers
  const [selectedDetail, setSelectedDetail] = useState(null)
  const [detailEvaluation, setDetailEvaluation] = useState(null)
  const [busyId, setBusyId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)

  const loadTests = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiClient.get('/ab-tests')
      setTests(res.data?.data?.tests || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load A/B experiments.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadTests()
  }, [loadTests])

  // Load groups, segments, templates when wizard opens (or when fromCampaign param exists)
  useEffect(() => {
    const fromCamp = searchParams.get('fromCampaign')
    if (fromCamp) {
      setSourceCampaignId(fromCamp)
      setWizardOpen(true)
      apiClient
        .get(`/campaigns/${fromCamp}`)
        .then((res) => {
          const c = res.data?.data?.campaign || res.data?.data
          if (c) {
            setName(`${c.campaignName || 'Campaign'} Split Test`.slice(0, 140))
            const subj = c.emailConfig?.subject || c.campaignName || ''
            const html = c.emailConfig?.htmlMessage || '<p>Hello {{name}}</p>'
            const fromN = c.emailConfig?.fromName || ''
            setVariantA((p) => ({ ...p, subject: subj, htmlMessage: html, fromName: fromN }))
            setVariantB((p) => ({ ...p, subject: `${subj} — Quick Update`, htmlMessage: html, fromName: fromN }))
          }
        })
        .catch(() => {})
    }
  }, [searchParams])

  useEffect(() => {
    if (!wizardOpen) return
    Promise.all([
      apiClient.get('/contacts/groups').catch(() => ({ data: { data: { groups: [] } } })),
      apiClient.get('/contacts/segments').catch(() => ({ data: { data: { segments: [] } } })),
      apiClient.get('/email-templates').catch(() => ({ data: { data: { templates: [] } } })),
    ]).then(([gRes, sRes, tRes]) => {
      const g = gRes.data?.data?.groups || []
      const s = sRes.data?.data?.segments || []
      const t = tRes.data?.data?.templates || []
      setGroups(g)
      setSegments(s)
      setTemplates(t)
      if (g.length && !selectedGroupId) setSelectedGroupId(g[0].id || g[0].group_id || g[0].name)
      if (s.length && !selectedSegmentId) setSelectedSegmentId(s[0]._id)
    })
  }, [wizardOpen, selectedGroupId, selectedSegmentId])

  useEffect(() => {
    if (!wizardOpen) return
    const timer = setTimeout(() => {
      apiClient
        .get('/campaigns/audience/count', {
          params: {
            channel: 'email',
            source: audienceSource,
            groupId: audienceSource === 'CONTACT_GROUP' ? selectedGroupId : undefined,
            segmentId: audienceSource === 'DYNAMIC_SEGMENT' ? selectedSegmentId : undefined,
            consentRequired,
          },
        })
        .then((res) => setAudiencePreview(res.data?.data || null))
        .catch(() => setAudiencePreview(null))
    }, 200)
    return () => clearTimeout(timer)
  }, [wizardOpen, audienceSource, selectedGroupId, selectedSegmentId, consentRequired])

  const openDetailDrawer = async (t) => {
    setSelectedDetail(t)
    setDetailEvaluation(null)
    try {
      const res = await apiClient.get(`/ab-tests/${t._id}`)
      if (res.data?.data?.test) setSelectedDetail(res.data.data.test)
      if (res.data?.data?.evaluation) setDetailEvaluation(res.data.data.evaluation)
    } catch {
      // fallback to list row
    }
  }

  const totalEligible = Number(audiencePreview?.eligibleCount ?? audiencePreview?.count ?? 0)
  const testTotalCount = totalEligible >= 2 ? Math.max(2, Math.round((totalEligible * Number(samplePct)) / 100)) : 0
  const varACount = testTotalCount >= 2 ? Math.max(1, Math.min(testTotalCount - 1, Math.round((testTotalCount * Number(variantARatioPct)) / 100))) : 0
  const varBCount = Math.max(0, testTotalCount - varACount)
  const holdoutCount = Math.max(0, totalEligible - testTotalCount)

  const stats = useMemo(() => {
    const running = tests.filter((t) => t.status === 'RUNNING' || t.status === 'EVALUATING').length
    const completed = tests.filter((t) => t.status === 'COMPLETED' || t.status === 'WINNER_SELECTED').length
    const inconclusive = tests.filter((t) => t.status === 'INCONCLUSIVE').length
    const drafts = tests.filter((t) => t.status === 'DRAFT').length
    const confident = tests.filter((t) => (t.statisticalConfidencePct || 0) > 0)
    const avgConf = confident.length
      ? Math.round((confident.reduce((s, t) => s + t.statisticalConfidencePct, 0) / confident.length) * 10) / 10
      : null
    return { total: tests.length, running, completed, inconclusive, drafts, avgConf }
  }, [tests])

  const filteredTests = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tests.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false
      if (!q) return true
      return (
        String(t.name || '').toLowerCase().includes(q) ||
        String(t.variantA?.subject || '').toLowerCase().includes(q) ||
        String(t.variantB?.subject || '').toLowerCase().includes(q)
      )
    })
  }, [tests, search, statusFilter])

  const resetWizard = () => {
    setWizardStep(0)
    setName('')
    setObjective('Increase click-through engagement')
    setDescription('')
    setSourceCampaignId('')
    setTestVariable('SUBJECT')
    setSamplePct(20)
    setVariantARatioPct(50)
    setWinnerMetric('UNIQUE_CLICKS')
    setVariantA({
      subject: '',
      previewText: '',
      fromName: '',
      htmlMessage: '<p>Hello {{name}},</p><p>Discover how Gitakshmi helps streamline operations.</p>',
      templateId: '',
    })
    setVariantB({
      subject: '',
      previewText: '',
      fromName: '',
      htmlMessage: '<p>Hello {{name}},</p><p>See our tailored enterprise walkthrough inside.</p>',
      templateId: '',
    })
  }

  const handleSaveExperiment = async (launchNow) => {
    if (!name.trim()) {
      notify?.('Experiment name is required.', 'error')
      return
    }
    if (!variantA.subject.trim() || !variantB.subject.trim()) {
      notify?.('Both Variant A and Variant B need a subject line.', 'error')
      return
    }
    setSubmitting(true)
    try {
      const resolvedB =
        testVariable === 'CONTENT'
          ? variantB
          : {
              ...variantA,
              subject: testVariable === 'SUBJECT' ? variantB.subject : variantB.subject || variantA.subject,
              previewText: testVariable === 'PREHEADER' ? variantB.previewText : variantA.previewText,
              fromName: testVariable === 'SENDER' ? variantB.fromName : variantA.fromName,
            }
      await apiClient.post('/ab-tests', {
        name: name.trim(),
        objective,
        description,
        sourceCampaignId: sourceCampaignId || null,
        testVariable,
        samplePct: Number(samplePct) || 20,
        variantARatioPct: Number(variantARatioPct) || 50,
        winnerMetric,
        testDurationHours: Number(testDurationHours) || 24,
        confidenceThresholdPct: Number(confidenceThresholdPct) || 90,
        autoRollout,
        fallbackPolicy,
        audienceFilter: {
          source: audienceSource,
          groupId: audienceSource === 'CONTACT_GROUP' ? selectedGroupId : null,
          segmentId: audienceSource === 'DYNAMIC_SEGMENT' ? selectedSegmentId : null,
          consentRequired,
        },
        variantA,
        variantB: resolvedB,
        launchNow,
      })
      notify?.(launchNow ? 'A/B experiment launched!' : 'A/B experiment saved as draft.')
      setWizardOpen(false)
      resetWizard()
      await loadTests()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not save A/B experiment.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleAction = async (id, fn, successMsg) => {
    setBusyId(id)
    try {
      const res = await fn()
      if (successMsg) notify?.(successMsg)
      await loadTests()
      if (selectedDetail?._id === id) {
        if (res?.data?.data?.test) setSelectedDetail(res.data.data.test)
        if (res?.data?.data?.evaluation) setDetailEvaluation(res.data.data.evaluation)
      }
    } catch (err) {
      notify?.(err.response?.data?.message || 'Action failed.', 'error')
    } finally {
      setBusyId('')
    }
  }

  const applyTemplateToVariant = (which, templateId) => {
    const t = templates.find((item) => item._id === templateId)
    if (!t) return
    const patch = {
      templateId: t._id,
      subject: t.subject || t.name || '',
      htmlMessage: t.htmlContent || '<p>Hello {{name}}</p>',
    }
    if (which === 'A') {
      setVariantA((prev) => ({ ...prev, ...patch }))
      if (testVariable !== 'CONTENT') {
        setVariantB((prev) => ({ ...prev, htmlMessage: patch.htmlMessage }))
      }
    } else {
      setVariantB((prev) => ({ ...prev, ...patch }))
    }
  }

  const wizardSteps = [
    '1. Setup',
    '2. Audience',
    '3. Split',
    '4. Variants',
    '5. Rules',
    '6. Review',
  ]

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        eyebrow="CONTROLLED SPLIT EXPERIMENTATION"
        title="A/B Testing Studio"
        subtitle="Isolate one campaign variable, test with mutually exclusive holdouts, and roll out statistically verified winners."
        actions={
          <>
            <button type="button" className="button button-secondary" onClick={loadTests} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                resetWizard()
                setWizardOpen(true)
              }}
            >
              <Plus size={14} /> New Experiment
            </button>
          </>
        }
      />

      {/* KPI Strip */}
      <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <MetricCard label="Total Experiments" value={stats.total} detail={`${stats.drafts} drafts`} icon={FlaskConical} tone="blue" />
        <MetricCard label="Running" value={stats.running} detail="Sampling live traffic" icon={Play} tone="violet" />
        <MetricCard label="Completed / Won" value={stats.completed} detail="Winner identified" icon={Trophy} tone="green" />
        <MetricCard label="Inconclusive" value={stats.inconclusive} detail="Below confidence threshold" icon={AlertCircle} tone="amber" />
        <MetricCard
          label="Avg Confidence"
          value={stats.avgConf != null ? `${stats.avgConf}%` : 'N/A'}
          detail="Evaluated experiments"
          icon={BarChart3}
          tone="slate"
        />
      </div>

      {/* Filters */}
      <FilterBar
        left={
          <>
            <SearchInput value={search} onChange={setSearch} placeholder="Search experiments or subject lines..." />
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {['ALL', 'DRAFT', 'RUNNING', 'WINNER_SELECTED', 'INCONCLUSIVE', 'COMPLETED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={statusFilter === st ? 'button button-primary' : 'button button-secondary'}
                  style={{ fontSize: 11.5, padding: '6px 10px' }}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === 'ALL' ? 'All' : st.replace('_', ' ')}
                </button>
              ))}
            </div>
          </>
        }
      />

      {error && <ErrorState title="Could not load experiments" message={error} onRetry={loadTests} />}

      {/* Experiments List */}
      {!error && filteredTests.length === 0 && !loading ? (
        <EmptyState
          icon={FlaskConical}
          title="No A/B experiments match your filters"
          description="Create a controlled experiment to split-test subject lines, sender names, preheaders, or email content before sending to your full audience."
          action={
            <button type="button" className="button button-primary" onClick={() => setWizardOpen(true)}>
              <Plus size={14} /> Create First Experiment
            </button>
          }
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filteredTests.map((t) => {
            const clickRateA = t.variantA?.sentCount ? ((t.variantA.uniqueClicks || 0) / t.variantA.sentCount * 100).toFixed(1) : '0.0'
            const clickRateB = t.variantB?.sentCount ? ((t.variantB.uniqueClicks || 0) / t.variantB.sentCount * 100).toFixed(1) : '0.0'
            return (
              <div
                key={t._id}
                className="panel"
                style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15, color: '#0f172a' }}>{t.name}</strong>
                      <StatusBadge status={t.status} />
                      <span className="channel-pill email">{t.testVariable || 'SUBJECT'}</span>
                      {t.statisticalConfidencePct > 0 && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#2563eb' }}>
                          {t.statisticalConfidencePct}% confidence
                        </span>
                      )}
                    </div>
                    {t.objective && <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>{t.objective}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {t.status === 'DRAFT' && (
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ fontSize: 12, padding: '6px 10px' }}
                        disabled={busyId === t._id}
                        onClick={() =>
                          handleAction(t._id, () => apiClient.post(`/ab-tests/${t._id}/launch`), 'Experiment launched.')
                        }
                      >
                        <Rocket size={13} /> Launch Now
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12, padding: '6px 10px' }}
                      disabled={busyId === t._id}
                      onClick={() =>
                        handleAction(t._id, () => apiClient.post(`/ab-tests/${t._id}/evaluate`), 'Statistical evaluation updated.')
                      }
                    >
                      <BarChart3 size={13} /> Evaluate
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12, padding: '6px 10px' }}
                      onClick={() => openDetailDrawer(t)}
                    >
                      Inspect Results
                    </button>
                    {(t.winner === 'A' || t.winner === 'B') && !t.winnerCampaignId && (
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ fontSize: 12, padding: '6px 10px' }}
                        disabled={busyId === t._id}
                        onClick={() =>
                          handleAction(
                            t._id,
                            () => apiClient.post(`/ab-tests/${t._id}/rollout`),
                            `Variant ${t.winner} rollout queued for holdout audience.`
                          )
                        }
                      >
                        <Trophy size={13} /> Rollout Winner {t.winner}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Delete ${t.name}`}
                      style={{ color: '#dc2626' }}
                      onClick={() => setConfirmDelete(t)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, fontSize: 12.5 }}>
                  {[
                    { key: 'A', v: t.variantA, rate: clickRateA },
                    { key: 'B', v: t.variantB, rate: clickRateB },
                  ].map(({ key, v, rate }) => (
                    <div
                      key={key}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: t.winner === key ? '#f0fdf4' : '#f8fafc',
                        border: `1px solid ${t.winner === key ? '#86efac' : '#e2e8f0'}`,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          Variant {key} {t.winner === key && <CheckCircle2 size={14} color="#16a34a" />}
                        </strong>
                        <span style={{ fontWeight: 700, color: '#0f172a' }}>{rate}% CTR</span>
                      </div>
                      <div style={{ color: '#334155', marginBottom: 4 }}>Subject: {v?.subject || '—'}</div>
                      <div style={{ color: '#64748b', fontSize: 11.5 }}>
                        Sent: {v?.sentCount || 0} · Opens: {v?.uniqueOpens || 0} · Clicks: {v?.uniqueClicks || 0} · Replies: {v?.replies || 0}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 6-Step Experiment Creation Wizard Drawer */}
      <Drawer
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title="Create A/B Experiment"
        subtitle="Six-step controlled test setup"
        width={780}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <StepWizard steps={wizardSteps} currentStep={wizardStep} onStepClick={setWizardStep} />

          {wizardStep === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <FormField label="Experiment Name" required htmlFor="ab-name">
                <input id="ab-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Q4 Renewal Subject Line Test" />
              </FormField>
              <FormField label="Primary Objective" htmlFor="ab-obj">
                <input id="ab-obj" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="What outcome are you trying to improve?" />
              </FormField>
              <FormField label="Variable to Test" hint="Isolate one variable for clean statistical attribution.">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                  {TEST_VARIABLES.map((tv) => (
                    <button
                      key={tv.value}
                      type="button"
                      onClick={() => setTestVariable(tv.value)}
                      style={{
                        textAlign: 'left',
                        padding: 10,
                        borderRadius: 8,
                        border: `1.5px solid ${testVariable === tv.value ? '#16a34a' : '#e2e8f0'}`,
                        background: testVariable === tv.value ? '#f0fdf4' : '#ffffff',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12.5, color: '#0f172a' }}>{tv.label}</div>
                      <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{tv.desc}</div>
                    </button>
                  ))}
                </div>
              </FormField>
              <FormField label="Hypothesis / Notes" htmlFor="ab-desc">
                <textarea id="ab-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional experiment hypothesis..." />
              </FormField>
            </div>
          )}

          {wizardStep === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <FormField label="Audience Source" htmlFor="ab-aud-source">
                <select id="ab-aud-source" value={audienceSource} onChange={(e) => setAudienceSource(e.target.value)}>
                  <option value="ALL_CONTACTS">All Eligible Email Contacts</option>
                  <option value="CONTACT_GROUP">Specific Contact Group</option>
                  <option value="DYNAMIC_SEGMENT">Dynamic Segment</option>
                </select>
              </FormField>
              {audienceSource === 'CONTACT_GROUP' && (
                <FormField label="Select Group" htmlFor="ab-group">
                  <select id="ab-group" value={selectedGroupId} onChange={(e) => setSelectedGroupId(e.target.value)}>
                    {groups.map((g) => {
                      const val = g.id || g.group_id || g.name
                      return (
                        <option key={val} value={val}>
                          {g.name} ({g.contactCount ?? g.count ?? 0})
                        </option>
                      )
                    })}
                  </select>
                </FormField>
              )}
              {audienceSource === 'DYNAMIC_SEGMENT' && (
                <FormField label="Select Dynamic Segment" htmlFor="ab-segment">
                  <select id="ab-segment" value={selectedSegmentId} onChange={(e) => setSelectedSegmentId(e.target.value)}>
                    {segments.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={consentRequired} onChange={(e) => setConsentRequired(e.target.checked)} />
                Enforce marketing consent &amp; suppression checks (recommended)
              </label>
              <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Users size={16} color="#16a34a" />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Eligible Recipients</span>
                </div>
                <strong style={{ fontSize: 18, color: '#0f172a' }}>{totalEligible.toLocaleString()}</strong>
              </div>
              {totalEligible < 40 && (
                <div style={{ padding: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12, color: '#92400e' }}>
                  Note: Statistical significance requires at least 20 recipients per variant (40+ in test sample). Small audiences can still run manually.
                </div>
              )}
            </div>
          )}

          {wizardStep === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <FormField
                label={`Test Audience Size: ${samplePct}% of eligible contacts`}
                hint="Remaining contacts stay in the holdout pool until a winner is selected."
              >
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={samplePct}
                  onChange={(e) => setSamplePct(Number(e.target.value))}
                />
              </FormField>
              <FormField label={`Variant Split: A (${variantARatioPct}%) vs B (${100 - variantARatioPct}%)`}>
                <input
                  type="range"
                  min={20}
                  max={80}
                  step={5}
                  value={variantARatioPct}
                  onChange={(e) => setVariantARatioPct(Number(e.target.value))}
                />
              </FormField>
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, background: '#f8fafc' }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Interactive Audience Split Preview ({totalEligible} eligible)</div>
                <div style={{ display: 'flex', height: 22, borderRadius: 999, overflow: 'hidden', background: '#e2e8f0', marginBottom: 10 }}>
                  <div style={{ width: `${(samplePct * variantARatioPct) / 100}%`, background: '#2563eb' }} title="Variant A" />
                  <div style={{ width: `${(samplePct * (100 - variantARatioPct)) / 100}%`, background: '#7c3aed' }} title="Variant B" />
                  <div style={{ width: `${100 - samplePct}%`, background: '#16a34a' }} title="Winner Holdout" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, fontSize: 12 }}>
                  <div><span style={{ color: '#2563eb', fontWeight: 700 }}>Variant A:</span> {varACount} contacts</div>
                  <div><span style={{ color: '#7c3aed', fontWeight: 700 }}>Variant B:</span> {varBCount} contacts</div>
                  <div><span style={{ color: '#16a34a', fontWeight: 700 }}>Holdout Pool:</span> {holdoutCount} contacts</div>
                </div>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Side-by-Side Variant Configuration ({testVariable})</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className={previewMode === 'desktop' ? 'button button-primary' : 'button button-secondary'} style={{ fontSize: 11.5, padding: '4px 9px' }} onClick={() => setPreviewMode('desktop')}>
                    <Monitor size={12} /> Desktop
                  </button>
                  <button type="button" className={previewMode === 'mobile' ? 'button button-primary' : 'button button-secondary'} style={{ fontSize: 11.5, padding: '4px 9px' }} onClick={() => setPreviewMode('mobile')}>
                    <Smartphone size={12} /> Mobile
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[
                  { key: 'A', state: variantA, setState: setVariantA, color: '#2563eb' },
                  { key: 'B', state: variantB, setState: setVariantB, color: '#7c3aed' },
                ].map(({ key, state, setState, color }) => {
                  const isControl = key === 'A'
                  const lockShared = !isControl && testVariable !== 'CONTENT'
                  return (
                    <div key={key} style={{ border: `1px solid ${color}40`, borderRadius: 10, padding: 12, background: '#fff', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <strong style={{ fontSize: 13, color }}>Variant {key} {isControl ? '(Control)' : '(Challenger)'}</strong>
                      {(isControl || testVariable === 'CONTENT') && templates.length > 0 && (
                        <FormField label="Load Saved Template">
                          <select value={state.templateId} onChange={(e) => applyTemplateToVariant(key, e.target.value)}>
                            <option value="">— Custom HTML —</option>
                            {templates.map((t) => (
                              <option key={t._id} value={t._id}>{t.name}</option>
                            ))}
                          </select>
                        </FormField>
                      )}
                      <FormField label="Subject Line" required>
                        <input
                          value={state.subject}
                          onChange={(e) => {
                            const val = e.target.value
                            setState((p) => ({ ...p, subject: val }))
                            if (isControl && testVariable !== 'SUBJECT' && !variantB.subject) {
                              setVariantB((p) => ({ ...p, subject: val }))
                            }
                          }}
                          disabled={!isControl && testVariable !== 'SUBJECT' && testVariable !== 'CONTENT'}
                          placeholder={`Variant ${key} subject line`}
                        />
                      </FormField>
                      {testVariable === 'SENDER' && (
                        <FormField label="Sender Name">
                          <input value={state.fromName} onChange={(e) => setState((p) => ({ ...p, fromName: e.target.value }))} placeholder="e.g., Gitakshmi Advisory" />
                        </FormField>
                      )}
                      {testVariable === 'PREHEADER' && (
                        <FormField label="Preheader Text">
                          <input value={state.previewText} onChange={(e) => setState((p) => ({ ...p, previewText: e.target.value }))} placeholder="Inbox preview snippet" />
                        </FormField>
                      )}
                      <FormField label={lockShared ? 'Shared HTML Body (controlled by Variant A)' : 'Email HTML Body'}>
                        <textarea
                          rows={4}
                          value={lockShared ? variantA.htmlMessage : state.htmlMessage}
                          disabled={lockShared}
                          onChange={(e) => setState((p) => ({ ...p, htmlMessage: e.target.value }))}
                        />
                      </FormField>
                      <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, background: '#f8fafc', maxWidth: previewMode === 'mobile' ? 280 : '100%', margin: previewMode === 'mobile' ? '0 auto' : 0 }}>
                        <div style={{ fontSize: 10.5, color: '#64748b', marginBottom: 4 }}>
                          {state.fromName || 'Default Sender'} · <b>{state.subject || 'Subject'}</b>
                        </div>
                        <iframe
                          title={`Variant ${key} Preview`}
                          sandbox=""
                          srcDoc={lockShared ? variantA.htmlMessage : state.htmlMessage}
                          style={{ width: '100%', height: 120, border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff' }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <FormField label="Primary Success Metric" htmlFor="ab-metric">
                <select id="ab-metric" value={winnerMetric} onChange={(e) => setWinnerMetric(e.target.value)}>
                  {WINNER_METRICS.map((wm) => (
                    <option key={wm.value} value={wm.value}>{wm.label}</option>
                  ))}
                </select>
              </FormField>
              {winnerMetric === 'OPEN_RATE' && (
                <div style={{ padding: 10, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12, color: '#92400e' }}>
                  Privacy Warning: Email opens can be distorted by Apple Mail Privacy Protection or image blockers. Qualified Unique Click Rate is safer for automated winner rollouts.
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label="Statistical Confidence Threshold (%)" htmlFor="ab-conf">
                  <input id="ab-conf" type="number" min={80} max={99} value={confidenceThresholdPct} onChange={(e) => setConfidenceThresholdPct(Number(e.target.value))} />
                </FormField>
                <FormField label="Test Observation Window (Hours)" htmlFor="ab-dur">
                  <input id="ab-dur" type="number" min={1} max={336} value={testDurationHours} onChange={(e) => setTestDurationHours(Number(e.target.value))} />
                </FormField>
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={autoRollout} onChange={(e) => setAutoRollout(e.target.checked)} />
                Automatically roll out winning variant to remaining {holdoutCount} holdout recipients once confidence threshold is met
              </label>
              <FormField label="If Experiment Is Inconclusive" htmlFor="ab-fallback">
                <select id="ab-fallback" value={fallbackPolicy} onChange={(e) => setFallbackPolicy(e.target.value)}>
                  <option value="MANUAL_REVIEW">Require manual review before rolling out holdout (Recommended)</option>
                  <option value="KEEP_PAUSED">Keep remaining holdout paused indefinitely</option>
                </select>
              </FormField>
            </div>
          )}

          {wizardStep === 5 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
              <div style={{ padding: 14, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>{name || 'Untitled Experiment'}</div>
                <div><b>Tested Variable:</b> {testVariable} · <b>Metric:</b> {winnerMetric} ({confidenceThresholdPct}% confidence)</div>
                <div><b>Audience:</b> {totalEligible} eligible ({varACount} Variant A, {varBCount} Variant B, {holdoutCount} Holdout)</div>
                <div><b>Variant A:</b> {variantA.subject || '—'}</div>
                <div><b>Variant B:</b> {variantB.subject || '—'}</div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="button button-secondary" disabled={submitting} onClick={() => handleSaveExperiment(false)}>
                  Save as Draft
                </button>
                <button type="button" className="button button-primary" disabled={submitting} onClick={() => handleSaveExperiment(true)}>
                  <Rocket size={14} /> {submitting ? 'Launching...' : 'Authorize & Launch Test'}
                </button>
              </div>
            </div>
          )}

          {/* Stepper footer navigation */}
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid #e2e8f0' }}>
            <button
              type="button"
              className="button button-secondary"
              disabled={wizardStep === 0}
              onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
            >
              Previous
            </button>
            {wizardStep < wizardSteps.length - 1 && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => setWizardStep((s) => Math.min(wizardSteps.length - 1, s + 1))}
              >
                Next Step
              </button>
            )}
          </div>
        </div>
      </Drawer>

      {/* Experiment Inspection Drawer */}
      <Drawer
        open={Boolean(selectedDetail)}
        onClose={() => setSelectedDetail(null)}
        title={selectedDetail?.name || 'Experiment Detail'}
        subtitle={`${selectedDetail?.testVariable || 'SUBJECT'} • ${selectedDetail?.winnerMetric || 'UNIQUE_CLICKS'}`}
        width={640}
      >
        {selectedDetail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <StatusBadge status={selectedDetail.status} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {selectedDetail.status === 'DRAFT' && (
                  <button
                    type="button"
                    className="button button-primary"
                    style={{ fontSize: 12 }}
                    onClick={() => handleAction(selectedDetail._id, () => apiClient.post(`/ab-tests/${selectedDetail._id}/launch`), 'Launched!')}
                  >
                    <Rocket size={13} /> Launch
                  </button>
                )}
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ fontSize: 12 }}
                  onClick={() => handleAction(selectedDetail._id, () => apiClient.post(`/ab-tests/${selectedDetail._id}/evaluate`), 'Confidence recalculated.')}
                >
                  <BarChart3 size={13} /> Recalculate Confidence
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ fontSize: 12 }}
                  onClick={() => handleAction(selectedDetail._id, () => apiClient.post(`/ab-tests/${selectedDetail._id}/select-winner`, { winner: 'A' }), 'Variant A selected.')}
                >
                  Select A
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ fontSize: 12 }}
                  onClick={() => handleAction(selectedDetail._id, () => apiClient.post(`/ab-tests/${selectedDetail._id}/select-winner`, { winner: 'B' }), 'Variant B selected.')}
                >
                  Select B
                </button>
              </div>
            </div>

            {detailEvaluation && (
              <div style={{ padding: 12, borderRadius: 8, background: detailEvaluation.insufficientData ? '#fffbeb' : '#eff6ff', border: '1px solid #bfdbfe', fontSize: 12.5 }}>
                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={14} color="#2563eb" />
                  Statistical Analysis ({selectedDetail.statisticalConfidencePct || 0}% Confidence)
                  <HelpTooltip text="Two-proportion z-test requiring at least 20 sends per variant and threshold confidence." />
                </div>
                <div style={{ marginTop: 4 }}>{detailEvaluation.reason}</div>
                <div style={{ marginTop: 4, fontSize: 12, color: '#475569' }}>
                  Rate A: {detailEvaluation.rateA}% · Rate B: {detailEvaluation.rateB}% · Abs Uplift: {detailEvaluation.absoluteUpliftPct}%
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {['A', 'B'].map((k) => {
                const v = k === 'A' ? selectedDetail.variantA : selectedDetail.variantB
                return (
                  <div key={k} style={{ padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', background: selectedDetail.winner === k ? '#f0fdf4' : '#f8fafc' }}>
                    <strong>Variant {k} {selectedDetail.winner === k ? '🏆' : ''}</strong>
                    <div style={{ fontSize: 12, marginTop: 4 }}><b>Subject:</b> {v?.subject || '—'}</div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>Sent: <b>{v?.sentCount || 0}</b></div>
                    <div style={{ fontSize: 12 }}>Opens: <b>{v?.uniqueOpens || 0}</b> · Clicks: <b>{v?.uniqueClicks || 0}</b></div>
                    <div style={{ fontSize: 12 }}>Replies: <b>{v?.replies || 0}</b> · Conversions: <b>{v?.conversions || 0}</b></div>
                  </div>
                )
              })}
            </div>

            <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12.5 }}>
              <b>Holdout Remaining Audience:</b> {selectedDetail.holdoutCount || 0} contacts ·{' '}
              <b>Winner Rollout:</b> {selectedDetail.winnerCampaignId ? 'Dispatched' : 'Pending winner selection'}
            </div>

            {(selectedDetail.winner === 'A' || selectedDetail.winner === 'B') && !selectedDetail.winnerCampaignId && (
              <button
                type="button"
                className="button button-primary"
                onClick={() =>
                  handleAction(selectedDetail._id, () => apiClient.post(`/ab-tests/${selectedDetail._id}/rollout`), 'Winner rollout launched for holdout audience!')
                }
              >
                <Trophy size={14} /> Rollout Winner {selectedDetail.winner} to Remaining {selectedDetail.holdoutCount || 0} Contacts
              </button>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmationDialog
        open={Boolean(confirmDelete)}
        title="Delete A/B Experiment"
        message={`Delete "${confirmDelete?.name}"? Associated campaign dispatch history remains preserved.`}
        confirmLabel="Delete Experiment"
        danger
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const id = confirmDelete._id
          setConfirmDelete(null)
          handleAction(id, () => apiClient.delete(`/ab-tests/${id}`), 'Experiment deleted.')
        }}
      />
    </section>
  )
}
