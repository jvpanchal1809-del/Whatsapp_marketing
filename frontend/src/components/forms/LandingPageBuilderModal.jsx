import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Code2,
  Eye,
  EyeOff,
  Layout,
  Monitor,
  Palette,
  Plus,
  Save,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import apiClient from '../../api/client'
import './formsStudio.css'

const SECTION_TEMPLATES = {
  HEADER: {
    type: 'HEADER',
    visible: true,
    brandName: 'Gitakshmi Group',
    logoUrl: '',
    navLinks: [
      { label: 'Solutions', url: '#features' },
      { label: 'Book Demo', url: '#form-section' },
    ],
    ctaLabel: 'Request Demo',
    ctaUrl: '#form-section',
  },
  HERO: {
    type: 'HERO',
    visible: true,
    eyebrow: 'ENTERPRISE SOLUTION',
    headline: 'Accelerate Enterprise Operations with Gitakshmi',
    subheadline: 'Deploy scalable cloud workflows, automated analytics, and dedicated support tailored for your organization.',
    primaryCtaLabel: 'Request Free Consultation',
    primaryCtaUrl: '#form-section',
    secondaryCtaLabel: 'Explore Capabilities',
    secondaryCtaUrl: '#features',
    imageUrl: '',
  },
  STATS_BAR: {
    type: 'STATS_BAR',
    visible: true,
    items: [
      { value: '250+', label: 'Enterprise Deployments' },
      { value: '99.9%', label: 'Service Uptime SLA' },
      { value: '3.2x', label: 'Faster Process Turnaround' },
    ],
  },
  FEATURES_GRID: {
    type: 'FEATURES_GRID',
    visible: true,
    heading: 'Why Teams Choose Gitakshmi',
    subheading: 'Built for security, rapid rollout, and measurable ROI.',
    items: [
      { title: 'Rapid Implementation', description: 'Go live in weeks with tested migration templates and expert architects.' },
      { title: '24/7 Managed Support', description: 'Proactive SLA-backed monitoring and issue resolution across timezones.' },
      { title: 'Unified CRM & Analytics', description: 'Track every visitor interaction and campaign lead automatically.' },
    ],
  },
  TESTIMONIALS: {
    type: 'TESTIMONIALS',
    visible: true,
    heading: 'Trusted by Industry Leaders',
    items: [
      { quote: 'Gitakshmi transformed our multi-plant rollouts while cutting response times by 40%.', author: 'Rajesh Iyer', role: 'VP Operations, Manufacturing' },
      { quote: 'Transparent tracking, zero downtime, and outstanding implementation discipline.', author: 'Priya Deshmukh', role: 'CIO, Enterprise Retail' },
    ],
  },
  FAQ: {
    type: 'FAQ',
    visible: true,
    heading: 'Frequently Asked Questions',
    items: [
      { question: 'How quickly can we schedule a technical discovery call?', answer: 'Submit the form on this page and our solution architect will reach out within 4 business hours.' },
      { question: 'Do you support custom enterprise integrations?', answer: 'Yes, we integrate natively with SAP, REST/webhook APIs, and internal ERP systems.' },
    ],
  },
  FORM_SECTION: {
    type: 'FORM_SECTION',
    visible: true,
    heading: 'Book Your Personalized Session',
    subheading: 'Complete the short form below and get instant confirmation.',
  },
  FOOTER: {
    type: 'FOOTER',
    visible: true,
    copyright: '© 2026 Gitakshmi Group. All rights reserved.',
    note: 'Ahmedabad • New Jersey • Enterprise Solutions',
  },
}

