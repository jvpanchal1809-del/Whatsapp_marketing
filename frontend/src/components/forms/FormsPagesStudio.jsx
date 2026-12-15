import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Check,
  Code2,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Layers,
  MousePointerClick,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react'
import apiClient from '../../api/client'
import {
  ConfirmationDialog,
  EmptyState,
  FormField,
  MetricCard,
  PageHeader,
  StatusBadge,
} from '../ui/EnterpriseUI.jsx'
import FormBuilderModal from './FormBuilderModal.jsx'
import LandingPageBuilderModal from './LandingPageBuilderModal.jsx'
import './formsStudio.css'

function buildDynamicHtmlSnippet(form, baseOrigin) {
  const submitUrl = `${baseOrigin}/api/public/forms/${form.slug}/submit`
  const fieldsHtml = (form.fields || [])
    .map((f) => {
      if (f.type === 'hidden') return `  <input type="hidden" name="${f.key}" value="${f.defaultValue || ''}" />`
      if (f.type === 'textarea') return `  <textarea name="${f.key}" placeholder="${f.placeholder || f.label}"${f.required ? ' required' : ''}></textarea>`
      if (f.type === 'select') {
        const opts = (f.options || []).map((o) => `<option value="${o}">${o}</option>`).join('')
        return `  <select name="${f.key}"${f.required ? ' required' : ''}><option value="">${f.label}</option>${opts}</select>`
      }
      if (f.type === 'checkbox') {
        return `  <label><input type="checkbox" name="${f.key}" value="Yes"${f.required ? ' required' : ''} /> ${f.label}</label>`
      }
      return `  <input type="${f.type || 'text'}" name="${f.key}" placeholder="${f.placeholder || f.label}"${f.required ? ' required' : ''} />`
    })
    .join('\n')

  return `<form action="${submitUrl}" method="POST">
  <input type="text" name="_hp_trap" style="display:none" tabindex="-1" autocomplete="off" />
${fieldsHtml}
  <label><input type="checkbox" name="consentGiven" value="true" required /> ${form.consentText || 'I agree to receive updates'}</label>
  <button type="submit">${form.theme?.submitButtonText || 'Submit'}</button>
</form>`
}

