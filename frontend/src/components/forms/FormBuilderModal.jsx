import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Eye,
  Monitor,
  Palette,
  Plus,
  Save,
  Settings,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react'
import apiClient from '../../api/client'
import './formsStudio.css'

const FIELD_PRESETS = [
  { label: '+ Name', field: { key: 'name', label: 'Full Name', type: 'text', placeholder: 'Enter full name', required: true, width: 'full', mapTo: 'standard' } },
  { label: '+ Work Email', field: { key: 'email', label: 'Work Email', type: 'email', placeholder: 'name@company.com', required: true, width: 'full', mapTo: 'standard' } },
  { label: '+ Phone', field: { key: 'phone', label: 'Phone / WhatsApp', type: 'tel', placeholder: '+91 98765 43210', required: false, width: 'half', mapTo: 'standard' } },
  { label: '+ Company', field: { key: 'companyName', label: 'Company Name', type: 'text', placeholder: 'Organization', required: false, width: 'half', mapTo: 'standard' } },
  { label: '+ City', field: { key: 'city', label: 'City', type: 'text', placeholder: 'e.g., Ahmedabad', required: false, width: 'half', mapTo: 'standard' } },
  { label: '+ Dropdown', field: { key: 'interest', label: 'Area of Interest', type: 'select', options: ['SAP Implementation', 'AMS Support', 'Cloud Migration', 'Custom App'], required: false, width: 'full', mapTo: 'customField' } },
  { label: '+ Radio Choice', field: { key: 'timeline', label: 'Project Timeline', type: 'radio', options: ['Immediate', 'Within 3 Months', 'Exploring'], required: false, width: 'full', mapTo: 'customField' } },
  { label: '+ Requirements', field: { key: 'notes', label: 'Requirement / Notes', type: 'textarea', placeholder: 'Tell us what you are looking for...', required: false, width: 'full', mapTo: 'customField' } },
  { label: '+ Checkbox', field: { key: 'requestCallback', label: 'Request Priority Callback', type: 'checkbox', required: false, width: 'full', mapTo: 'customField' } },
  { label: '+ Date', field: { key: 'preferredDate', label: 'Preferred Demo Date', type: 'date', required: false, width: 'half', mapTo: 'customField' } },
  { label: '+ Website URL', field: { key: 'website', label: 'Website URL', type: 'url', placeholder: 'https://...', required: false, width: 'half', mapTo: 'customField' } },
  { label: '+ Hidden UTM', field: { key: 'utm_source', label: 'UTM Source', type: 'hidden', defaultValue: 'direct', required: false, width: 'full', mapTo: 'customField' } },
]

const DEFAULT_FIELDS = [
  { key: 'name', label: 'Full Name', type: 'text', placeholder: 'Enter your full name', required: true, width: 'full', mapTo: 'standard' },
  { key: 'email', label: 'Work Email', type: 'email', placeholder: 'name@company.com', required: true, width: 'full', mapTo: 'standard' },
  { key: 'phone', label: 'Phone / WhatsApp', type: 'tel', placeholder: '+91 98765 43210', required: false, width: 'half', mapTo: 'standard' },
  { key: 'companyName', label: 'Company', type: 'text', placeholder: 'Company name', required: false, width: 'half', mapTo: 'standard' },
]