const STARTER_BLUEPRINTS = [
  {
    id: 'enterprise',
    label: 'Enterprise Demo Offer',
    sections: [
      SECTION_TEMPLATES.HEADER,
      SECTION_TEMPLATES.HERO,
      SECTION_TEMPLATES.STATS_BAR,
      SECTION_TEMPLATES.FEATURES_GRID,
      SECTION_TEMPLATES.TESTIMONIALS,
      SECTION_TEMPLATES.FAQ,
      SECTION_TEMPLATES.FORM_SECTION,
      SECTION_TEMPLATES.FOOTER,
    ],
  },
  {
    id: 'webinar',
    label: 'Webinar / Event',
    sections: [
      SECTION_TEMPLATES.HEADER,
      {
        ...SECTION_TEMPLATES.HERO,
        eyebrow: 'LIVE WEBINAR',
        headline: 'Executive Masterclass: Scaling Automation in 2026',
        subheadline: 'Reserve your seat to learn proven architectures, ROI metrics, and live workflows.',
        primaryCtaLabel: 'Reserve My Seat',
      },
      SECTION_TEMPLATES.FEATURES_GRID,
      SECTION_TEMPLATES.FORM_SECTION,
      SECTION_TEMPLATES.FOOTER,
    ],
  },
]

const STARTER_CUSTOM_HTML = `<section style="max-width:960px;margin:0 auto;padding:48px 20px;font-family:Inter,system-ui,sans-serif;">
  <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#f0fdfa;color:#0f766e;font-size:12px;font-weight:700;">CUSTOM HTML OFFER</span>
  <h1 style="font-size:clamp(1.8rem,3vw,2.6rem);margin:14px 0 10px;color:#0f172a;">Custom Designed Landing Page</h1>
  <p style="font-size:1.05rem;color:#475569;line-height:1.6;">Replace this HTML with your own custom design. Keep the placeholder below so your tracked lead form renders automatically:</p>
  <div style="margin:24px 0;">
    <a href="#form-section" data-track-cta data-cta-label="Hero Primary CTA" style="display:inline-block;background:#0f766e;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Get Started Now</a>
  </div>
  <div id="form-section" style="margin-top:28px;">
    {{LEAD_FORM}}
  </div>
</section>`