export default function FormsPagesStudio({ notify }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState('forms')
  const [forms, setForms] = useState([])
  const [pages, setPages] = useState([])
  const [analytics, setAnalytics] = useState(null)
  const [formName, setFormName] = useState('')
  const [formTitle, setFormTitle] = useState('')
  const [formGroup, setFormGroup] = useState('Form Leads')
  const [pageName, setPageName] = useState('')
  const [headline, setHeadline] = useState('')
  const [selectedFormId, setSelectedFormId] = useState('')
  const [inspectFormId, setInspectFormId] = useState('')
  const [submissions, setSubmissions] = useState([])
  const [loadingSubs, setLoadingSubs] = useState(false)
  const [copiedKey, setCopiedKey] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [loading, setLoading] = useState(true)

  const [editingForm, setEditingForm] = useState(null) // null | { ... } (empty obj for new)
  const [editingPage, setEditingPage] = useState(null) // null | { ... } (empty obj for new)

  const [utmSource, setUtmSource] = useState('email')
  const [utmMedium, setUtmMedium] = useState('campaign')
  const [utmCampaign, setUtmCampaign] = useState('q4_promo')

  const refreshData = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true)
    try {
      const [fRes, pRes, aRes] = await Promise.all([
        apiClient.get('/lead-forms/forms').catch(() => ({ data: { data: { forms: [] } } })),
        apiClient.get('/lead-forms/landing-pages').catch(() => ({ data: { data: { pages: [] } } })),
        apiClient.get('/lead-forms/analytics').catch(() => ({ data: { data: null } })),
      ])
      const fl = fRes.data?.data?.forms || []
      setForms(fl)
      setSelectedFormId((prev) => prev || (fl[0]?._id || ''))
      setInspectFormId((prev) => prev || (fl[0]?._id || ''))
      setPages(pRes.data?.data?.pages || [])
      setAnalytics(aRes.data?.data || null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      apiClient.get('/lead-forms/forms').catch(() => ({ data: { data: { forms: [] } } })),
      apiClient.get('/lead-forms/landing-pages').catch(() => ({ data: { data: { pages: [] } } })),
      apiClient.get('/lead-forms/analytics').catch(() => ({ data: { data: null } })),
    ])
      .then(([fRes, pRes, aRes]) => {
        if (!active) return
        const fl = fRes.data?.data?.forms || []
        setForms(fl)
        if (fl.length) {
          setSelectedFormId((prev) => prev || fl[0]._id)
          setInspectFormId((prev) => prev || fl[0]._id)
        }
        setPages(pRes.data?.data?.pages || [])
        setAnalytics(aRes.data?.data || null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (tab !== 'submissions' || !inspectFormId) return undefined
    let active = true
    apiClient
      .get(`/lead-forms/forms/${inspectFormId}/submissions`)
      .then((res) => {
        if (active) setSubmissions(res.data?.data?.submissions || [])
      })
      .catch(() => {
        if (active) setSubmissions([])
      })
      .finally(() => {
        if (active) setLoadingSubs(false)
      })
    return () => {
      active = false
    }
  }, [tab, inspectFormId])

  const reloadSubmissions = async (fId) => {
    if (!fId) {
      setSubmissions([])
      return
    }
    setLoadingSubs(true)
    try {
      const res = await apiClient.get(`/lead-forms/forms/${fId}/submissions`)
      setSubmissions(res.data?.data?.submissions || [])
    } catch {
      setSubmissions([])
    } finally {
      setLoadingSubs(false)
    }
  }

  const copyText = (key, text) => {
    navigator.clipboard?.writeText(text)
    setCopiedKey(key)
    notify?.('Copied to clipboard.')
    setTimeout(() => setCopiedKey(''), 1800)
  }

  const handleCreateForm = async (e) => {
    e.preventDefault()
    try {
      await apiClient.post('/lead-forms/forms', {
        name: formName.trim(),
        title: formTitle.trim() || formName.trim(),
        groupName: formGroup.trim() || 'Form Leads',
      })
      setFormName('')
      setFormTitle('')
      notify?.('Lead capture form created & published.')
      await refreshData()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to create form.', 'error')
    }
  }

  const handleCreatePage = async (e) => {
    e.preventDefault()
    try {
      await apiClient.post('/lead-forms/landing-pages', {
        name: pageName.trim(),
        heroHeadline: headline.trim() || pageName.trim(),
        formId: selectedFormId || null,
      })
      setPageName('')
      setHeadline('')
      notify?.('Landing page created & published.')
      await refreshData()
    } catch (err) {
      notify?.(err.response?.data?.message || 'Failed to create landing page.', 'error')
    }
  }

  const handleDuplicate = async (kind, item) => {
    const endpoint =
      kind === 'form'
        ? `/lead-forms/forms/${item._id}/duplicate`
        : `/lead-forms/landing-pages/${item._id}/duplicate`
    try {
      await apiClient.post(endpoint)
      notify?.(`${kind === 'form' ? 'Form' : 'Landing page'} duplicated as draft.`)
      await refreshData(false)
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not duplicate item.', 'error')
    }
  }

  const handleToggleStatus = async (kind, item) => {
    const next = item.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
    const endpoint = kind === 'form' ? `/lead-forms/forms/${item._id}` : `/lead-forms/landing-pages/${item._id}`
    try {
      await apiClient.patch(endpoint, { status: next })
      notify?.(`${kind === 'form' ? 'Form' : 'Landing page'} updated to ${next}.`)
      await refreshData(false)
    } catch (err) {
      notify?.(err.response?.data?.message || 'Could not update status.', 'error')
    }
  }

  const handleExportSubmissions = async () => {
    if (!inspectFormId) return
    try {
      const res = await apiClient.get(`/lead-forms/forms/${inspectFormId}/submissions/export`, {
        responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const a = document.createElement('a')
      a.href = url
      a.download = `form-submissions-${inspectFormId}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    } catch {
      notify?.('Could not export submissions CSV.', 'error')
    }
  }

  const totalSubmissions = forms.reduce((acc, f) => acc + (f.submissionsCount || 0), 0)
  const totalVisits = pages.reduce((acc, p) => acc + (p.visitsCount || 0), 0)
  const totalUniqueVisitors = pages.reduce((acc, p) => acc + (p.uniqueVisitorsCount || 0), 0)
  const totalConversions = pages.reduce((acc, p) => acc + (p.conversionsCount || 0), 0)
  const convRatePct = totalVisits > 0 ? Math.round((totalConversions / totalVisits) * 1000) / 10 : 0
  const origin = window.location.origin

  return (
    <section className="gaxis-forms-shell">
      <PageHeader
        eyebrow="INBOUND LEAD CAPTURE & MICRO-PAGES"
        title="Forms &amp; Landing Pages Studio"
        subtitle="Build custom dynamic lead forms, design Visual or Custom HTML landing pages, and track every visitor, CTA click, UTM source, and conversion."
        actions={
          <>
            <button type="button" className="button button-primary" onClick={() => setEditingForm({})}>
              <Plus size={14} /> Custom Form
            </button>
            <button type="button" className="button button-primary" onClick={() => setEditingPage({})}>
              <Layers size={14} /> Custom Page
            </button>
            <button type="button" className="button button-secondary" onClick={() => navigate('/automation')}>
              <Zap size={14} /> Workflows
            </button>
            <button type="button" className="button button-secondary" onClick={() => refreshData(true)} disabled={loading} aria-label="Refresh">
              <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
            </button>
          </>
        }
      />

      <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))' }}>
        <MetricCard label="Hosted Forms" value={forms.length} detail={`${forms.filter((f) => f.status === 'PUBLISHED').length} published`} icon={FileText} tone="blue" />
        <MetricCard label="Landing Pages" value={pages.length} detail={`${totalVisits} visits (${totalUniqueVisitors} unique)`} icon={Globe} tone="green" />
        <MetricCard label="Form Submissions" value={totalSubmissions} detail={`${analytics?.campaignAttributedCount || 0} campaign-linked`} icon={Plus} tone="violet" />
        <MetricCard label="Page Conversion Rate" value={totalVisits > 0 ? `${convRatePct}%` : '0%'} detail={`${totalConversions} / ${totalVisits} visits`} icon={BarChart3} tone="amber" />
      </div>

      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
          {[
            { id: 'forms', label: `Lead Forms (${forms.length})`, icon: FileText },
            { id: 'pages', label: `Landing Pages (${pages.length})`, icon: Globe },
            { id: 'submissions', label: 'Submissions Log', icon: Eye },
            { id: 'embed', label: 'Publish & Embed Code', icon: Code2 },
            { id: 'analytics', label: 'Performance & Funnel', icon: BarChart3 },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'button button-primary' : 'button button-secondary'}
              style={{ fontSize: 12.5 }}
              onClick={() => setTab(id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {tab === 'forms' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form onSubmit={handleCreateForm} className="gaxis-quick-create-bar">
              <FormField label="Quick Create Form Name" required htmlFor="form-name">
                <input id="form-name" placeholder="e.g., SAP Demo Request" value={formName} onChange={(e) => setFormName(e.target.value)} required />
              </FormField>
              <FormField label="Public Heading" htmlFor="form-title">
                <input id="form-title" placeholder="Request a Personalized Demo" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} />
              </FormField>
              <FormField label="Target Contact Group" htmlFor="form-group">
                <input id="form-group" placeholder="Form Leads" value={formGroup} onChange={(e) => setFormGroup(e.target.value)} />
              </FormField>
              <div className="gaxis-quick-create-actions">
                <button type="submit" className="button button-primary" style={{ whiteSpace: 'nowrap' }}><Plus size={14} /> Quick Create</button>
              </div>
            </form>

            {forms.length === 0 ? (
              <EmptyState icon={FileText} title="No lead capture forms yet" description="Create a custom form above to start collecting opt-in contacts directly into your groups." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Name &amp; Fields</th><th>Status</th><th>Group</th><th>Funnel (Views → Starts → Subs)</th><th>Live Form</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {forms.map((f) => {
                      const views = Number(f.viewsCount || 0)
                      const starts = Number(f.startsCount || 0)
                      const subs = Number(f.submissionsCount || 0)
                      return (
                        <tr key={f._id}>
                          <td>
                            <strong>{f.name}</strong>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>
                              {f.title} • {f.fields?.length || 4} fields {f.syncToCrm ? '• CRM Sync' : ''}
                            </div>
                          </td>
                          <td><StatusBadge status={f.status || 'PUBLISHED'} /></td>
                          <td>{f.groupName || 'Form Leads'}</td>
                          <td>
                            <button
                              type="button"
                              className="text-link"
                              style={{ background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}
                              onClick={() => { setInspectFormId(f._id); setTab('submissions') }}
                            >
                              {views} views → {starts} starts → <strong>{subs} subs</strong>
                            </button>
                          </td>
                          <td>
                            <a href={`/api/public/forms/${f.slug}/view`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <ExternalLink size={13} /> Open Live Form
                            </a>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" className="button button-primary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => setEditingForm(f)}>
                                <Edit2 size={12} /> Design
                              </button>
                              <button type="button" className="button button-secondary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => handleDuplicate('form', f)}>
                                <Copy size={12} />
                              </button>
                              <button type="button" className="button button-secondary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => handleToggleStatus('form', f)}>
                                {f.status === 'PUBLISHED' ? 'Set Draft' : 'Publish'}
                              </button>
                              <button type="button" className="icon-button" aria-label={`Delete ${f.name}`} style={{ color: '#dc2626' }} onClick={() => setConfirmDelete({ kind: 'form', item: f })}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'pages' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <form onSubmit={handleCreatePage} className="gaxis-quick-create-bar">
              <FormField label="Quick Landing Page Name" required htmlFor="page-name">
                <input id="page-name" placeholder="e.g., Enterprise Migration Offer" value={pageName} onChange={(e) => setPageName(e.target.value)} required />
              </FormField>
              <FormField label="Hero Headline" htmlFor="page-headline">
                <input id="page-headline" placeholder="Modernize Your Cloud ERP" value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </FormField>
              <FormField label="Embedded Lead Form" htmlFor="page-form">
                <select id="page-form" value={selectedFormId} onChange={(e) => setSelectedFormId(e.target.value)}>
                  <option value="">No Embedded Form</option>
                  {forms.map((f) => <option key={f._id} value={f._id}>Embed: {f.name}</option>)}
                </select>
              </FormField>
              <div className="gaxis-quick-create-actions">
                <button type="submit" className="button button-primary" style={{ whiteSpace: 'nowrap' }}><Plus size={14} /> Quick Publish</button>
              </div>
            </form>

            {pages.length === 0 ? (
              <EmptyState icon={Globe} title="No landing pages created" description="Design a custom Visual or HTML landing page connected to any lead form." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Page &amp; Mode</th><th>Status</th><th>Traffic &amp; CTA Clicks</th><th>Conversions &amp; Depth</th><th>Public Link</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {pages.map((p) => {
                      const visits = Number(p.visitsCount || 0)
                      const uniq = Number(p.uniqueVisitorsCount || 0)
                      const conv = Number(p.conversionsCount || 0)
                      const pct = visits > 0 ? Math.round((conv / visits) * 1000) / 10 : 0
                      return (
                        <tr key={p._id}>
                          <td>
                            <strong>{p.name}</strong>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>
                              {p.builderMode === 'CUSTOM_HTML' ? 'Custom HTML' : `Visual (${p.sections?.length || 0} blocks)`} • {p.formId?.name ? `Form: ${p.formId.name}` : 'No Form'}
                            </div>
                          </td>
                          <td><StatusBadge status={p.status || 'PUBLISHED'} /></td>
                          <td>
                            <div>{visits} visits ({uniq} unique)</div>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>{p.ctaClicksCount || 0} CTA clicks</div>
                          </td>
                          <td>
                            <div><strong>{conv}</strong> conv ({pct}%)</div>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>{p.avgTimeOnPageSec || 0}s avg • {p.avgScrollDepthPct || 0}% scroll</div>
                          </td>
                          <td>
                            <a href={`/api/public/pages/${p.slug}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <ExternalLink size={13} /> Open Page
                            </a>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" className="button button-primary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => setEditingPage(p)}>
                                <Edit2 size={12} /> Builder
                              </button>
                              <button type="button" className="button button-secondary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => handleDuplicate('page', p)}>
                                <Copy size={12} />
                              </button>
                              <button type="button" className="button button-secondary" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => handleToggleStatus('page', p)}>
                                {p.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                              </button>
                              <button type="button" className="icon-button" aria-label={`Delete ${p.name}`} style={{ color: '#dc2626' }} onClick={() => setConfirmDelete({ kind: 'page', item: p })}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'submissions' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label htmlFor="sub-form-pick" style={{ fontSize: 12.5, fontWeight: 700 }}>Inspect Form:</label>
                <select
                  id="sub-form-pick"
                  value={inspectFormId}
                  onChange={(e) => setInspectFormId(e.target.value)}
                  style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                >
                  {forms.map((f) => <option key={f._id} value={f._id}>{f.name} ({f.submissionsCount || 0})</option>)}
                </select>
                <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={() => reloadSubmissions(inspectFormId)} disabled={loadingSubs}>
                  <RefreshCw size={13} className={loadingSubs ? 'spinning' : ''} /> Reload
                </button>
              </div>

              {inspectFormId && (
                <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={handleExportSubmissions}>
                  <Download size={13} /> Export CSV
                </button>
              )}
            </div>

            {submissions.length === 0 ? (
              <EmptyState icon={Eye} title="No submissions recorded yet" description="Verified public form submissions appear here immediately alongside landing page, UTM, and campaign attribution." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Submitted</th><th>Submitted Data</th><th>Page / UTM Attribution</th><th>Device &amp; Sync</th></tr>
                  </thead>
                  <tbody>
                    {submissions.map((s) => {
                      const d = s.data || s.payload || {}
                      const entries = Object.entries(d).filter(([, v]) => v !== '' && v !== null && v !== undefined)
                      return (
                        <tr key={s._id}>
                          <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                            {new Date(s.submittedAt || s.createdAt).toLocaleString()}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                              {entries.length === 0 ? (
                                <span style={{ color: '#64748b', fontSize: 12 }}>—</span>
                              ) : (
                                entries.map(([k, v]) => (
                                  <span key={k} style={{ fontSize: 11.5, background: '#f1f5f9', padding: '2px 7px', borderRadius: 6, color: '#0f172a' }}>
                                    <strong>{k}:</strong> {String(v)}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td style={{ fontSize: 12 }}>
                            <div>
                              <strong>{s.landingPageId?.name || s.landingPageSlug || 'Hosted / Direct Form'}</strong>
                            </div>
                            <div style={{ color: '#64748b', marginTop: 2 }}>
                              {[s.utmSource && `src:${s.utmSource}`, s.utmMedium && `med:${s.utmMedium}`, s.utmCampaign && `cmp:${s.utmCampaign}`].filter(Boolean).join(' • ') || (s.referrer ? `Ref: ${s.referrer}` : 'Direct')}
                            </div>
                            {s.trackingToken && (
                              <span style={{ display: 'inline-block', marginTop: 3, fontSize: 10.5, padding: '1px 6px', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8', fontWeight: 600 }}>
                                Campaign Linked
                              </span>
                            )}
                          </td>
                          <td style={{ fontSize: 12, color: '#475569' }}>
                            <div>{s.deviceType || 'Web'} • {s.consentGiven ? 'Opted-in' : 'No Consent'}</div>
                            {s.crmSyncStatus && s.crmSyncStatus !== 'NOT_CONFIGURED' && (
                              <div style={{ fontSize: 11, color: s.crmSyncStatus === 'SYNCED' ? '#15803d' : '#b45309' }}>
                                CRM: {s.crmSyncStatus}
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'embed' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {pages.length > 0 && (
              <div style={{ padding: 14, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong style={{ fontSize: 13.5, color: '#0f172a' }}>Landing Page Share URL &amp; UTM Attribution Builder</strong>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                  <input value={utmSource} onChange={(e) => setUtmSource(e.target.value)} placeholder="utm_source (e.g. email)" style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                  <input value={utmMedium} onChange={(e) => setUtmMedium(e.target.value)} placeholder="utm_medium (e.g. newsletter)" style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                  <input value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} placeholder="utm_campaign (e.g. sap_launch)" style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                </div>
                {pages.map((p) => {
                  const qs = new URLSearchParams()
                  if (utmSource) qs.set('utm_source', utmSource)
                  if (utmMedium) qs.set('utm_medium', utmMedium)
                  if (utmCampaign) qs.set('utm_campaign', utmCampaign)
                  const trackedPageUrl = `${origin}/api/public/pages/${p.slug}${qs.toString() ? `?${qs.toString()}` : ''}`
                  return (
                    <div key={p._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: '#ffffff', padding: '8px 12px', borderRadius: 8, border: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                      <div style={{ fontSize: 12.5 }}>
                        <strong>{p.name}</strong>
                        <div style={{ fontSize: 11.5, color: '#475569', wordBreak: 'break-all' }}>{trackedPageUrl}</div>
                      </div>
                      <button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={() => copyText(`lp-${p._id}`, trackedPageUrl)}>
                        {copiedKey === `lp-${p._id}` ? <Check size={12} /> : <Copy size={12} />} Copy Tracked Page URL
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {forms.length === 0 ? (
              <EmptyState icon={Code2} title="Create a form first" description="Hosted URLs, script widgets, and dynamic HTML snippets are generated per published form." />
            ) : (
              forms.map((f) => {
                const liveFormUrl = `${origin}/api/public/forms/${f.slug}/view`
                const widgetCode = `<div data-gaxis-form="${f.slug}"></div>\n<script src="${origin}/api/public/forms/${f.slug}/embed.js" defer></script>`
                const snippet = buildDynamicHtmlSnippet(f, origin)
                return (
                  <div key={f._id} style={{ padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <strong>{f.name} ({f.fields?.length || 4} fields)</strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={() => copyText(`url-${f._id}`, liveFormUrl)}>
                          {copiedKey === `url-${f._id}` ? <Check size={12} /> : <Copy size={12} />} Copy Hosted Form Link
                        </button>
                        <button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={() => copyText(`js-${f._id}`, widgetCode)}>
                          {copiedKey === `js-${f._id}` ? <Check size={12} /> : <Copy size={12} />} Copy JS Widget
                        </button>
                        <button type="button" className="button button-secondary" style={{ fontSize: 11.5 }} onClick={() => copyText(`html-${f._id}`, snippet)}>
                          {copiedKey === `html-${f._id}` ? <Check size={12} /> : <Copy size={12} />} Copy HTML Form
                        </button>
                      </div>
                    </div>
                    <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: '#0f172a', color: '#e2e8f0', fontSize: 11.5, overflowX: 'auto' }}>{`${widgetCode}\n\n<!-- Or Direct HTML Form -->\n${snippet}`}</pre>
                  </div>
                )
              })
            )}
          </div>
        )}

        {tab === 'analytics' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ padding: 14, borderRadius: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ fontSize: 13 }}>
                <strong>Automate Form Leads:</strong> Published workflows listening on <code>FORM_SUBMITTED</code> auto-enroll contacts as soon as any form submits.
              </div>
              <button type="button" className="button button-primary" style={{ fontSize: 12.5 }} onClick={() => navigate('/automation')}>
                <Zap size={14} /> Open Automation Builder
              </button>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Asset</th><th>Type</th><th>Status</th><th>Views / Visits (Unique)</th><th>Starts / CTA Clicks</th><th>Submissions / Conv %</th><th>Avg Scroll / Time</th></tr>
                </thead>
                <tbody>
                  {(analytics?.forms || forms).map((f) => {
                    const views = Number(f.viewsCount || 0)
                    const subs = Number(f.submissionsCount || 0)
                    const rate = views > 0 ? `${Math.round((subs / views) * 1000) / 10}%` : '—'
                    return (
                      <tr key={f._id}>
                        <td><strong>{f.name}</strong></td>
                        <td>Lead Form</td>
                        <td><StatusBadge status={f.status || 'PUBLISHED'} /></td>
                        <td>{views} form views</td>
                        <td>{f.startsCount || 0} starts ({f.abandonmentPct || 0}% drop)</td>
                        <td><strong>{subs}</strong> subs ({rate})</td>
                        <td>—</td>
                      </tr>
                    )
                  })}
                  {(analytics?.pages || pages).map((p) => {
                    const visits = Number(p.visitsCount || 0)
                    const conv = Number(p.conversionsCount || 0)
                    const rate = visits > 0 ? `${Math.round((conv / visits) * 1000) / 10}%` : '0%'
                    return (
                      <tr key={p._id}>
                        <td><strong>{p.name}</strong></td>
                        <td>Landing Page ({p.builderMode === 'CUSTOM_HTML' ? 'HTML' : 'Visual'})</td>
                        <td><StatusBadge status={p.status || 'PUBLISHED'} /></td>
                        <td>{visits} ({p.uniqueVisitorsCount || 0} unique)</td>
                        <td>{p.ctaClicksCount || 0} CTA clicks</td>
                        <td><strong>{conv}</strong> ({rate})</td>
                        <td>{p.avgScrollDepthPct || 0}% • {p.avgTimeOnPageSec || 0}s</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
              <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <MousePointerClick size={14} color="#0f766e" /> Top CTA Button Clicks
                </strong>
                {analytics?.topCtas?.length ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {analytics.topCtas.map((c, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                        <span><strong>{c.label}</strong> <small style={{ color: '#64748b' }}>({c.sectionType || 'CTA'})</small></span>
                        <strong>{c.clicks} click(s)</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>No CTA clicks recorded on landing pages yet.</p>
                )}
              </div>

              <div style={{ padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>UTM Attribution &amp; Devices</strong>
                {analytics?.utmBreakdown?.length ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                    {analytics.utmBreakdown.map((u, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                        <span>{u.source} / {u.medium} ({u.campaign})</span>
                        <strong>{u.submissions} lead(s)</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#64748b' }}>Submit forms with UTM parameters to compare channels.</p>
                )}
                {analytics?.deviceBreakdown?.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {analytics.deviceBreakdown.map((d) => (
                      <span key={d.device} style={{ fontSize: 11.5, padding: '2px 8px', borderRadius: 999, background: '#e2e8f0', color: '#0f172a', fontWeight: 600 }}>
                        {d.device}: {d.count}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {editingForm !== null && (
        <FormBuilderModal
          initialForm={editingForm?._id ? editingForm : null}
          onClose={() => setEditingForm(null)}
          onSaved={() => refreshData(false)}
          notify={notify}
        />
      )}

      {editingPage !== null && (
        <LandingPageBuilderModal
          initialPage={editingPage?._id ? editingPage : null}
          forms={forms}
          onClose={() => setEditingPage(null)}
          onSaved={() => refreshData(false)}
          notify={notify}
        />
      )}

      <ConfirmationDialog
        open={Boolean(confirmDelete)}
        title={`Delete ${confirmDelete?.kind === 'form' ? 'Form' : 'Landing Page'}`}
        message={`Delete "${confirmDelete?.item?.name}"? Previously captured contacts remain in your workspace.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          const { kind, item } = confirmDelete
          setConfirmDelete(null)
          await apiClient.delete(kind === 'form' ? `/lead-forms/forms/${item._id}` : `/lead-forms/landing-pages/${item._id}`)
          notify?.('Item deleted.')
          await refreshData(false)
        }}
      />
    </section>
  )
}