export default function FormBuilderModal({ initialForm = null, onClose, onSaved, notify }) {
  const isEditing = Boolean(initialForm?._id)
  const [sectionTab, setSectionTab] = useState('fields')
  const [mobilePane, setMobilePane] = useState('editor')
  const [previewMode, setPreviewMode] = useState('desktop')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [name, setName] = useState(initialForm?.name || '')
  const [slug, setSlug] = useState(initialForm?.slug || '')
  const [title, setTitle] = useState(initialForm?.title || 'Request a Personalized Walkthrough')
  const [description, setDescription] = useState(initialForm?.description || 'Share your requirements and our specialists will connect with you.')
  const [fields, setFields] = useState(() =>
    Array.isArray(initialForm?.fields) && initialForm.fields.length ? initialForm.fields : DEFAULT_FIELDS
  )
  const [consentText, setConsentText] = useState(
    initialForm?.consentText ?? 'I agree to receive relevant updates and marketing communications.'
  )
  const [consentRequired, setConsentRequired] = useState(initialForm?.consentRequired !== false)
  const [submitAction, setSubmitAction] = useState(initialForm?.submitAction || 'MESSAGE')
  const [successMessage, setSuccessMessage] = useState(
    initialForm?.successMessage || 'Thank you! Our team will connect with you shortly.'
  )
  const [redirectUrl, setRedirectUrl] = useState(initialForm?.redirectUrl || '')
  const [groupName, setGroupName] = useState(initialForm?.groupName || 'Form Leads')
  const [tagsText, setTagsText] = useState(Array.isArray(initialForm?.tagsToApply) ? initialForm.tagsToApply.join(', ') : '')
  const [syncToCrm, setSyncToCrm] = useState(Boolean(initialForm?.syncToCrm))
  const [status, setStatus] = useState(initialForm?.status || 'PUBLISHED')

  const initTheme = initialForm?.theme || {}
  const [primaryColor, setPrimaryColor] = useState(initTheme.primaryColor || '#0f766e')
  const [buttonTextColor, setButtonTextColor] = useState(initTheme.buttonTextColor || '#ffffff')
  const [backgroundColor, setBackgroundColor] = useState(initTheme.backgroundColor || '#f8fafc')
  const [cardBackground, setCardBackground] = useState(initTheme.cardBackground || '#ffffff')
  const [borderRadius, setBorderRadius] = useState(Number(initTheme.borderRadius ?? 12))
  const [submitButtonText, setSubmitButtonText] = useState(initTheme.submitButtonText || 'Submit Inquiry')

  const addPresetField = (preset) => {
    const baseKey = preset.key
    let uniqueKey = baseKey
    let counter = 2
    while (fields.some((f) => f.key.toLowerCase() === uniqueKey.toLowerCase())) {
      uniqueKey = `${baseKey}_${counter}`
      counter++
    }
    setFields((prev) => [...prev, { ...preset, key: uniqueKey }])
  }

  const updateField = (idx, patch) => {
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)))
  }

  const moveField = (idx, dir) => {
    const target = idx + dir
    if (target < 0 || target >= fields.length) return
    setFields((prev) => {
      const next = [...prev]
      const [item] = next.splice(idx, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const removeField = (idx) => {
    setFields((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    if (!name.trim() || name.trim().length < 2) {
      setError('Internal form name must be at least 2 characters.')
      return
    }
    if (!fields.length) {
      setError('Add at least one field to your form.')
      return
    }
    setSaving(true)
    const payload = {
      name: name.trim(),
      ...(slug.trim() ? { slug: slug.trim() } : {}),
      title: title.trim(),
      description: description.trim(),
      fields,
      consentText: consentText.trim(),
      consentRequired,
      submitAction,
      successMessage: successMessage.trim(),
      redirectUrl: redirectUrl.trim(),
      groupName: groupName.trim() || 'Form Leads',
      tagsToApply: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
      syncToCrm,
      status,
      theme: {
        primaryColor,
        buttonBgColor: primaryColor,
        buttonTextColor,
        backgroundColor,
        cardBackground,
        borderRadius: Number(borderRadius) || 12,
        submitButtonText: submitButtonText.trim() || 'Submit Inquiry',
      },
    }

    try {
      if (isEditing) {
        await apiClient.patch(`/lead-forms/forms/${initialForm._id}`, payload)
        notify?.('Custom form updated successfully.')
      } else {
        await apiClient.post('/lead-forms/forms', payload)
        notify?.('Custom form created and published.')
      }
      await onSaved?.()
      onClose?.()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save custom form.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Custom Form Builder" className="gaxis-modal-overlay">
      <div className="gaxis-modal-dialog">
        {/* Header */}
        <div className="gaxis-modal-header">
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#0f766e', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              CUSTOM FORM DESIGNER
            </span>
            <h2 style={{ margin: '2px 0 0', fontSize: 18, color: '#0f172a' }}>
              {isEditing ? `Edit Form: ${initialForm.name}` : 'Build Custom Lead Form'}
            </h2>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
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
            Edit Design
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

        {/* Body */}
        <form onSubmit={handleSave} className="gaxis-builder-split" data-mobile-pane={mobilePane}>
          {/* Left Editor Panel */}
          <div className="gaxis-builder-editor">
            <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 10, flexWrap: 'wrap' }}>
              {[
                { id: 'fields', label: `Fields (${fields.length})`, icon: Plus },
                { id: 'theme', label: 'Theme & Design', icon: Palette },
                { id: 'behavior', label: 'Behavior, Tags & CRM', icon: Settings },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={sectionTab === id ? 'button button-primary' : 'button button-secondary'}
                  style={{ fontSize: 12.5 }}
                  onClick={() => setSectionTab(id)}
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

            {/* Quick Identity Row */}
            <div className="gaxis-2col-grid">
              <div>
                <label htmlFor="fb-name" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Internal Form Name *
                </label>
                <input
                  id="fb-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., SAP S/4HANA Demo Request"
                  required
                  style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>
              <div>
                <label htmlFor="fb-group" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                  Target Contact Group
                </label>
                <input
                  id="fb-group"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Form Leads"
                  style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                />
              </div>
            </div>

            {sectionTab === 'fields' && (
              <>
                <div style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 6 }}>CLICK TO ADD FIELD:</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {FIELD_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: 11.5, padding: '4px 9px' }}
                        onClick={() => addPresetField(p.field)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {fields.map((f, idx) => (
                    <div key={`${f.key}-${idx}`} style={{ padding: 12, borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 12.5, color: '#0f172a' }}>
                          #{idx + 1} {f.label || f.key} <span style={{ color: '#64748b', fontWeight: 500 }}>({f.type})</span>
                        </strong>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="icon-button" aria-label="Move field up" onClick={() => moveField(idx, -1)} disabled={idx === 0}>
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" className="icon-button" aria-label="Move field down" onClick={() => moveField(idx, 1)} disabled={idx === fields.length - 1}>
                            <ArrowDown size={13} />
                          </button>
                          <button type="button" className="icon-button" aria-label="Remove field" style={{ color: '#dc2626' }} onClick={() => removeField(idx)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                        <div>
                          <label style={{ fontSize: 11, color: '#475569', display: 'block' }}>Label</label>
                          <input
                            value={f.label}
                            onChange={(e) => updateField(idx, { label: e.target.value })}
                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: '#475569', display: 'block' }}>Field Key</label>
                          <input
                            value={f.key}
                            onChange={(e) => updateField(idx, { key: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_') })}
                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: '#475569', display: 'block' }}>Input Type</label>
                          <select
                            value={f.type}
                            onChange={(e) => updateField(idx, { type: e.target.value })}
                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                          >
                            {['text', 'email', 'tel', 'number', 'textarea', 'select', 'radio', 'checkbox', 'date', 'url', 'hidden'].map((tp) => (
                              <option key={tp} value={tp}>{tp}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: '#475569', display: 'block' }}>Column Width</label>
                          <select
                            value={f.width || 'full'}
                            onChange={(e) => updateField(idx, { width: e.target.value })}
                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                          >
                            <option value="full">Full Width (100%)</option>
                            <option value="half">Half Width (50%)</option>
                          </select>
                        </div>
                      </div>

                      <div className="gaxis-2col-grid">
                        <input
                          value={f.placeholder || ''}
                          placeholder="Placeholder text"
                          onChange={(e) => updateField(idx, { placeholder: e.target.value })}
                          style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                        <input
                          value={f.helpText || ''}
                          placeholder="Optional helper text"
                          onChange={(e) => updateField(idx, { helpText: e.target.value })}
                          style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                      </div>

                      {(f.type === 'select' || f.type === 'radio') && (
                        <div>
                          <label style={{ fontSize: 11, color: '#475569', display: 'block' }}>Options (comma-separated)</label>
                          <input
                            value={Array.isArray(f.options) ? f.options.join(', ') : ''}
                            onChange={(e) => updateField(idx, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })}
                            placeholder="Option 1, Option 2, Option 3"
                            style={{ width: '100%', padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input type="checkbox" checked={Boolean(f.required)} onChange={(e) => updateField(idx, { required: e.target.checked })} />
                          <span>Required field</span>
                        </label>
                        <select
                          aria-label="Contact property mapping"
                          value={f.mapTo || 'standard'}
                          onChange={(e) => updateField(idx, { mapTo: e.target.value })}
                          style={{ padding: '3px 6px', borderRadius: 5, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                        >
                          <option value="standard">Map: Standard Contact Field</option>
                          <option value="customField">Map: Contact Custom Field</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {sectionTab === 'theme' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label htmlFor="fb-title" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Public Form Heading</label>
                  <input id="fb-title" value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
                <div>
                  <label htmlFor="fb-desc" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Subheading / Description</label>
                  <textarea id="fb-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                  <div>
                    <label htmlFor="fb-btn-text" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Submit Button Text</label>
                    <input id="fb-btn-text" value={submitButtonText} onChange={(e) => setSubmitButtonText(e.target.value)} style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                  </div>
                  <div>
                    <label htmlFor="fb-primary" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Button & Accent Color</label>
                    <input id="fb-primary" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                    <label htmlFor="fb-btn-fg" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Button Text Color</label>
                    <input id="fb-btn-fg" type="color" value={buttonTextColor} onChange={(e) => setButtonTextColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                    <label htmlFor="fb-bg" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Page Background</label>
                    <input id="fb-bg" type="color" value={backgroundColor} onChange={(e) => setBackgroundColor(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                    <label htmlFor="fb-card-bg" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Form Card Background</label>
                    <input id="fb-card-bg" type="color" value={cardBackground} onChange={(e) => setCardBackground(e.target.value)} style={{ width: '100%', height: 34, borderRadius: 6, border: '1px solid #cbd5e1' }} />
                  </div>
                  <div>
                    <label htmlFor="fb-radius" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Corner Radius ({borderRadius}px)</label>
                    <input id="fb-radius" type="range" min={4} max={24} value={borderRadius} onChange={(e) => setBorderRadius(e.target.value)} style={{ width: '100%' }} />
                  </div>
                </div>
                <div>
                  <label htmlFor="fb-consent" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Marketing Consent Text</label>
                  <input id="fb-consent" value={consentText} onChange={(e) => setConsentText(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={consentRequired} onChange={(e) => setConsentRequired(e.target.checked)} />
                    <span>Require explicit consent check before submitting</span>
                  </label>
                </div>
              </div>
            )}

            {sectionTab === 'behavior' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="gaxis-2col-grid">
                  <div>
                    <label htmlFor="fb-slug" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Custom URL Slug</label>
                    <input id="fb-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="auto-generated-from-name" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                  </div>
                  <div>
                    <label htmlFor="fb-status" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Publish Status</label>
                    <select id="fb-status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}>
                      <option value="PUBLISHED">PUBLISHED (Live)</option>
                      <option value="DRAFT">DRAFT (Hidden)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="fb-tags" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Auto-Apply Contact Tags (comma-separated)</label>
                  <input id="fb-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="web-lead, sap-demo, high-intent" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>

                <div>
                  <label htmlFor="fb-action" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Post-Submit Action</label>
                  <select id="fb-action" value={submitAction} onChange={(e) => setSubmitAction(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}>
                    <option value="MESSAGE">Display Thank-You Message</option>
                    <option value="REDIRECT">Redirect to Thank-You URL</option>
                  </select>
                </div>

                {submitAction === 'REDIRECT' ? (
                  <div>
                    <label htmlFor="fb-redirect" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Thank-You Redirect URL (https:// or /path)</label>
                    <input id="fb-redirect" value={redirectUrl} onChange={(e) => setRedirectUrl(e.target.value)} placeholder="https://gitakshmi.com/thank-you" style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="fb-success" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Thank-You Message</label>
                    <textarea id="fb-success" rows={2} value={successMessage} onChange={(e) => setSuccessMessage(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }} />
                  </div>
                )}

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 13, cursor: 'pointer' }}>
                  <input type="checkbox" checked={syncToCrm} onChange={(e) => setSyncToCrm(e.target.checked)} />
                  <span>Automatically create Lead &amp; sync new submissions to <strong>CRM_Business</strong></span>
                </label>
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
              <button type="submit" className="button button-primary" disabled={saving}>
                <Save size={14} /> {saving ? 'Saving Form…' : isEditing ? 'Save Changes' : 'Create & Publish Form'}
              </button>
            </div>
          </div>

          {/* Right Live Preview Panel */}
          <div className="gaxis-builder-preview" style={{ background: backgroundColor }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff', padding: '8px 12px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Eye size={14} /> Live Form Preview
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
                width: previewMode === 'mobile' ? 'min(350px, 100%)' : '100%',
                maxWidth: 560,
                margin: '6px auto',
                background: cardBackground,
                borderRadius: Number(borderRadius) || 12,
                border: '1px solid #e2e8f0',
                padding: 20,
                boxSizing: 'border-box',
                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
              }}
            >
              {title && <h3 style={{ margin: '0 0 6px', fontSize: 18, color: '#0f172a' }}>{title}</h3>}
              {description && <p style={{ margin: '0 0 14px', fontSize: 13, color: '#475569' }}>{description}</p>}

              <div style={{ display: 'grid', gridTemplateColumns: previewMode === 'mobile' ? '1fr' : '1fr 1fr', gap: 12 }}>
                {fields.map((f, i) => {
                  if (f.type === 'hidden') {
                    return (
                      <div key={i} style={{ gridColumn: '1 / -1', fontSize: 11, color: '#64748b', background: '#f1f5f9', padding: '4px 8px', borderRadius: 4 }}>
                        Hidden field: <code>{f.key}</code>
                      </div>
                    )
                  }
                  const span = previewMode === 'mobile' || f.width !== 'half' ? '1 / -1' : 'auto'
                  return (
                    <div key={i} style={{ gridColumn: span }}>
                      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#1e293b', marginBottom: 4 }}>
                        {f.label}{f.required ? <span style={{ color: '#dc2626' }}> *</span> : ''}
                      </span>
                      {f.type === 'textarea' ? (
                        <textarea rows={2} readOnly placeholder={f.placeholder} style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                      ) : f.type === 'select' ? (
                        <select disabled style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}>
                          <option>{f.placeholder || 'Select...'}</option>
                          {(f.options || []).map((o, oi) => <option key={oi}>{o}</option>)}
                        </select>
                      ) : f.type === 'radio' ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                          {(f.options?.length ? f.options : ['Option A', 'Option B']).map((o, oi) => (
                            <label key={oi} style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <input type="radio" disabled /> {o}
                            </label>
                          ))}
                        </div>
                      ) : f.type === 'checkbox' ? (
                        <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <input type="checkbox" disabled /> {f.placeholder || 'Yes'}
                        </label>
                      ) : (
                        <input type={f.type} readOnly placeholder={f.placeholder} style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
                      )}
                      {f.helpText && <small style={{ color: '#64748b', fontSize: 11 }}>{f.helpText}</small>}
                    </div>
                  )
                })}

                {consentText && (
                  <div style={{ gridColumn: '1 / -1', fontSize: 11.5, color: '#475569', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <input type="checkbox" disabled style={{ marginTop: 2 }} />
                    <span>{consentText}</span>
                  </div>
                )}

                <div style={{ gridColumn: '1 / -1' }}>
                  <button
                    type="button"
                    style={{
                      width: '100%',
                      background: primaryColor,
                      color: buttonTextColor,
                      border: 'none',
                      padding: '10px 14px',
                      borderRadius: 8,
                      fontWeight: 700,
                      fontSize: 13.5,
                    }}
                  >
                    {submitButtonText || 'Submit Inquiry'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