export default function LandingPageBuilderModal({ initialPage = null, forms = [], onClose, onSaved, notify }) {
  const isEditing = Boolean(initialPage?._id)
  const [editorTab, setEditorTab] = useState('content')
  const [mobilePane, setMobilePane] = useState('editor')
  const [previewMode, setPreviewMode] = useState('desktop')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [expandedIdx, setExpandedIdx] = useState(0)

  const [name, setName] = useState(initialPage?.name || '')
  const [slug, setSlug] = useState(initialPage?.slug || '')
  const [builderMode, setBuilderMode] = useState(initialPage?.builderMode || 'VISUAL_BLOCKS')
  const [formId, setFormId] = useState(
    initialPage?.formId?._id || initialPage?.formId || (forms[0]?._id || '')
  )
  const [status, setStatus] = useState(initialPage?.status || 'PUBLISHED')

  const [sections, setSections] = useState(() => {
    if (Array.isArray(initialPage?.sections) && initialPage.sections.length) {
      return initialPage.sections
    }
    if (initialPage?._id) {
      return [
        {
          ...SECTION_TEMPLATES.HERO,
          headline: initialPage.heroHeadline || SECTION_TEMPLATES.HERO.headline,
          subheadline: initialPage.heroBody || SECTION_TEMPLATES.HERO.subheadline,
          primaryCtaLabel: initialPage.ctaText || SECTION_TEMPLATES.HERO.primaryCtaLabel,
        },
        SECTION_TEMPLATES.FORM_SECTION,
        SECTION_TEMPLATES.FOOTER,
      ]
    }
    return STARTER_BLUEPRINTS[0].sections.map((s) => JSON.parse(JSON.stringify(s)))
  })

  const [customHtml, setCustomHtml] = useState(initialPage?.customHtml || STARTER_CUSTOM_HTML)
  const [customCss, setCustomCss] = useState(initialPage?.customCss || '')

  const initTheme = initialPage?.theme || {}
  const [primaryColor, setPrimaryColor] = useState(initTheme.primaryColor || '#0f766e')
  const [accentColor, setAccentColor] = useState(initTheme.accentColor || '#1d4ed8')
  const [backgroundColor, setBackgroundColor] = useState(initTheme.backgroundColor || '#f8fafc')
  const [surfaceColor, setSurfaceColor] = useState(initTheme.surfaceColor || '#ffffff')
  const [maxWidth, setMaxWidth] = useState(Number(initTheme.maxWidth || 1080))

  const [seoTitle, setSeoTitle] = useState(initialPage?.seoTitle || '')
  const [seoDescription, setSeoDescription] = useState(initialPage?.seoDescription || '')
  const [ogImageUrl, setOgImageUrl] = useState(initialPage?.ogImageUrl || '')

  const addSection = (typeKey) => {
    const tpl = JSON.parse(JSON.stringify(SECTION_TEMPLATES[typeKey] || SECTION_TEMPLATES.FEATURES_GRID))
    setSections((prev) => {
      const next = [...prev, tpl]
      setExpandedIdx(next.length - 1)
      return next
    })
  }

  const updateSection = (idx, patch) => {
    setSections((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  const moveSection = (idx, dir) => {
    const target = idx + dir
    if (target < 0 || target >= sections.length) return
    setSections((prev) => {
      const next = [...prev]
      const [item] = next.splice(idx, 1)
      next.splice(target, 0, item)
      return next
    })
    setExpandedIdx(target)
  }

  const removeSection = (idx) => {
    setSections((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleImageUpload = async (file, onUrlReady) => {
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      const res = await apiClient.post('/email-templates/upload-image', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const url = res.data?.data?.url || res.data?.url || ''
      if (url) {
        onUrlReady(url)
        notify?.('Image uploaded and attached.')
      }
    } catch (err) {
      notify?.(err.response?.data?.message || 'Image upload failed.', 'error')
    } finally {
      setUploading(false)
    }
  }

  const heroSec = sections.find((s) => s.type === 'HERO') || {}
  const attachedForm = forms.find((f) => String(f._id) === String(formId)) || null

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    if (!name.trim() || name.trim().length < 2) {
      setError('Landing page name must be at least 2 characters.')
      return
    }
    setSaving(true)
    const payload = {
      name: name.trim(),
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      builderMode,
      heroHeadline: heroSec.headline || name.trim(),
      heroBody: heroSec.subheadline || 'Book a customized enterprise walkthrough with our team.',
      ctaText: heroSec.primaryCtaLabel || 'Request Demo',
      sections,
      customHtml: builderMode === 'CUSTOM_HTML' ? customHtml : '',
      customCss: builderMode === 'CUSTOM_HTML' ? customCss : '',
      theme: {
        primaryColor,
        accentColor,
        backgroundColor,
        surfaceColor,
        textColor: '#0f172a',
        maxWidth: Number(maxWidth) || 1080,
      },
      seoTitle: seoTitle.trim() || heroSec.headline || name.trim(),
      seoDescription: seoDescription.trim() || heroSec.subheadline || '',
      ogImageUrl: ogImageUrl.trim(),
      formId: formId || null,
      status,
    }

    try {
      if (isEditing) {
        await apiClient.patch(`/lead-forms/landing-pages/${initialPage._id}`, payload)
        notify?.('Landing page updated successfully.')
      } else {
        await apiClient.post('/lead-forms/landing-pages', payload)
        notify?.('Custom landing page created & published.')
      }
      await onSaved?.()
      onClose?.()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save landing page.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Custom Landing Page Builder" className="gaxis-modal-overlay">
      <div className="gaxis-modal-dialog">
        {/* Header */}
        <div className="gaxis-modal-header">
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#0f766e', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              CUSTOM LANDING PAGE STUDIO
            </span>
            <h2 style={{ margin: '2px 0 0', fontSize: 18, color: '#0f172a' }}>
              {isEditing ? `Edit Page: ${initialPage.name}` : 'Build Custom Landing Page'}
            </h2>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', background: '#e2e8f0', padding: 3, borderRadius: 8 }}>
              <button
                type="button"
                className={builderMode === 'VISUAL_BLOCKS' ? 'button button-primary' : 'button button-secondary'}
                style={{ fontSize: 12, padding: '5px 10px' }}
                onClick={() => setBuilderMode('VISUAL_BLOCKS')}
              >
                <Layout size={13} /> Visual Section Builder
              </button>
              <button
                type="button"
                className={builderMode === 'CUSTOM_HTML' ? 'button button-primary' : 'button button-secondary'}
                style={{ fontSize: 12, padding: '5px 10px' }}
                onClick={() => setBuilderMode('CUSTOM_HTML')}
              >
                <Code2 size={13} /> Custom HTML / CSS
              </button>
            </div>
            <button type="button" className="button button-secondary" onClick={onClose}>
              <X size={15} /> Close
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Editor vs Live Preview Toggle */}
        <div className="gaxis-mobile-pane-tabs">
          <button
            type="button"
            className={mobilePane === 'editor' ? 'button button-primary' : 'button button-secondary'}
            style={{ flex: 1, fontSize: 12.5 }}
            onClick={() => setMobilePane('editor')}
          >
            Edit Page
          </button>
          <button
            type="button"
            className={mobilePane === 'preview' ? 'button button-primary' : 'button button-secondary'}
            style={{ flex: 1, fontSize: 12.5 }}
            onClick={() => setMobilePane('preview')}
          >
            <Eye size={13} /> Live Preview
          </button>
        </div>

        <form onSubmit={handleSave} className="gaxis-builder-split" data-mobile-pane={mobilePane}>
          {/* Left Configuration Column */}
          <div className="gaxis-builder-editor">
            <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 10, flexWrap: 'wrap' }}>
              {[
                { id: 'content', label: builderMode === 'CUSTOM_HTML' ? 'HTML & CSS Editor' : `Sections (${sections.length})`, icon: builderMode === 'CUSTOM_HTML' ? Code2 : Layout },
                { id: 'theme', label: 'Theme & Form Link', icon: Palette },
                { id: 'seo', label: 'SEO & URL Slug', icon: Search },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={editorTab === id ? 'button button-primary' : 'button button-secondary'}
                  style={{ fontSize: 12.5 }}
                  onClick={() => setEditorTab(id)}
                >
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>

            {error && (
              <div style={{ padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
                {error}
              </div>
            )}

            {/* Page Name + Embedded Form Quick Picker */}
            <div className="gaxis-2col-grid">
              <div>
                <label htmlFor="lp-name" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Landing Page Name *</label>
                <input id="lp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., SAP MM Enterprise Offer" required style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
              </div>
              <div>
                <label htmlFor="lp-form" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Embedded Lead Form</label>
                <select id="lp-form" value={formId} onChange={(e) => setFormId(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}>
                  <option value="">No Embedded Form</option>
                  {forms.map((f) => <option key={f._id} value={f._id}>{f.name} ({f.fields?.length || 4} fields)</option>)}
                </select>
              </div>
            </div>

            {editorTab === 'content' && builderMode === 'VISUAL_BLOCKS' && (
              <>
                {/* Blueprints & Section Adders */}
                <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>LOAD STARTER BLUEPRINT:</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {STARTER_BLUEPRINTS.map((bp) => (
                        <button
                          key={bp.id}
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11, padding: '3px 8px' }}
                          onClick={() => setSections(bp.sections.map((s) => JSON.parse(JSON.stringify(s))))}
                        >
                          {bp.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 8 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 5 }}>ADD SECTION BLOCK:</span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {Object.keys(SECTION_TEMPLATES).map((k) => (
                        <button key={k} type="button" className="button button-secondary" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => addSection(k)}>
                          <Plus size={11} /> {k.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Ordered Section Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {sections.map((sec, idx) => {
                    const isOpen = expandedIdx === idx
                    return (
                      <div key={`${sec.type}-${idx}`} style={{ border: '1px solid #cbd5e1', borderRadius: 8, background: '#ffffff', overflow: 'hidden' }}>
                        <div style={{ padding: '9px 12px', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <button
                            type="button"
                            onClick={() => setExpandedIdx(isOpen ? -1 : idx)}
                            style={{ background: 'none', border: 'none', textAlign: 'left', fontWeight: 700, fontSize: 12.5, color: '#0f172a', cursor: 'pointer', flex: 1 }}
                          >
                            #{idx + 1} {sec.type.replace('_', ' ')} {sec.visible === false ? '(Hidden)' : ''}
                          </button>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button type="button" className="icon-button" aria-label="Toggle section visibility" onClick={() => updateSection(idx, { visible: sec.visible === false })}>
                              {sec.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                            <button type="button" className="icon-button" aria-label="Move section up" onClick={() => moveSection(idx, -1)} disabled={idx === 0}>
                              <ArrowUp size={13} />
                            </button>
                            <button type="button" className="icon-button" aria-label="Move section down" onClick={() => moveSection(idx, 1)} disabled={idx === sections.length - 1}>
                              <ArrowDown size={13} />
                            </button>
                            <button type="button" className="icon-button" aria-label="Remove section" style={{ color: '#dc2626' }} onClick={() => removeSection(idx)}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid #e2e8f0' }}>
                            {sec.type === 'HEADER' && (
                              <>
                                <div className="gaxis-2col-grid">
                                  <input value={sec.brandName || ''} placeholder="Brand Name" onChange={(e) => updateSection(idx, { brandName: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                  <input value={sec.ctaLabel || ''} placeholder="Top CTA Label" onChange={(e) => updateSection(idx, { ctaLabel: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                </div>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <input value={sec.logoUrl || ''} placeholder="Logo image URL (optional)" onChange={(e) => updateSection(idx, { logoUrl: e.target.value })} style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                  <label className="button button-secondary" style={{ fontSize: 11.5, cursor: 'pointer' }}>
                                    <Upload size={12} /> {uploading ? 'Uploading…' : 'Upload Logo'}
                                    <input type="file" accept="image/*" hidden onChange={(e) => handleImageUpload(e.target.files?.[0], (url) => updateSection(idx, { logoUrl: url }))} />
                                  </label>
                                </div>
                              </>
                            )}

                            {sec.type === 'HERO' && (
                              <>
                                <input value={sec.eyebrow || ''} placeholder="Eyebrow Badge" onChange={(e) => updateSection(idx, { eyebrow: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                <input value={sec.headline || ''} placeholder="Hero Headline" onChange={(e) => updateSection(idx, { headline: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                <textarea rows={2} value={sec.subheadline || ''} placeholder="Hero Subheadline" onChange={(e) => updateSection(idx, { subheadline: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                <div className="gaxis-2col-grid">
                                  <input value={sec.primaryCtaLabel || ''} placeholder="Primary CTA Label" onChange={(e) => updateSection(idx, { primaryCtaLabel: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                  <input value={sec.secondaryCtaLabel || ''} placeholder="Secondary CTA (optional)" onChange={(e) => updateSection(idx, { secondaryCtaLabel: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                </div>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <input value={sec.imageUrl || ''} placeholder="Hero Banner Image URL (.webp / /uploads/...)" onChange={(e) => updateSection(idx, { imageUrl: e.target.value })} style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                  <label className="button button-secondary" style={{ fontSize: 11.5, cursor: 'pointer' }}>
                                    <Upload size={12} /> {uploading ? 'Uploading…' : 'Upload Hero'}
                                    <input type="file" accept="image/*" hidden onChange={(e) => handleImageUpload(e.target.files?.[0], (url) => updateSection(idx, { imageUrl: url }))} />
                                  </label>
                                </div>
                              </>
                            )}

                            {(sec.type === 'FEATURES_GRID' || sec.type === 'TESTIMONIALS' || sec.type === 'FAQ' || sec.type === 'FORM_SECTION') && (
                              <>
                                <input value={sec.heading || ''} placeholder="Section Heading" onChange={(e) => updateSection(idx, { heading: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                {(sec.type === 'FEATURES_GRID' || sec.type === 'FORM_SECTION') && (
                                  <input value={sec.subheading || ''} placeholder="Section Subheading" onChange={(e) => updateSection(idx, { subheading: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                )}
                              </>
                            )}

                            {Array.isArray(sec.items) && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {sec.items.map((it, itemIdx) => (
                                  <div key={itemIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr auto', gap: 6, alignItems: 'center' }}>
                                    <input
                                      value={it.value ?? it.title ?? it.author ?? it.question ?? ''}
                                      placeholder="Title / Metric"
                                      onChange={(e) => {
                                        const v = e.target.value
                                        const nextItems = sec.items.map((row, ri) => ri !== itemIdx ? row : (
                                          sec.type === 'STATS_BAR' ? { ...row, value: v }
                                            : sec.type === 'TESTIMONIALS' ? { ...row, author: v }
                                              : sec.type === 'FAQ' ? { ...row, question: v }
                                                : { ...row, title: v }
                                        ))
                                        updateSection(idx, { items: nextItems })
                                      }}
                                      style={{ padding: '5px 7px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: 12 }}
                                    />
                                    <input
                                      value={it.label ?? it.description ?? it.quote ?? it.answer ?? ''}
                                      placeholder="Detail / Answer"
                                      onChange={(e) => {
                                        const v = e.target.value
                                        const nextItems = sec.items.map((row, ri) => ri !== itemIdx ? row : (
                                          sec.type === 'STATS_BAR' ? { ...row, label: v }
                                            : sec.type === 'TESTIMONIALS' ? { ...row, quote: v }
                                              : sec.type === 'FAQ' ? { ...row, answer: v }
                                                : { ...row, description: v }
                                        ))
                                        updateSection(idx, { items: nextItems })
                                      }}
                                      style={{ padding: '5px 7px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: 12 }}
                                    />
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label="Remove item"
                                      style={{ color: '#dc2626' }}
                                      onClick={() => updateSection(idx, { items: sec.items.filter((_, ri) => ri !== itemIdx) })}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                ))}
                                <button
                                  type="button"
                                  className="button button-secondary"
                                  style={{ fontSize: 11.5, alignSelf: 'flex-start' }}
                                  onClick={() => updateSection(idx, { items: [...sec.items, {}] })}
                                >
                                  <Plus size={12} /> Add Item
                                </button>
                              </div>
                            )}

                            {sec.type === 'FOOTER' && (
                              <div className="gaxis-2col-grid">
                                <input value={sec.copyright || ''} placeholder="Copyright line" onChange={(e) => updateSection(idx, { copyright: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                                <input value={sec.note || ''} placeholder="Locations / Notes" onChange={(e) => updateSection(idx, { note: e.target.value })} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </>
            )}

            {editorTab === 'content' && builderMode === 'CUSTOM_HTML' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#475569' }}>
                    Use <code>{'{{LEAD_FORM}}'}</code> anywhere in HTML to embed the tracked custom form, and add <code>data-track-cta</code> to CTA buttons.
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 11.5 }}
                      onClick={() => setCustomHtml((h) => `${h}\n<div id="form-section">{{LEAD_FORM}}</div>`)}
                    >
                      Insert {'{{LEAD_FORM}}'}
                    </button>
                    <label className="button button-secondary" style={{ fontSize: 11.5, cursor: 'pointer' }}>
                      <Upload size={12} /> Upload Asset
                      <input type="file" accept="image/*" hidden onChange={(e) => handleImageUpload(e.target.files?.[0], (url) => setCustomHtml((h) => `${h}\n<img src="${url}" alt="Campaign Asset" width="600" height="340" style="max-width:100%;height:auto;" />`))} />
                    </label>
                  </div>
                </div>

                <div>
                  <label htmlFor="lp-custom-html" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Custom Page HTML</label>
                  <textarea
                    id="lp-custom-html"
                    rows={12}
                    value={customHtml}
                    onChange={(e) => setCustomHtml(e.target.value)}
                    style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontFamily: 'monospace', fontSize: 12 }}
                  />
                </div>
                <div>
                  <label htmlFor="lp-custom-css" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Custom Scoped CSS (Optional)</label>
                  <textarea
                    id="lp-custom-css"
                    rows={4}
                    value={customCss}
                    onChange={(e) => setCustomCss(e.target.value)}
                    placeholder="body { font-family: Inter, sans-serif; }"
                    style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontFamily: 'monospace', fontSize: 12 }}
                  />
                </div>
              </div>
            )}

            {editorTab === 'theme' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                <div>
                  <label htmlFor="lp-primary" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Primary Brand Color</label>
                  <input id="lp-primary" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                </div>
                <div>
                  <label htmlFor="lp-accent" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Accent / KPI Color</label>
                  <input id="lp-accent" type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                </div>
                <div>
                  <label htmlFor="lp-bg" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Page Background</label>
                  <input id="lp-bg" type="color" value={backgroundColor} onChange={(e) => setBackgroundColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                </div>
                <div>
                  <label htmlFor="lp-surface" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Card Surface</label>
                  <input id="lp-surface" type="color" value={surfaceColor} onChange={(e) => setSurfaceColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                </div>
                <div>
                  <label htmlFor="lp-width" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Max Container Width ({maxWidth}px)</label>
                  <input id="lp-width" type="range" min={720} max={1320} step={40} value={maxWidth} onChange={(e) => setMaxWidth(e.target.value)} style={{ width: '100%' }} />
                </div>
                <div>
                  <label htmlFor="lp-status" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Status</label>
                  <select id="lp-status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}>
                    <option value="PUBLISHED">PUBLISHED (Live)</option>
                    <option value="DRAFT">DRAFT</option>
                  </select>
                </div>
              </div>
            )}

            {editorTab === 'seo' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <label htmlFor="lp-slug" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Custom Page Slug (/api/public/pages/slug)</label>
                  <input id="lp-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="sap-mm-enterprise" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
                <div>
                  <label htmlFor="lp-seo-title" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>SEO Meta Title</label>
                  <input id="lp-seo-title" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} placeholder="Page Browser Title" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
                <div>
                  <label htmlFor="lp-seo-desc" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>SEO Meta Description</label>
                  <textarea id="lp-seo-desc" rows={2} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} placeholder="Summary shown in search results & link previews" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
                <div>
                  <label htmlFor="lp-og-img" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>OpenGraph Share Image URL</label>
                  <input id="lp-og-img" value={ogImageUrl} onChange={(e) => setOgImageUrl(e.target.value)} placeholder="https://.../share-preview.webp" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={saving}>
                <Save size={14} /> {saving ? 'Saving Page…' : isEditing ? 'Save Landing Page' : 'Create & Publish Page'}
              </button>
            </div>
          </div>

          {/* Right Live Preview Pane */}
          <div className="gaxis-builder-preview" style={{ background: backgroundColor }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff', padding: '8px 12px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Eye size={14} /> Live Landing Page Preview
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className={previewMode === 'desktop' ? 'button button-primary' : 'button button-secondary'} style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => setPreviewMode('desktop')}>
                  <Monitor size={12} /> Desktop
                </button>
                <button type="button" className={previewMode === 'mobile' ? 'button button-primary' : 'button button-secondary'} style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => setPreviewMode('mobile')}>
                  <Smartphone size={12} /> Mobile
                </button>
              </div>
            </div>

            <div
              style={{
                width: previewMode === 'mobile' ? 'min(360px, 100%)' : '100%',
                margin: '0 auto',
                background: backgroundColor,
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: 18,
                minHeight: 420,
                boxSizing: 'border-box',
              }}
            >
              {builderMode === 'CUSTOM_HTML' ? (
                <div style={{ background: '#ffffff', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#0f766e', marginBottom: 8 }}>
                    CUSTOM HTML PREVIEW ({attachedForm ? `Form "${attachedForm.name}" auto-mounted` : 'No form linked'})
                  </div>
                  <div
                    style={{ fontSize: 13 }}
                    dangerouslySetInnerHTML={{
                      __html: customHtml
                        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
                        .replace(/\{\{LEAD_FORM\}\}/g, `<div style="padding:14px;border:1px dashed #0f766e;border-radius:8px;background:#f0fdfa;font-size:12px;color:#0f766e;">[Tracked Custom Lead Form: ${attachedForm?.name || 'Select a form'}]</div>`),
                    }}
                  />
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {sections.filter((s) => s.visible !== false).map((sec, idx) => (
                    <div key={idx}>
                      {sec.type === 'HEADER' && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                          <strong style={{ color: primaryColor }}>{sec.brandName || 'Gitakshmi'}</strong>
                          {sec.ctaLabel && (
                            <span style={{ background: primaryColor, color: '#fff', padding: '4px 10px', borderRadius: 6, fontSize: 11.5, fontWeight: 600 }}>
                              {sec.ctaLabel}
                            </span>
                          )}
                        </div>
                      )}
                      {sec.type === 'HERO' && (
                        <div style={{ display: 'grid', gridTemplateColumns: previewMode === 'mobile' || !sec.imageUrl ? '1fr' : '1.2fr 1fr', gap: 14, alignItems: 'center', padding: '10px 0' }}>
                          <div>
                            {sec.eyebrow && <span style={{ fontSize: 10.5, fontWeight: 700, color: primaryColor, background: '#f0fdfa', padding: '2px 8px', borderRadius: 999 }}>{sec.eyebrow}</span>}
                            <h3 style={{ margin: '8px 0 6px', fontSize: 20, color: '#0f172a' }}>{sec.headline}</h3>
                            <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#475569' }}>{sec.subheadline}</p>
                            {sec.primaryCtaLabel && <span style={{ display: 'inline-block', background: primaryColor, color: '#fff', padding: '7px 14px', borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{sec.primaryCtaLabel}</span>}
                          </div>
                          {sec.imageUrl && <img src={sec.imageUrl} alt="" style={{ width: '100%', borderRadius: 8, maxHeight: 160, objectFit: 'cover' }} />}
                        </div>
                      )}
                      {sec.type === 'STATS_BAR' && (
                        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, (sec.items || []).length)}, 1fr)`, gap: 8, background: surfaceColor, padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', textAlign: 'center' }}>
                          {(sec.items || []).map((it, i) => (
                            <div key={i}>
                              <div style={{ fontSize: 16, fontWeight: 800, color: accentColor }}>{it.value}</div>
                              <div style={{ fontSize: 11, color: '#475569' }}>{it.label}</div>
                            </div>
                          ))}
                        </div>
                      )}
                      {sec.type === 'FEATURES_GRID' && (
                        <div>
                          {sec.heading && <h4 style={{ margin: '0 0 8px', fontSize: 15 }}>{sec.heading}</h4>}
                          <div style={{ display: 'grid', gridTemplateColumns: previewMode === 'mobile' ? '1fr' : 'repeat(3, 1fr)', gap: 8 }}>
                            {(sec.items || []).map((it, i) => (
                              <div key={i} style={{ background: surfaceColor, padding: 10, borderRadius: 8, border: '1px solid #e2e8f0' }}>
                                <strong style={{ fontSize: 12 }}>{it.title}</strong>
                                <p style={{ margin: '4px 0 0', fontSize: 11, color: '#64748b' }}>{it.description}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {sec.type === 'TESTIMONIALS' && (
                        <div style={{ display: 'grid', gridTemplateColumns: previewMode === 'mobile' ? '1fr' : '1fr 1fr', gap: 8 }}>
                          {(sec.items || []).map((it, i) => (
                            <div key={i} style={{ background: surfaceColor, padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 11.5 }}>
                              "{it.quote}" <div style={{ marginTop: 4, fontWeight: 700, color: primaryColor }}>{it.author}</div>
                            </div>
                          ))}
                        </div>
                      )}
                      {sec.type === 'FAQ' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {(sec.items || []).map((it, i) => (
                            <div key={i} style={{ background: surfaceColor, padding: 8, borderRadius: 6, border: '1px solid #e2e8f0', fontSize: 11.5 }}>
                              <strong>{it.question}</strong>
                              <div style={{ color: '#64748b', marginTop: 2 }}>{it.answer}</div>
                            </div>
                          ))}
                        </div>
                      )}
                      {sec.type === 'FORM_SECTION' && (
                        <div style={{ background: surfaceColor, padding: 14, borderRadius: 10, border: '1px solid #cbd5e1' }}>
                          <strong style={{ fontSize: 14, display: 'block', marginBottom: 4 }}>{sec.heading}</strong>
                          <span style={{ fontSize: 11.5, color: '#0f766e', display: 'block', marginBottom: 8 }}>
                            {attachedForm ? `Connected Form: ${attachedForm.name} (${attachedForm.fields?.length || 4} fields)` : 'Link a form on the top right to render inputs here'}
                          </span>
                          <div style={{ display: 'grid', gap: 6 }}>
                            {(attachedForm?.fields || [{ label: 'Full Name' }, { label: 'Work Email' }]).slice(0, 4).map((f, fi) => (
                              <div key={fi} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5, color: '#94a3b8' }}>{f.label}</div>
                            ))}
                          </div>
                        </div>
                      )}
                      {sec.type === 'FOOTER' && (
                        <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 8, fontSize: 11, color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                          <span>{sec.copyright}</span><span>{sec.note}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
