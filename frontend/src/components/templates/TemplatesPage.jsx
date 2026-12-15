import { useEffect, useRef, useState } from 'react'
import {
  Check, CheckCircle2, ChevronRight, Clock3, Code2, Edit2, ExternalLink,
  Eye, FileText, Globe, Layout, Mail, MessageCircle, Palette, Plus,
  RefreshCw, Search, Send, Share2, Smartphone, Sparkles, Trash2, Users, X, ArrowLeft,
  Copy, Layers, SmartphoneCharging, AlertCircle,
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import apiClient from '../../api/client'
import LoadingSkeleton from '../LoadingSkeleton.jsx'
import RichEmailEditor from '../editor/RichEmailEditor.jsx'
import UnlayerEmailBuilder from '../editor/UnlayerEmailBuilder.jsx'
import OutsourcedHtmlStudio from './OutsourcedHtmlStudio.jsx'

export default function TemplatesPage({ notify }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeNavTab = searchParams.get('tab') || 'All Templates'

  // Sub-tab for Template Library view
  const [librarySubTab, setLibrarySubTab] = useState('email_starter') // 'email_starter' | 'whatsapp_cloud'
  // Channel filter for All Templates view
  const [channelFilter, setChannelFilter] = useState('ALL') // 'ALL' | 'WA_BROADCAST' | 'WA_TEMPLATE' | 'EMAIL_TEMPLATE' | 'BOTH_TEMPLATE'

  // Creation Mode Channel / Scope
  const [templateScope, setTemplateScope] = useState('EMAIL') // 'EMAIL' | 'WHATSAPP' | 'BOTH'
  const [createChannel, setCreateChannel] = useState('WHATSAPP') // 'WHATSAPP' | 'EMAIL'

  // --- Email Templates State ---
  const [emailTemplates, setEmailTemplates] = useState([])
  const [emailLoading, setEmailLoading] = useState(true)
  const [emailCategory, setEmailCategory] = useState('All')
  const [emailSearch, setEmailSearch] = useState('')
  const [previewTemplate, setPreviewTemplate] = useState(null)
  const [previewViewMode, setPreviewViewMode] = useState('desktop') // 'desktop' | 'mobile' | 'dark' | 'plain' | 'source' | 'lint' | 'versions'
  const [lintReport, setLintReport] = useState(null)
  const [tmplVersions, setTmplVersions] = useState([])
  const [previewWaTemplate, setPreviewWaTemplate] = useState(null)
  const [shareModalTemplate, setShareModalTemplate] = useState(null)
  const [shareUrl, setShareUrl] = useState('')
  const [shareLoading, setShareLoading] = useState(false)
  const [shareCopied, setShareCopied] = useState('')

  // New Email Template Form State
  const [editingId, setEditingId] = useState(null)
  const [tmplName, setTmplName] = useState('')
  const [tmplCategory, setTmplCategory] = useState('MARKETING')
  const [tmplSubject, setTmplSubject] = useState('')
  const [tmplPreview, setTmplPreview] = useState('')
  const [tmplHtml, setTmplHtml] = useState('')
  const [tmplDesignJson, setTmplDesignJson] = useState(null)
  const [tmplWaBody, setTmplWaBody] = useState('')
  const [tmplWaHeader, setTmplWaHeader] = useState('')
  const [builderMode, setBuilderMode] = useState('unlayer') // 'unlayer' | 'quick'
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [formError, setFormError] = useState('')
  const unlayerRef = useRef(null)

  // --- WhatsApp Template Creator Form State ---
  const [waTmplName, setWaTmplName] = useState('')
  const [waTmplCategory, setWaTmplCategory] = useState('MARKETING')
  const [waTmplLanguage, setWaTmplLanguage] = useState('en')
  const [waTmplHeader, setWaTmplHeader] = useState('')
  const [waTmplBody, setWaTmplBody] = useState('')
  const [waTmplFooter, setWaTmplFooter] = useState('')
  const [waTmplButtons, setWaTmplButtons] = useState([])
  const [savingWaTemplate, setSavingWaTemplate] = useState(false)
  const [waFormError, setWaFormError] = useState('')
  const [isCreatingWaTemplate, setIsCreatingWaTemplate] = useState(false)
  const [editingWaId, setEditingWaId] = useState(null)

  // --- WhatsApp Templates State ---
  const [waTemplates, setWaTemplates] = useState([])
  const [waLoading, setWaLoading] = useState(true)
  const [waSyncing, setWaSyncing] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [selectedWaTemplate, setSelectedWaTemplate] = useState(null)
  const [waSearch, setWaSearch] = useState('')
  const [waCategory, setWaCategory] = useState('All')
  const [customFieldKeys, setCustomFieldKeys] = useState([])

  const loadCustomFieldKeys = async () => {
    try {
      const res = await apiClient.get('/contacts/custom-field-keys')
      setCustomFieldKeys(res.data?.data?.keys || [])
    } catch {
      setCustomFieldKeys([])
    }
  }

  const dynamicMergeTags = customFieldKeys

  // 1. Fetch Email Templates
  const loadEmailTemplates = async () => {
    setEmailLoading(true)
    try {
      const res = await apiClient.get('/email-templates')
      setEmailTemplates(res.data.data?.templates || [])
    } catch (err) {
      console.error('Failed to load email templates:', err)
    } finally {
      setEmailLoading(false)
    }
  }

  // 2. Fetch WhatsApp Templates
  const loadWaTemplates = async () => {
    setWaLoading(true)
    try {
      const res = await apiClient.get('/whatsapp-templates')
      const tmpls = res.data.data?.templates || []
      setWaTemplates(tmpls)
      if (tmpls.length > 0 && !selectedWaTemplate) {
        setSelectedWaTemplate(tmpls[0])
      }
    } catch (err) {
      console.error('Failed to load whatsapp templates:', err)
    } finally {
      setWaLoading(false)
    }
  }

  useEffect(() => {
    loadEmailTemplates()
    loadWaTemplates()
    loadCustomFieldKeys()
  }, [])

  useEffect(() => {
    const tmplName = searchParams.get('template')
    if (tmplName && waTemplates.length > 0) {
      const found = waTemplates.find((t) => t.name === tmplName || t._id === tmplName)
      if (found) setSelectedWaTemplate(found)
    }
    if (searchParams.get('create') === 'true') {
      setIsCreatingWaTemplate(true)
    }
  }, [searchParams, waTemplates])

  // Sync WhatsApp Templates from Meta
  const handleSyncMeta = async () => {
    setWaSyncing(true)
    try {
      const res = await apiClient.post('/whatsapp-templates/sync')
      const updated = res.data.data?.templates || []
      setWaTemplates(updated)
      if (updated.length > 0) setSelectedWaTemplate(updated[0])
      if (notify) notify('WhatsApp templates synced successfully!')
    } catch (err) {
      alert('Meta Sync failed: ' + (err.response?.data?.message || err.message))
    } finally {
      setWaSyncing(false)
    }
  }

  // Save or Update Custom Email Template
  const handleSaveEmailTemplate = async (e) => {
    e.preventDefault()
    setFormError('')
    setSavingTemplate(true)

    let finalHtml = tmplHtml
    let finalDesign = tmplDesignJson

    if (builderMode === 'unlayer' && unlayerRef.current) {
      try {
        const exported = await unlayerRef.current.exportData()
        finalHtml = exported.htmlContent || tmplHtml
        finalDesign = exported.designJson || tmplDesignJson
      } catch (err) {
        console.warn('Could not export Unlayer design, falling back to html:', err)
      }
    }

    if (finalHtml) {
      const encodedTmplName = encodeURIComponent((tmplName || 'Enterprise Inquiry').trim())
      finalHtml = finalHtml
        .replace(/%7B%7B\s*templateName\s*%7D%7D/gi, encodedTmplName)
        .replace(/\{\{\s*templateName\s*\}\}/gi, encodedTmplName)
    }

    if (!finalHtml || !finalHtml.trim()) {
      setFormError('Please add some content to your email design.')
      setSavingTemplate(false)
      return
    }

    // For WhatsApp or Both templates, auto-extract plain text from design if companion WhatsApp body is empty
    let companionWaBody = tmplWaBody && tmplWaBody.trim() ? tmplWaBody.trim() : ''
    if ((templateScope === 'WHATSAPP' || templateScope === 'BOTH') && !companionWaBody) {
      const cleanedHtml = String(finalHtml || '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<head[\s\S]*?<\/head>/gi, '')
      const tempEl = document.createElement('div')
      tempEl.innerHTML = cleanedHtml
      tempEl.querySelectorAll('style, script, head, title, meta, link').forEach((el) => el.remove())
      tempEl.querySelectorAll('a[href]').forEach((a) => {
        const href = a.getAttribute('href') || ''
        const text = (a.innerText || a.textContent || '').trim()
        if (/^(?:https?:\/\/|\{\{\s*(?:appUrl|baseUrl|domain)\s*\}\})/i.test(href) && text && !text.includes(href)) {
          a.textContent = `🔗 ${text}: ${href}`
        }
      })
      const plain = (tempEl.innerText || tempEl.textContent || '').replace(/\n\s*\n\s*\n/g, '\n\n').trim()
      companionWaBody = tmplSubject ? `*${tmplSubject}*\n\n${plain}` : plain
    }

    const payload = {
      name: tmplName,
      category: tmplCategory,
      channelScope: templateScope,
      subject: tmplSubject || (templateScope === 'WHATSAPP' ? tmplName : ''),
      previewText: tmplPreview,
      htmlContent: finalHtml,
      designJson: finalDesign,
      isOmnichannel: templateScope === 'BOTH' || Boolean(companionWaBody),
      whatsappContent: (templateScope === 'WHATSAPP' || templateScope === 'BOTH' || companionWaBody)
        ? {
            header: tmplWaHeader.trim(),
            body: companionWaBody,
            footer: 'Reply STOP to opt out',
          }
        : undefined,
    }

    try {
      if (editingId) {
        await apiClient.put(`/email-templates/${editingId}`, payload)
        if (notify) notify('Template updated successfully.')
      } else {
        await apiClient.post('/email-templates', payload)
        if (notify) notify('Email template created successfully.')
      }
      resetForm()
      await loadEmailTemplates()
      setSearchParams({ tab: 'All Templates' })
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save template.')
    } finally {
      setSavingTemplate(false)
    }
  }

  const handleAutoGenerateWhatsAppFromEmail = () => {
    let text = tmplSubject ? `*${tmplSubject}*\n\n` : ''
    let body = tmplHtml || ''
    body = body.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    body = body.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    body = body.replace(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/gi, '*$1*\n')
    body = body.replace(/<\/p>/gi, '\n\n')
    body = body.replace(/<br\s*\/?>/gi, '\n')
    body = body.replace(/<li[^>]*>(.*?)<\/li>/gi, '• $1\n')
    body = body.replace(/<[^>]+>/g, '')
    body = body.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    body = body.replace(/\n{3,}/g, '\n\n').trim()
    text += body
    if (!text.trim()) {
      text = tmplSubject ? `*${tmplSubject}*\n\nHello {{name}}, welcome to Gitakshmi!` : 'Hello {{name}}, check out our latest update!'
    }
    setTmplWaBody(text)
    if (notify) notify('Generated WhatsApp formatted companion text from email!')
  }

  const handleDeleteEmailTemplate = async (id, e) => {
    e?.stopPropagation()
    if (!window.confirm('Are you sure you want to delete this email template?')) return
    try {
      await apiClient.delete(`/email-templates/${id}`)
      setEmailTemplates((prev) => prev.filter((t) => t._id !== id))
      if (notify) notify('Template deleted.')
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to delete template.'
      if (notify) notify(msg, 'error')
      else setFormError(msg)
    }
  }

  const handleDuplicateTemplate = async (t, e) => {
    e?.stopPropagation()
    try {
      const res = await apiClient.post(`/email-templates/${t._id}/duplicate`)
      if (res.data?.data?.template) {
        setEmailTemplates((prev) => [res.data.data.template, ...prev])
      }
      if (notify) notify(`Duplicated "${t.name}".`)
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to duplicate template.'
      if (notify) notify(msg, 'error')
      else setFormError(msg)
    }
  }

  const openTemplatePreview = async (t, initialTab = 'desktop') => {
    setPreviewTemplate(t)
    setPreviewViewMode(initialTab)
    setLintReport(null)
    setTmplVersions([])
    Promise.all([
      apiClient.post('/email-templates/lint', { subject: t.subject, previewText: t.previewText, htmlContent: t.htmlContent }).catch(() => null),
      apiClient.get(`/email-templates/${t._id}/versions`).catch(() => null),
    ]).then(([lintRes, verRes]) => {
      if (lintRes?.data?.data) setLintReport(lintRes.data.data)
      if (verRes?.data?.data?.versions) setTmplVersions(verRes.data.data.versions)
    })
  }

  const handleDeleteWaTemplate = async (id, e) => {
    e?.stopPropagation()
    if (!window.confirm('Are you sure you want to delete this WhatsApp broadcast template?')) return
    try {
      await apiClient.delete(`/whatsapp-templates/${id}`)
      setWaTemplates((prev) => prev.filter((t) => t._id !== id))
      if (notify) notify('WhatsApp broadcast template deleted.')
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete WhatsApp template.')
    }
  }

  const handleSaveWhatsAppTemplate = async (e) => {
    e.preventDefault()
    setWaFormError('')

    if (!waTmplName.trim() || waTmplName.trim().length < 2) {
      setWaFormError('Template name must be at least 2 characters.')
      return
    }
    if (!waTmplBody.trim()) {
      setWaFormError('Message body text is required.')
      return
    }

    setSavingWaTemplate(true)
    try {
      const payload = {
        name: waTmplName.trim(),
        category: waTmplCategory,
        language: waTmplLanguage,
        headerText: waTmplHeader.trim(),
        bodyText: waTmplBody.trim(),
        footerText: waTmplFooter.trim(),
        buttons: waTmplButtons.filter((b) => b && b.text && b.text.trim()),
      }
      const res = editingWaId
        ? await apiClient.put(`/whatsapp-templates/${editingWaId}`, payload)
        : await apiClient.post('/whatsapp-templates', payload)
      const savedTemplate = res.data.data?.template
      if (notify) {
        notify(`✅ WhatsApp template "${savedTemplate?.name}" ${editingWaId ? 'updated' : 'created'} successfully!`)
      }
      resetForm()
      await loadWaTemplates()
      setIsCreatingWaTemplate(false)
      if (savedTemplate) {
        setSelectedWaTemplate(savedTemplate)
        setSearchParams({ tab: 'WhatsApp Broadcast', template: savedTemplate.name })
      } else {
        setSearchParams({ tab: 'WhatsApp Broadcast' })
      }
    } catch (err) {
      setWaFormError(err.response?.data?.message || `Failed to ${editingWaId ? 'update' : 'create'} WhatsApp template.`)
    } finally {
      setSavingWaTemplate(false)
    }
  }

  const handleEditWaTemplate = (tmpl, e) => {
    e?.stopPropagation()
    const comps = Array.isArray(tmpl.components) ? tmpl.components : []
    const headerComp = comps.find((c) => c.type === 'HEADER')
    const bodyComp = comps.find((c) => c.type === 'BODY')
    const footerComp = comps.find((c) => c.type === 'FOOTER')
    const buttonsComp = comps.find((c) => c.type === 'BUTTONS')

    setEditingWaId(tmpl._id)
    setWaFormError('')
    setWaTmplName(tmpl.name || '')
    setWaTmplCategory(tmpl.category || 'MARKETING')
    setWaTmplLanguage(tmpl.language || 'en')
    setWaTmplHeader(headerComp?.text || '')
    setWaTmplBody(bodyComp?.text || '')
    setWaTmplFooter(footerComp?.text || '')
    setWaTmplButtons(
      Array.isArray(buttonsComp?.buttons)
        ? buttonsComp.buttons.map((b) => ({
            type: b.type || 'QUICK_REPLY',
            text: b.text || '',
            url: b.url || '',
            phone_number: b.phone_number || '',
          }))
        : []
    )
    setIsCreatingWaTemplate(true)
    setSearchParams({ tab: 'WhatsApp Broadcast' })
  }

  const handleEditClick = (tmpl, e) => {
    e?.stopPropagation()
    setCreateChannel('EMAIL')
    setEditingId(tmpl._id)
    setTemplateScope(tmpl.channelScope || (tmpl.isOmnichannel ? 'BOTH' : 'EMAIL'))
    setTmplName(tmpl.name)
    setTmplCategory(tmpl.category)
    setTmplSubject(tmpl.subject)
    setTmplPreview(tmpl.previewText || '')
    setTmplHtml(tmpl.htmlContent)
    setTmplDesignJson(tmpl.designJson || null)
    setTmplWaBody(tmpl.whatsappContent?.body || '')
    setTmplWaHeader(tmpl.whatsappContent?.header || '')
    setBuilderMode(tmpl.designJson ? 'unlayer' : (/<!doctype|<html|<style\b|<table\b/i.test(tmpl.htmlContent || '') ? 'raw' : 'quick'))
    setSearchParams({ tab: 'Create template' })
  }

  const handleUseStarterTemplate = (tmpl, e) => {
    e?.stopPropagation()
    setCreateChannel('EMAIL')
    setEditingId(null)
    setTemplateScope('EMAIL')
    setTmplName(`${tmpl.name} (Custom)`)
    setTmplCategory(tmpl.category)
    setTmplSubject(tmpl.subject)
    setTmplPreview(tmpl.previewText || '')
    setTmplHtml(tmpl.htmlContent)
    setTmplDesignJson(tmpl.designJson || null)
    setTmplWaBody(tmpl.whatsappContent?.body || '')
    setTmplWaHeader(tmpl.whatsappContent?.header || '')
    setBuilderMode(tmpl.designJson ? 'unlayer' : (/<!doctype|<html|<style\b|<table\b/i.test(tmpl.htmlContent || '') ? 'raw' : 'quick'))
    setSearchParams({ tab: 'Create template' })
  }

  const resetForm = () => {
    setEditingId(null)
    setEditingWaId(null)
    setTemplateScope('EMAIL')
    setTmplName('')
    setTmplCategory('MARKETING')
    setTmplSubject('')
    setTmplPreview('')
    setTmplHtml('')
    setTmplDesignJson(null)
    setTmplWaBody('')
    setTmplWaHeader('')
    setBuilderMode('unlayer')
    setFormError('')
    setWaFormError('')
    setWaTmplName('')
    setWaTmplCategory('MARKETING')
    setWaTmplLanguage('en')
    setWaTmplHeader('')
    setWaTmplBody('')
    setWaTmplFooter('')
    setWaTmplButtons([])
    setWaFormError('')
  }

  const insertVariable = (tag) => {
    const token = `{{${tag}}}`
    if (builderMode === 'quick') {
      setTmplHtml((prev) => `${prev ? prev + ' ' : ''}${token}`)
    }
    navigator.clipboard?.writeText(token).catch(() => {})
    if (notify) notify(`Copied ${token} — paste (Ctrl+V) anywhere in the editor or Subject!`)
  }

  // Filter Email Templates
  const filteredEmailTemplates = emailTemplates.filter((t) => {
    const matchCat = emailCategory === 'All' || t.category === emailCategory.toUpperCase()
    const matchSearch =
      (t.name || '').toLowerCase().includes(emailSearch.toLowerCase()) ||
      (t.subject || '').toLowerCase().includes(emailSearch.toLowerCase())
    return matchCat && matchSearch
  })

  // Starter Prebuilt Layouts
  const starterEmailTemplates = emailTemplates.filter((t) => t.isPrebuilt)

  // Filter WhatsApp Templates
  const filteredWaTemplates = waTemplates.filter((t) => {
    const matchCat = waCategory === 'All' || t.category === waCategory.toUpperCase()
    const matchSearch = (t.name || '').toLowerCase().includes(waSearch.toLowerCase())
    return matchCat && matchSearch
  })

  // WhatsApp Component Extractors
  const waHeader = selectedWaTemplate?.components?.find((c) => c.type === 'HEADER')
  const waBody = selectedWaTemplate?.components?.find((c) => c.type === 'BODY')
  const waFooter = selectedWaTemplate?.components?.find((c) => c.type === 'FOOTER')
  const waButtons = selectedWaTemplate?.components?.find((c) => c.type === 'BUTTONS')

  const totalTemplatesCount = emailTemplates.length + waTemplates.length
  const approvedWaCount = waTemplates.filter((t) => t.status === 'APPROVED').length

  // All custom studio templates by channel for tab counts
  const allCustomEmailTemplates = emailTemplates.filter(
    (t) => t.channelScope === 'EMAIL' || (!t.channelScope && !t.isOmnichannel)
  )
  const allCustomWaTemplates = emailTemplates.filter(
    (t) => t.channelScope === 'WHATSAPP'
  )
  const allBothTemplates = emailTemplates.filter(
    (t) => t.channelScope === 'BOTH' || (!t.channelScope && t.isOmnichannel)
  )

  // Filtered custom studio templates for grid display
  const customEmailTemplates = filteredEmailTemplates.filter(
    (t) => t.channelScope === 'EMAIL' || (!t.channelScope && !t.isOmnichannel)
  )
  const customWaTemplates = filteredEmailTemplates.filter(
    (t) => t.channelScope === 'WHATSAPP'
  )
  const bothTemplates = filteredEmailTemplates.filter(
    (t) => t.channelScope === 'BOTH' || (!t.channelScope && t.isOmnichannel)
  )
  const waBroadcastTemplates = filteredWaTemplates

  const handleShareTemplate = async (tmpl, e) => {
    e?.stopPropagation()
    setShareModalTemplate(tmpl)
    setShareUrl('')
    setShareCopied('')
    setShareLoading(true)
    try {
      const res = await apiClient.post(`/email-templates/${tmpl._id}/share`)
      const returnedUrl = res.data?.data?.shareUrl || ''
      const resolvedUrl = returnedUrl.startsWith('http')
        ? returnedUrl
        : `${window.location.origin}${returnedUrl.startsWith('/') ? '' : '/'}${returnedUrl}`
      setShareUrl(resolvedUrl)
    } catch (err) {
      if (notify) notify(err.response?.data?.message || 'Failed to generate share link.')
    } finally {
      setShareLoading(false)
    }
  }

  const handleCopyShareText = async (text, kind) => {
    try {
      await navigator.clipboard.writeText(text)
      setShareCopied(kind)
      setTimeout(() => setShareCopied(''), 2000)
      if (notify) notify(kind === 'link' ? 'Share link copied.' : 'Template content copied.')
    } catch (_) {
      if (notify) notify('Could not copy to clipboard.')
    }
  }

  const renderCustomTemplateCard = (t) => (
    <article className="email-template-card" key={t._id}>
      <div className="email-card-top">
        <span className={`template-badge category-${(t.category || 'marketing').toLowerCase()}`}>
          {t.category}
        </span>
        {t.channelScope === 'WHATSAPP' && (
          <span style={{ fontSize: 10, background: '#dcfce7', color: '#166534', border: '1px solid #bbf7d0', padding: '2px 7px', borderRadius: 6, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            💬 WhatsApp Template
          </span>
        )}
        {(t.channelScope === 'EMAIL' || (!t.channelScope && !t.isOmnichannel)) && (
          <span style={{ fontSize: 10, background: '#dbeafe', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '2px 7px', borderRadius: 6, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            ✉️ Email Template
          </span>
        )}
        {(t.channelScope === 'BOTH' || (!t.channelScope && t.isOmnichannel)) && (
          <span style={{ fontSize: 10, background: '#f3e8ff', color: '#7e22ce', border: '1px solid #e9d5ff', padding: '2px 7px', borderRadius: 6, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            🌐 Both Template
          </span>
        )}
      </div>

      <h3>{t.name}</h3>
      <p className="email-subject-line">
        <strong>Subject:</strong> {t.subject}
      </p>

      <div className="email-variable-tags">
        {t.variables && t.variables.map((v) => (
          <span key={v} className="var-tag">
            {`{{${v}}}`}
          </span>
        ))}
      </div>

      <div className="email-card-footer">
        <button
          type="button"
          className="btn-preview"
          onClick={() => openTemplatePreview(t, 'desktop')}
        >
          <Eye size={14} /> Preview
        </button>

        <div className="email-card-actions">
          <button
            type="button"
            className="btn-icon"
            title="Duplicate Template"
            onClick={(e) => handleDuplicateTemplate(t, e)}
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            className="btn-icon"
            title="Share Template"
            onClick={(e) => handleShareTemplate(t, e)}
          >
            <Share2 size={14} />
          </button>
          <button
            type="button"
            className="btn-icon"
            title="Edit Template"
            onClick={(e) => handleEditClick(t, e)}
          >
            <Edit2 size={14} />
          </button>
          <button
            type="button"
            className="btn-icon delete"
            title="Delete Template"
            onClick={(e) => handleDeleteEmailTemplate(t._id, e)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </article>
  )

  return (
    <>
      <div className="template-hub-page">
        {/* ========================================================================= */}
        {/* 1. VIEW: ALL TEMPLATES (?tab=All Templates or default)                    */}
        {/* ========================================================================= */}
        {(activeNavTab === 'All Templates' || !['Template Library', 'Create template', 'WhatsApp Broadcast'].includes(activeNavTab)) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>All Templates</h1>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                  onClick={async () => {
                    setRefreshing(true)
                    try {
                      await Promise.all([loadEmailTemplates(), loadWaTemplates()])
                      if (notify) notify('Templates list refreshed.')
                    } catch (err) {
                      console.error('Failed to refresh templates:', err)
                    } finally {
                      setRefreshing(false)
                    }
                  }}
                  disabled={refreshing}
                >
                  <RefreshCw size={15} className={refreshing ? 'spinning' : ''} />
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="panel" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                {/* 5 Channel Switcher Pills */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`channel-filter-tab ${channelFilter === 'ALL' ? 'active' : ''}`}
                    onClick={() => setChannelFilter('ALL')}
                  >
                    All ({totalTemplatesCount})
                  </button>
                  <button
                    type="button"
                    className={`channel-filter-tab ${channelFilter === 'WA_BROADCAST' ? 'active' : ''}`}
                    onClick={() => setChannelFilter('WA_BROADCAST')}
                  >
                    <Smartphone size={14} /> WhatsApp Broadcast ({waTemplates.length})
                  </button>
                  <button
                    type="button"
                    className={`channel-filter-tab ${channelFilter === 'WA_TEMPLATE' ? 'active' : ''}`}
                    onClick={() => setChannelFilter('WA_TEMPLATE')}
                  >
                    <MessageCircle size={14} /> WhatsApp Template ({allCustomWaTemplates.length})
                  </button>
                  <button
                    type="button"
                    className={`channel-filter-tab ${channelFilter === 'EMAIL_TEMPLATE' ? 'active' : ''}`}
                    onClick={() => setChannelFilter('EMAIL_TEMPLATE')}
                  >
                    <Mail size={14} /> Email Template ({allCustomEmailTemplates.length})
                  </button>
                  <button
                    type="button"
                    className={`channel-filter-tab ${channelFilter === 'BOTH_TEMPLATE' ? 'active' : ''}`}
                    onClick={() => setChannelFilter('BOTH_TEMPLATE')}
                  >
                    <Globe size={14} /> Both Template ({allBothTemplates.length})
                  </button>
                </div>

                {/* Search */}
                <label className="table-search" style={{ minWidth: 'min(260px, 100%)', flex: '1 1 auto' }}>
                  <Search size={15} />
                  <input
                    placeholder="Search templates or subjects..."
                    value={emailSearch}
                    onChange={(e) => {
                      setEmailSearch(e.target.value)
                      setWaSearch(e.target.value)
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Template Grid */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* 1. All Mode: Custom Templates */}
              {channelFilter === 'ALL' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Layout size={18} color="#2563eb" />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                      Custom Message Templates ({filteredEmailTemplates.length})
                    </h2>
                  </div>

                  {emailLoading ? (
                    <LoadingSkeleton variant="cards" label="Loading templates" />
                  ) : filteredEmailTemplates.length > 0 ? (
                    <div className="email-template-grid">
                      {filteredEmailTemplates.map(renderCustomTemplateCard)}
                    </div>
                  ) : (
                    <div className="panel" style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                      <p style={{ margin: 0, fontSize: 14 }}>No custom templates found matching your filters.</p>
                    </div>
                  )}
                </div>
              )}

              {/* 2. WhatsApp Template Filter */}
              {channelFilter === 'WA_TEMPLATE' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <MessageCircle size={18} color="#16a34a" />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                      WhatsApp Templates ({customWaTemplates.length})
                    </h2>
                  </div>

                  {emailLoading ? (
                    <LoadingSkeleton variant="cards" label="Loading WhatsApp templates" />
                  ) : customWaTemplates.length > 0 ? (
                    <div className="email-template-grid">
                      {customWaTemplates.map(renderCustomTemplateCard)}
                    </div>
                  ) : (
                    <div className="panel" style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                      <p style={{ margin: 0, fontSize: 14 }}>No WhatsApp templates found. Create one by choosing "WhatsApp Template" in the builder.</p>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Email Template Filter */}
              {channelFilter === 'EMAIL_TEMPLATE' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Mail size={18} color="#2563eb" />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                      Email Templates ({customEmailTemplates.length})
                    </h2>
                  </div>

                  {emailLoading ? (
                    <LoadingSkeleton variant="cards" label="Loading Email templates" />
                  ) : customEmailTemplates.length > 0 ? (
                    <div className="email-template-grid">
                      {customEmailTemplates.map(renderCustomTemplateCard)}
                    </div>
                  ) : (
                    <div className="panel" style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                      <p style={{ margin: 0, fontSize: 14 }}>No email templates found.</p>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Both Template Filter */}
              {channelFilter === 'BOTH_TEMPLATE' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Globe size={18} color="#7c3aed" />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                      Both (Email & WhatsApp) Templates ({bothTemplates.length})
                    </h2>
                  </div>

                  {emailLoading ? (
                    <LoadingSkeleton variant="cards" label="Loading Both templates" />
                  ) : bothTemplates.length > 0 ? (
                    <div className="email-template-grid">
                      {bothTemplates.map(renderCustomTemplateCard)}
                    </div>
                  ) : (
                    <div className="panel" style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                      <p style={{ margin: 0, fontSize: 14 }}>No omnichannel (Both) templates found.</p>
                    </div>
                  )}
                </div>
              )}

              {/* 5. WhatsApp Broadcast Section (Meta Cloud API) */}
              {(channelFilter === 'ALL' || channelFilter === 'WA_BROADCAST') && (
                <div style={{ marginTop: channelFilter === 'ALL' ? 14 : 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Smartphone size={18} color="#16a34a" />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                      WhatsApp Broadcast Templates ({filteredWaTemplates.length})
                    </h2>
                  </div>

                  {waLoading ? (
                    <LoadingSkeleton variant="table" label="Loading Meta templates" />
                  ) : filteredWaTemplates.length > 0 ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 14 }}>
                      {filteredWaTemplates.map((t) => (
                        <div
                          key={t._id}
                          className="panel"
                          style={{
                            padding: '16px 18px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 12,
                            borderRadius: 10,
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                              <strong style={{ fontSize: 15, color: '#0f172a' }}>{t.name}</strong>
                              <span className={`status-pill ${(t.status || 'approved').toLowerCase()}`}>
                                {t.status}
                              </span>
                            </div>

                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12, color: '#64748b' }}>
                              <span>Language: <b>{t.language}</b></span>
                              <span>&bull;</span>
                              <span>Category: <b>{t.category}</b></span>
                              <span>&bull;</span>
                              <span>Variables: <b>{t.variableCount || 0}</b></span>
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                            <button
                              type="button"
                              className="btn-preview"
                              onClick={() => setPreviewWaTemplate(t)}
                            >
                              <Eye size={14} /> Preview
                            </button>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <button
                                type="button"
                                className="button button-secondary"
                                title="Edit WhatsApp template"
                                style={{ padding: '6px 8px', display: 'inline-flex', alignItems: 'center' }}
                                onClick={(e) => handleEditWaTemplate(t, e)}
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                title="Delete WhatsApp template"
                                style={{ color: '#ef4444', padding: '6px 8px', borderColor: '#fecaca', display: 'inline-flex', alignItems: 'center' }}
                                onClick={(e) => handleDeleteWaTemplate(t._id, e)}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="panel" style={{ padding: '30px 20px', textAlign: 'center', color: '#64748b' }}>
                      <p style={{ margin: 0, fontSize: 14 }}>No WhatsApp broadcast templates found. Click "Sync from Meta" to fetch templates.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 2. VIEW: TEMPLATE LIBRARY (?tab=Template Library)                         */}
        {/* ========================================================================= */}
        {activeNavTab === 'Template Library' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>Template Library</h1>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                  onClick={() => {
                    resetForm()
                    setSearchParams({ tab: 'Create template' })
                  }}
                >
                  <Plus size={16} /> Create Template
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                  onClick={async () => {
                    setRefreshing(true)
                    try {
                      await Promise.all([loadEmailTemplates(), loadWaTemplates()])
                      if (notify) notify('Templates list refreshed.')
                    } catch (err) {
                      console.error('Failed to refresh templates:', err)
                    } finally {
                      setRefreshing(false)
                    }
                  }}
                  disabled={refreshing}
                >
                  <RefreshCw size={15} className={refreshing ? 'spinning' : ''} />
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </button>

                <button
                  type="button"
                  className="button button-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                  onClick={handleSyncMeta}
                  disabled={waSyncing}
                >
                  <RefreshCw size={15} className={waSyncing ? 'spinning' : ''} />
                  {waSyncing ? 'Syncing…' : 'Sync from Meta'}
                </button>
              </div>
            </div>

            {/* Sub-Tabs: Starter Emails vs WhatsApp Cloud Preview */}
            <div className="template-hub-tabs">
              <button
                type="button"
                className={`hub-tab ${librarySubTab === 'email_starter' ? 'active' : ''}`}
                onClick={() => setLibrarySubTab('email_starter')}
              >
                <Mail size={16} />
                <span>Starter Email Layouts ({starterEmailTemplates.length || emailTemplates.length})</span>
              </button>
              <button
                type="button"
                className={`hub-tab ${librarySubTab === 'whatsapp_cloud' ? 'active' : ''}`}
                onClick={() => setLibrarySubTab('whatsapp_cloud')}
              >
                <Smartphone size={16} />
                <span>WhatsApp Cloud Smartphone Preview ({waTemplates.length})</span>
              </button>
            </div>

            {/* TAB CONTENT A: Starter Email Layouts */}
            {librarySubTab === 'email_starter' && (
              <div className="email-templates-view">
                <div className="table-toolbar" style={{ margin: '10px 0 16px' }}>
                  <div className="category-chips">
                    {['All', 'Marketing', 'Onboarding', 'Newsletter', 'Announcement'].map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`cat-chip ${emailCategory === cat ? 'active' : ''}`}
                        onClick={() => setEmailCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <label className="table-search" style={{ width: 230 }}>
                    <Search size={15} />
                    <input
                      placeholder="Search starter layouts..."
                      value={emailSearch}
                      onChange={(e) => setEmailSearch(e.target.value)}
                    />
                  </label>
                </div>

                <div className="email-template-grid">
                  {(filteredEmailTemplates.length > 0 ? filteredEmailTemplates : starterEmailTemplates).map((t) => (
                    <article className="email-template-card" key={t._id}>
                      <div className="email-card-top">
                        <span className={`template-badge category-${(t.category || 'marketing').toLowerCase()}`}>
                          {t.category}
                        </span>
                      </div>

                      <h3>{t.name}</h3>
                      <p className="email-subject-line">
                        <strong>Subject:</strong> {t.subject}
                      </p>

                      <div className="email-variable-tags">
                        {t.variables && t.variables.map((v) => (
                          <span key={v} className="var-tag">
                            {`{{${v}}}`}
                          </span>
                        ))}
                      </div>

                      <div className="email-card-footer" style={{ marginTop: 16 }}>
                        <button
                          type="button"
                          className="btn-preview"
                          onClick={() => setPreviewTemplate(t)}
                        >
                          <Eye size={14} /> Preview
                        </button>

                        <button
                          type="button"
                          className="button button-primary"
                          style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                          onClick={(e) => handleUseStarterTemplate(t, e)}
                        >
                          <Palette size={13} /> Use this Layout
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}

            {/* TAB CONTENT B: WhatsApp Cloud Preview */}
            {librarySubTab === 'whatsapp_cloud' && (
              <div className="whatsapp-templates-split-view">
                {/* Left side: list of templates */}
                <div className="wa-templates-panel panel">
                  <div className="wa-panel-toolbar">
                    <label className="table-search" style={{ width: '100%', maxWidth: 280 }}>
                      <Search size={15} />
                      <input
                        placeholder="Search WhatsApp templates..."
                        value={waSearch}
                        onChange={(e) => setWaSearch(e.target.value)}
                      />
                    </label>
                    <select
                      value={waCategory}
                      onChange={(e) => setWaCategory(e.target.value)}
                      className="filter-select"
                    >
                      <option value="All">All Categories</option>
                      <option value="MARKETING">Marketing</option>
                      <option value="ONBOARDING">Onboarding</option>
                      <option value="NEWSLETTER">Newsletter</option>
                      <option value="ANNOUNCEMENT">Announcement</option>
                      <option value="TRANSACTIONAL">Transactional</option>
                    </select>
                  </div>

                  {waLoading ? (
                    <LoadingSkeleton variant="table" label="Loading Meta templates..." />
                  ) : (
                    <div className="wa-templates-list">
                      {filteredWaTemplates.map((t) => {
                        const isSelected = selectedWaTemplate?._id === t._id
                        return (
                          <div
                            key={t._id}
                            className={`wa-template-item ${isSelected ? 'selected' : ''}`}
                            onClick={() => setSelectedWaTemplate(t)}
                          >
                            <div className="wa-item-left">
                              <div className="wa-item-name">
                                <strong>{t.name}</strong>
                                <span className="lang-pill">{t.language}</span>
                              </div>
                              <div className="wa-item-meta">
                                <span>Category: <b>{t.category}</b></span>
                                <span>Variables: <b>{t.variableCount || 0}</b></span>
                              </div>
                            </div>
                            <div className="wa-item-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span className={`status-pill ${(t.status || 'approved').toLowerCase()}`}>
                                {t.status}
                              </span>
                              <button
                                type="button"
                                className="button button-secondary"
                                title="Edit WhatsApp template"
                                style={{ padding: '4px 7px', display: 'inline-flex', alignItems: 'center' }}
                                onClick={(e) => handleEditWaTemplate(t, e)}
                              >
                                <Edit2 size={13} />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                      {!filteredWaTemplates.length && (
                        <div style={{ padding: 30, textAlign: 'center', color: '#94a39b' }}>
                          No templates match your search. Click "Sync from Meta" to refresh.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right side: Smartphone chat mockup */}
                <div className="smartphone-preview-container panel">
                  <div className="phone-preview-header">
                    <Smartphone size={16} />
                    <span>Live Smartphone Chat Preview</span>
                  </div>

                  <div className="smartphone-shell">
                    <div className="phone-notch" />
                    <div className="phone-screen">
                      <div className="wa-chat-header">
                        <div className="wa-avatar">Git</div>
                        <div>
                          <strong>Gitakshmi Marketing</strong>
                          <small>Official Business Account</small>
                        </div>
                      </div>

                      <div className="wa-chat-body">
                        {selectedWaTemplate ? (
                          <div className="wa-message-bubble">
                            {waHeader && (
                              <div className="wa-bubble-header">
                                {waHeader.text}
                              </div>
                            )}

                            <div className="wa-bubble-body">
                              {waBody?.text || 'No message content'}
                            </div>

                            {waFooter && (
                              <div className="wa-bubble-footer">
                                {waFooter.text}
                              </div>
                            )}

                            {waButtons?.buttons && waButtons.buttons.length > 0 && (
                              <div className="wa-bubble-buttons">
                                {waButtons.buttons.map((btn, idx) => (
                                  <div key={idx} className="wa-btn-item">
                                    {btn.text}
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="wa-bubble-time">
                              12:00 PM • <span style={{ color: '#53bdeb' }}>✓✓</span>
                            </div>
                          </div>
                        ) : (
                          <div className="no-selection-prompt">
                            Select a template on the left to view live phone mockup.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 3. VIEW: WHATSAPP BROADCAST (?tab=WhatsApp Broadcast)                      */}
        {/* ========================================================================= */}
        {activeNavTab === 'WhatsApp Broadcast' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                  {isCreatingWaTemplate
                    ? editingWaId
                      ? 'Edit WhatsApp Broadcast Template'
                      : 'Create WhatsApp Broadcast Template'
                    : 'WhatsApp Broadcast'}
                </h1>
                {!isCreatingWaTemplate && (
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                    View and manage your Meta-approved broadcast templates with live smartphone preview.
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {!isCreatingWaTemplate ? (
                  <>
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                      onClick={() => {
                        resetForm()
                        setIsCreatingWaTemplate(true)
                      }}
                    >
                      <Plus size={16} /> Create Broadcast Template
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px' }}
                      onClick={() => setSearchParams({ tab: 'All Templates' })}
                    >
                      <ArrowLeft size={16} /> Back to All Templates
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                    onClick={() => {
                      resetForm()
                      setIsCreatingWaTemplate(false)
                    }}
                  >
                    <ArrowLeft size={16} /> Back to Broadcast Templates
                  </button>
                )}
              </div>
            </div>

            {!isCreatingWaTemplate ? (
              <div className="whatsapp-templates-split-view">
                {/* Left side: list of templates */}
                <div className="wa-templates-panel panel">
                  <div className="wa-panel-toolbar">
                    <label className="table-search" style={{ width: '100%', maxWidth: 280 }}>
                      <Search size={15} />
                      <input
                        placeholder="Search WhatsApp templates..."
                        value={waSearch}
                        onChange={(e) => setWaSearch(e.target.value)}
                      />
                    </label>
                    <select
                      value={waCategory}
                      onChange={(e) => setWaCategory(e.target.value)}
                      className="filter-select"
                    >
                      <option value="All">All Categories</option>
                      <option value="MARKETING">Marketing</option>
                      <option value="ONBOARDING">Onboarding</option>
                      <option value="NEWSLETTER">Newsletter</option>
                      <option value="ANNOUNCEMENT">Announcement</option>
                      <option value="TRANSACTIONAL">Transactional</option>
                    </select>
                  </div>

                  {waLoading ? (
                    <LoadingSkeleton variant="table" label="Loading Meta templates..." />
                  ) : (
                    <div className="wa-templates-list">
                      {filteredWaTemplates.map((t) => {
                        const isSelected = selectedWaTemplate?._id === t._id || selectedWaTemplate?.name === t.name
                        return (
                          <div
                            key={t._id}
                            className={`wa-template-item ${isSelected ? 'selected' : ''}`}
                            onClick={() => setSelectedWaTemplate(t)}
                          >
                            <div className="wa-item-left">
                              <div className="wa-item-name">
                                <strong>{t.name}</strong>
                                <span className="lang-pill">{t.language}</span>
                              </div>
                              <div className="wa-item-meta">
                                <span>Category: <b>{t.category}</b></span>
                                <span>Variables: <b>{t.variableCount || 0}</b></span>
                              </div>
                            </div>
                            <div className="wa-item-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span className={`status-pill ${(t.status || 'approved').toLowerCase()}`}>
                                {t.status}
                              </span>
                              <button
                                type="button"
                                className="button button-secondary"
                                title="Edit WhatsApp template"
                                style={{ padding: '4px 7px', display: 'inline-flex', alignItems: 'center' }}
                                onClick={(e) => handleEditWaTemplate(t, e)}
                              >
                                <Edit2 size={13} />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                      {!filteredWaTemplates.length && (
                        <div style={{ padding: 30, textAlign: 'center', color: '#94a39b' }}>
                          No templates match your search. Click "Sync from Meta" to refresh.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right side: Smartphone chat mockup */}
                <div className="smartphone-preview-container panel">
                  <div className="phone-preview-header">
                    <Smartphone size={16} />
                    <span>Live Smartphone Chat Preview</span>
                  </div>

                  <div className="smartphone-shell">
                    <div className="phone-notch" />
                    <div className="phone-screen">
                      <div className="wa-chat-header">
                        <div className="wa-avatar">Git</div>
                        <div>
                          <strong>Gitakshmi Marketing</strong>
                          <small>Official Business Account</small>
                        </div>
                      </div>

                      <div className="wa-chat-body">
                        {selectedWaTemplate ? (
                          <div className="wa-message-bubble">
                            {waHeader && (
                              <div className="wa-bubble-header">
                                {waHeader.text}
                              </div>
                            )}

                            <div className="wa-bubble-body">
                              {waBody?.text || 'No message content'}
                            </div>

                            {waFooter && (
                              <div className="wa-bubble-footer">
                                {waFooter.text}
                              </div>
                            )}

                            {waButtons?.buttons && waButtons.buttons.length > 0 && (
                              <div className="wa-bubble-buttons">
                                {waButtons.buttons.map((btn, idx) => (
                                  <div key={idx} className="wa-btn-item">
                                    {btn.text}
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="wa-bubble-time">
                              12:00 PM • <span style={{ color: '#53bdeb' }}>✓✓</span>
                            </div>
                          </div>
                        ) : (
                          <div className="no-selection-prompt">
                            Select a template on the left to view live phone mockup.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* SUB-VIEW 1: WHATSAPP TEMPLATE CREATOR STUDIO */
              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                {/* Left: Form Builder */}
                <form
                  onSubmit={handleSaveWhatsAppTemplate}
                  className="panel"
                  style={{ flex: '1 1 540px', padding: '24px 28px', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 16 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid #e2e8f0', paddingBottom: 14 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 8, background: '#dcfce7', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <MessageCircle size={20} />
                    </div>
                    <div>
                      <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                        Create WhatsApp Broadcast Template
                      </h2>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                        Broadcast template layout with live interactive smartphone preview
                      </p>
                    </div>
                  </div>

                  {waFormError && (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 14px', borderRadius: 6, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertCircle size={16} />
                      <span>{waFormError}</span>
                    </div>
                  )}

                  {/* Row 1: Name & Category */}
                  <div className="form-two-col">
                    <div className="form-group">
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Template Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Festive Offer 2026"
                        value={waTmplName}
                        onChange={(e) => setWaTmplName(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      />
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Category
                      </label>
                      <select
                        value={waTmplCategory}
                        onChange={(e) => setWaTmplCategory(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                      >
                        <option value="MARKETING">Marketing</option>
                        <option value="ONBOARDING">Onboarding</option>
                        <option value="NEWSLETTER">Newsletter</option>
                        <option value="ANNOUNCEMENT">Announcement</option>
                        <option value="TRANSACTIONAL">Transactional</option>
                      </select>
                    </div>
                  </div>
                  {/* Header Text (Optional) */}
                  <div className="form-group">
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                      Header Text (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 🎉 Special Festive Announcement"
                      value={waTmplHeader}
                      onChange={(e) => setWaTmplHeader(e.target.value)}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                    />
                    <span style={{ fontSize: 11, color: '#64748b', marginTop: 2, display: 'block' }}>
                      Displays as prominent bold text at top of message bubble
                    </span>
                  </div>

                  {/* Body Text (Required) */}
                  <div className="form-group">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                        Message Body Text *
                      </label>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {dynamicMergeTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="button button-secondary"
                            style={{ fontSize: 11, padding: '2px 8px', height: 'auto', fontFamily: 'monospace' }}
                            onClick={() => setWaTmplBody((prev) => `${prev ? prev + ' ' : ''}{{${tag}}}`)}
                          >
                            + {`{{${tag}}}`}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11, padding: '2px 8px', height: 'auto' }}
                          onClick={() => setWaTmplBody((prev) => `${prev} *bold*`)}
                        >
                          *Bold*
                        </button>
                      </div>
                    </div>
                    <textarea
                      required
                      rows={5}
                      placeholder="e.g. Hello {{name}}, we have an update for you!"
                      value={waTmplBody}
                      onChange={(e) => setWaTmplBody(e.target.value)}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, resize: 'vertical', lineHeight: 1.5 }}
                    />
                    <span style={{ fontSize: 11, color: '#64748b', marginTop: 2, display: 'block' }}>
                      Click any Custom Field tag above to insert <code>{`{{field_name}}`}</code> — values merge automatically from each contact.
                    </span>
                  </div>

                  {/* Footer Text (Optional) */}
                  <div className="form-group">
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                      Footer Text (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Reply STOP to opt out"
                      value={waTmplFooter}
                      onChange={(e) => setWaTmplFooter(e.target.value)}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
                    />
                  </div>

                  {/* Buttons Builder */}
                  <div className="form-group" style={{ borderTop: '1px solid #f1f5f9', paddingTop: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                        Action Buttons (Up to 3)
                      </label>
                      {waTmplButtons.length < 3 && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11, padding: '3px 10px', height: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onClick={() => setWaTmplButtons([...waTmplButtons, { type: 'QUICK_REPLY', text: '' }])}
                        >
                          <Plus size={13} /> Add Button
                        </button>
                      )}
                    </div>

                    {waTmplButtons.map((btn, bIdx) => (
                      <div key={bIdx} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <select
                          value={btn.type}
                          onChange={(e) => {
                            const updated = [...waTmplButtons]
                            updated[bIdx].type = e.target.value
                            setWaTmplButtons(updated)
                          }}
                          style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        >
                          <option value="QUICK_REPLY">Quick Reply</option>
                          <option value="URL">Visit Website (URL)</option>
                          <option value="PHONE_NUMBER">Call Phone</option>
                        </select>
                        <input
                          type="text"
                          required
                          placeholder="Button Label (e.g. View Deal)"
                          value={btn.text}
                          onChange={(e) => {
                            const updated = [...waTmplButtons]
                            updated[bIdx].text = e.target.value
                            setWaTmplButtons(updated)
                          }}
                          style={{ flex: 1, minWidth: 140, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                        {btn.type === 'URL' && (
                          <input
                            type="url"
                            required
                            placeholder="https://..."
                            value={btn.url || ''}
                            onChange={(e) => {
                              const updated = [...waTmplButtons]
                              updated[bIdx].url = e.target.value
                              setWaTmplButtons(updated)
                            }}
                            style={{ flex: 1, minWidth: 160, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        )}
                        {btn.type === 'PHONE_NUMBER' && (
                          <input
                            type="tel"
                            required
                            placeholder="+91..."
                            value={btn.phone_number || ''}
                            onChange={(e) => {
                              const updated = [...waTmplButtons]
                              updated[bIdx].phone_number = e.target.value
                              setWaTmplButtons(updated)
                            }}
                            style={{ flex: 1, minWidth: 140, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setWaTmplButtons(waTmplButtons.filter((_, i) => i !== bIdx))}
                          style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 4 }}
                          title="Remove button"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Submit Buttons */}
                  <div style={{ display: 'flex', gap: 10, marginTop: 10, borderTop: '1px solid #e2e8f0', paddingTop: 16 }}>
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={savingWaTemplate}
                      style={{ flex: 1, justifyContent: 'center', background: '#16a34a', borderColor: '#16a34a', color: '#fff', padding: '10px 16px', fontSize: 14 }}
                    >
                      {savingWaTemplate
                        ? editingWaId
                          ? 'Updating WhatsApp Broadcast Template...'
                          : 'Creating WhatsApp Broadcast Template'
                        : editingWaId
                          ? 'Update WhatsApp Broadcast Template'
                          : 'Create WhatsApp Broadcast Template'}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => {
                        resetForm()
                        setSearchParams({ tab: 'All Templates' })
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>

                {/* Right: Real-time Live Smartphone Preview */}
                <div style={{ flex: '1 1 340px', maxWidth: 380, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#16a34a', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                    <Smartphone size={16} /> Live WhatsApp Phone Simulation
                  </div>
                  <div className="smartphone-shell">
                    <div className="phone-notch" />
                    <div className="phone-screen">
                      <div className="wa-chat-header">
                        <div className="wa-avatar">Git</div>
                        <div>
                          <strong>Gitakshmi Business</strong>
                          <small>Verified Business Account</small>
                        </div>
                      </div>
                      <div className="wa-chat-body">
                        <div className="wa-message-bubble">
                          {waTmplHeader && (
                            <div className="wa-bubble-header" style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: '#0f172a' }}>
                              {waTmplHeader}
                            </div>
                          )}
                          <div className="wa-bubble-body" style={{ fontSize: 12.5, lineHeight: 1.45, color: '#1e293b', whiteSpace: 'pre-wrap' }}>
                            {waTmplBody || 'Type your message text on the left to see live preview…'}
                          </div>
                          {waTmplFooter && (
                            <div className="wa-bubble-footer" style={{ fontSize: 10, color: '#64748b', marginTop: 6, borderTop: '1px dashed #e2e8f0', paddingTop: 4 }}>
                              {waTmplFooter}
                            </div>
                          )}
                          {waTmplButtons.length > 0 && (
                            <div className="wa-bubble-buttons" style={{ marginTop: 8, borderTop: '1px solid #f1f5f9', paddingTop: 6 }}>
                              {waTmplButtons.map((btn, idx) => (
                                <div key={idx} className="wa-btn-item" style={{ padding: '6px', textAlign: 'center', color: '#0284c7', fontSize: 12, fontWeight: 600, borderBottom: idx < waTmplButtons.length - 1 ? '1px solid #f1f5f9' : 'none' }}>
                                  {btn.text || `Button ${idx + 1}`}
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="wa-bubble-time" style={{ fontSize: 10, textAlign: 'right', color: '#64748b', marginTop: 4 }}>
                            12:00 PM • <span style={{ color: '#53bdeb' }}>✓✓</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 4. VIEW: CREATE TEMPLATE (?tab=Create template)                           */}
        {/* ========================================================================= */}
        {activeNavTab === 'Create template' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>
                  {editingId
                    ? 'Edit Message Template'
                    : templateScope === 'WHATSAPP'
                    ? 'Create WhatsApp Template'
                    : templateScope === 'BOTH'
                    ? 'Create Both (Email & WhatsApp) Template'
                    : 'Create Email Template'}
                </h1>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px' }}
                  onClick={() => {
                    resetForm()
                    setSearchParams({ tab: 'All Templates' })
                  }}
                >
                  <ArrowLeft size={16} /> Back to All Templates
                </button>
              </div>
            </div>

            {/* Top 3-Option Scope Selector: Email Template | WhatsApp Template | Both */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                background: '#ffffff',
                padding: '14px 20px',
                borderRadius: 10,
                border: '1px solid #e2e8f0',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 4, borderRadius: 8, gap: 6 }}>
                  <button
                    type="button"
                    style={{
                      padding: '8px 16px',
                      fontSize: 13,
                      fontWeight: 600,
                      borderRadius: 6,
                      border: 'none',
                      background: templateScope === 'EMAIL' ? '#2563eb' : 'transparent',
                      color: templateScope === 'EMAIL' ? '#ffffff' : '#64748b',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: templateScope === 'EMAIL' ? '0 1px 3px rgba(37,99,235,0.25)' : 'none',
                    }}
                    onClick={() => setTemplateScope('EMAIL')}
                  >
                    <Mail size={15} /> Email Template
                  </button>
                  <button
                    type="button"
                    style={{
                      padding: '8px 16px',
                      fontSize: 13,
                      fontWeight: 600,
                      borderRadius: 6,
                      border: 'none',
                      background: templateScope === 'WHATSAPP' ? '#16a34a' : 'transparent',
                      color: templateScope === 'WHATSAPP' ? '#ffffff' : '#64748b',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: templateScope === 'WHATSAPP' ? '0 1px 3px rgba(22,163,74,0.25)' : 'none',
                    }}
                    onClick={() => setTemplateScope('WHATSAPP')}
                  >
                    <MessageCircle size={15} /> WhatsApp Template
                  </button>
                  <button
                    type="button"
                    style={{
                      padding: '8px 16px',
                      fontSize: 13,
                      fontWeight: 600,
                      borderRadius: 6,
                      border: 'none',
                      background: templateScope === 'BOTH' ? '#7c3aed' : 'transparent',
                      color: templateScope === 'BOTH' ? '#ffffff' : '#64748b',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: templateScope === 'BOTH' ? '0 1px 3px rgba(124,58,237,0.25)' : 'none',
                    }}
                    onClick={() => setTemplateScope('BOTH')}
                  >
                    <Globe size={15} /> Both (Email & WhatsApp)
                  </button>
                </div>
              </div>

              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
                {templateScope === 'EMAIL' && '✉️ Available in Email campaigns only.'}
                {templateScope === 'WHATSAPP' && '💬 Available in WhatsApp campaigns only.'}
                {templateScope === 'BOTH' && '🌐 Available in Both, WhatsApp, and Email campaigns.'}
              </div>
            </div>

            {/* Direct Studio Panel (Unlayer / Quick Editor) - NO TOP SWITCHER TABS */}
            <div
              className="panel"
              style={{
                borderRadius: 12,
                overflow: 'hidden',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                minHeight: '720px',
                border: '1px solid #cbd5e1',
              }}
            >
                {/* Studio Toolbar with Mode Toggle */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 20px',
                    background: '#ffffff',
                    borderBottom: '1px solid #e2e8f0',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ padding: '6px 8px', background: '#eff6ff', borderRadius: 6, color: '#2563eb' }}>
                      <Layout size={18} />
                    </div>
                    <div>
                      <strong style={{ fontSize: 14, color: '#0f172a' }}>Email Template Studio</strong>
                      <span style={{ fontSize: 11, color: '#64748b', display: 'block' }}>
                        Drag & drop elements, upload images, or write custom HTML
                      </span>
                    </div>
                  </div>

                  <div className="mode-toggle-group">
                    <button
                      type="button"
                      className={`mode-btn ${builderMode === 'unlayer' ? 'active' : ''}`}
                      onClick={() => setBuilderMode('unlayer')}
                    >
                      <Palette size={13} />
                      <span>Drag & Drop Builder</span>
                    </button>
                    <button
                      type="button"
                      className={`mode-btn ${builderMode === 'quick' ? 'active' : ''}`}
                      onClick={() => setBuilderMode('quick')}
                    >
                      <Code2 size={13} />
                      <span>Quick Editor</span>
                    </button>
                    <button
                      type="button"
                      className={`mode-btn ${builderMode === 'raw' ? 'active' : ''}`}
                      onClick={() => setBuilderMode('raw')}
                    >
                      <Layout size={13} />
                      <span>Outsourced HTML &amp; Images</span>
                    </button>
                  </div>
                </div>

                {/* Studio Body Split */}
                <div style={{ display: 'flex', flex: 1, minHeight: '640px', flexWrap: 'wrap' }}>
                  {/* Left: Canvas Area */}
                  <div style={{ flex: '1 1 65%', minWidth: 320, background: '#f8fafc', borderRight: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
                    {builderMode === 'unlayer' ? (
                      <UnlayerEmailBuilder
                        ref={unlayerRef}
                        initialDesign={tmplDesignJson}
                        templateName={tmplName}
                        minHeight="640px"
                        notify={notify}
                      />
                    ) : builderMode === 'raw' ? (
                      <OutsourcedHtmlStudio
                        value={tmplHtml}
                        onChange={(nextHtml) => {
                          setTmplHtml(nextHtml)
                          if (tmplDesignJson) setTmplDesignJson(null)
                        }}
                        notify={notify}
                      />
                    ) : (
                      <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>
                        <RichEmailEditor
                          value={tmplHtml}
                          onChange={setTmplHtml}
                          placeholder="Type or format your broadcast message here, or switch to HTML Code…"
                          variables={dynamicMergeTags}
                          minHeight="540px"
                        />
                      </div>
                    )}
                  </div>

                  {/* Right: Template Parameters Sidebar */}
                  <form
                    onSubmit={handleSaveEmailTemplate}
                    className="unlayer-sidebar-pane"
                    style={{ flex: '1 1 35%', minWidth: 300, background: '#ffffff', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}
                  >
                    <h3 className="sidebar-section-title" style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
                      Template Parameters
                    </h3>

                    {formError && (
                      <p className="campaign-form-error" style={{ marginBottom: 10 }}>
                        {formError}
                      </p>
                    )}

                    <div className="form-group">
                      <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Template Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Summer Promo 2026"
                        value={tmplName}
                        onChange={(e) => setTmplName(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                      />
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Category
                      </label>
                      <select
                        value={tmplCategory}
                        onChange={(e) => setTmplCategory(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                      >
                        <option value="MARKETING">Marketing</option>
                        <option value="ONBOARDING">Onboarding</option>
                        <option value="NEWSLETTER">Newsletter</option>
                        <option value="ANNOUNCEMENT">Announcement</option>
                        <option value="TRANSACTIONAL">Transactional</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Email Subject Line *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Exclusive Offer for {{name}}!"
                        value={tmplSubject}
                        onChange={(e) => setTmplSubject(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                      />
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>
                        Preview Snippet (Preheader)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Open now for 20% savings"
                        value={tmplPreview}
                        onChange={(e) => setTmplPreview(e.target.value)}
                        style={{ width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                      />
                    </div>

                    <div className="form-group" style={{ marginTop: 6 }}>
                      <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 2 }}>
                        Dynamic Recipient Merge Tags
                      </label>
                      <p style={{ fontSize: 11, color: '#64748b', margin: '2px 0 8px' }}>
                        Click token to insert or reference in email body:
                      </p>
                      <div className="variable-pills-row" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {dynamicMergeTags.map((v) => (
                          <button
                            key={v}
                            type="button"
                            className="var-pill"
                            onClick={() => insertVariable(v)}
                            title={`Insert {{${v}}}`}
                            style={{ cursor: 'pointer', padding: '3px 8px', borderRadius: 4, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: 11, fontFamily: 'monospace', fontWeight: 600 }}
                          >
                            {`{{${v}}}`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ marginTop: 'auto', paddingTop: 20, borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <button
                        type="submit"
                        className="button button-primary"
                        disabled={savingTemplate}
                        style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: 14 }}
                      >
                        {savingTemplate ? 'Saving Template…' : editingId ? 'Update & Publish Template' : 'Save & Publish Template'}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          resetForm()
                          setSearchParams({ tab: 'All Templates' })
                        }}
                        style={{ width: '100%', justifyContent: 'center' }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL: LIVE EMAIL TEMPLATE PREVIEW                                        */}
      {/* ========================================================================= */}
      {previewTemplate && (() => {
        const renderedHtml = String(previewTemplate.htmlContent || '').replace(/\{\{\s*(?:appUrl|baseUrl|domain)\s*\}\}/gi, window.location.origin)
        const darkHtml = `<style>html{background:#0f172a;color:#e2e8f0;filter:invert(0.9) hue-rotate(180deg);}img{filter:invert(1) hue-rotate(180deg);}</style>${renderedHtml}`
        return (
          <div className="campaign-modal-backdrop" onClick={() => setPreviewTemplate(null)}>
            <div
              className="campaign-modal-content"
              style={{ maxWidth: 780 }}
              onClick={(e) => e.stopPropagation()}
            >
              <header className="modal-header">
                <div>
                  <span className="eyebrow">TEMPLATE STUDIO 2.0 • {previewTemplate.folder || 'General'} • v{previewTemplate.currentVersion || 1}</span>
                  <h2>{previewTemplate.name}</h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {previewTemplate._id && (
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ fontSize: 12, padding: '6px 12px' }}
                      onClick={() => {
                        const tid = previewTemplate._id
                        setPreviewTemplate(null)
                        navigate(`/campaigns/create?templateId=${encodeURIComponent(tid)}`)
                      }}
                    >
                      <Send size={13} /> Use in Campaign
                    </button>
                  )}
                  <button
                    type="button"
                    className="close-btn"
                    onClick={() => setPreviewTemplate(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
              </header>

              <div className="modal-body" style={{ background: '#f8faf9', padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[
                      { id: 'desktop', label: 'Desktop' },
                      { id: 'mobile', label: 'Mobile (375px)' },
                      { id: 'dark', label: 'Dark Mode Approx.' },
                      { id: 'plain', label: 'Plain Text' },
                      { id: 'source', label: 'HTML Source' },
                      { id: 'lint', label: `Quality Lint${lintReport ? ` (${lintReport.warnings.length + lintReport.errors.length})` : ''}` },
                      { id: 'versions', label: `Versions (${tmplVersions.length})` },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPreviewViewMode(tab.id)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          border: '1px solid #cbd5e1',
                          background: previewViewMode === tab.id ? '#0f172a' : '#fff',
                          color: previewViewMode === tab.id ? '#fff' : '#334155',
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginBottom: 10, padding: '8px 12px', background: '#fff', border: '1px solid #e1e9e4', borderRadius: 6, fontSize: 12.5 }}>
                  <strong>Subject:</strong> {previewTemplate.subject}
                  {previewTemplate.previewText && <span style={{ color: '#64748b', marginLeft: 10 }}><strong>Preheader:</strong> {previewTemplate.previewText}</span>}
                </div>

                {(previewViewMode === 'desktop' || previewViewMode === 'mobile' || previewViewMode === 'dark') && (
                  <div style={{ display: 'flex', justifyContent: 'center', background: previewViewMode === 'dark' ? '#0f172a' : '#e2e8f0', padding: 12, borderRadius: 8 }}>
                    <iframe
                      title="Sandboxed Email Preview"
                      sandbox="allow-same-origin"
                      srcDoc={previewViewMode === 'dark' ? darkHtml : renderedHtml}
                      style={{
                        width: previewViewMode === 'mobile' ? 375 : '100%',
                        height: 410,
                        border: '1px solid #cbd5e1',
                        borderRadius: 8,
                        background: previewViewMode === 'dark' ? '#0f172a' : '#fff',
                      }}
                    />
                  </div>
                )}

                {previewViewMode === 'plain' && (
                  <pre style={{ margin: 0, padding: 14, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 400, overflowY: 'auto' }}>
                    {previewTemplate.plainText || lintReport?.plainTextPreview || 'No plain-text alternative.'}
                  </pre>
                )}

                {previewViewMode === 'source' && (
                  <pre style={{ margin: 0, padding: 14, background: '#0f172a', color: '#e2e8f0', borderRadius: 8, fontSize: 11.5, whiteSpace: 'pre-wrap', maxHeight: 400, overflowY: 'auto' }}>
                    {renderedHtml}
                  </pre>
                )}

                {previewViewMode === 'lint' && (
                  <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: 14, fontSize: 12.5 }}>
                    {!lintReport ? (
                      <p style={{ margin: 0, color: '#64748b' }}>Running quality checks…</p>
                    ) : (
                      <>
                        <div style={{ marginBottom: 8 }}>
                          <strong>Size:</strong> {lintReport.kbSize} KB • <strong>Images:</strong> {lintReport.imageCount} (Missing Alt: {lintReport.missingAltCount})
                        </div>
                        {lintReport.errors.map((err, i) => (
                          <div key={`e-${i}`} style={{ color: '#b91c1c', marginBottom: 4 }}>• [ERROR] {err.message}</div>
                        ))}
                        {lintReport.warnings.map((w, i) => (
                          <div key={`w-${i}`} style={{ color: '#92400e', marginBottom: 4 }}>• [WARN] {w.message}</div>
                        ))}
                        {lintReport.errors.length === 0 && lintReport.warnings.length === 0 && (
                          <div style={{ color: '#166534' }}>All automated template hygiene &amp; size checks passed.</div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {previewViewMode === 'versions' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 380, overflowY: 'auto' }}>
                    {tmplVersions.length === 0 ? (
                      <div style={{ padding: 14, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12.5, color: '#64748b' }}>
                        No previous version snapshots recorded yet. Edit and save the template to record a new version.
                      </div>
                    ) : (
                      tmplVersions.map((v) => (
                        <div key={v._id || v.versionNumber} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <strong style={{ fontSize: 12.5 }}>v{v.versionNumber}</strong> — <span style={{ fontSize: 12, color: '#334155' }}>{v.subject}</span>
                            <div style={{ fontSize: 11, color: '#64748b' }}>{new Date(v.createdAt).toLocaleString()} {v.notes ? `• ${v.notes}` : ''}</div>
                          </div>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ fontSize: 11.5, padding: '4px 10px' }}
                            onClick={async () => {
                              try {
                                const res = await apiClient.post(`/email-templates/${previewTemplate._id}/restore/${v.versionNumber}`)
                                await loadEmailTemplates()
                                setPreviewTemplate(res.data?.data?.template || previewTemplate)
                                if (notify) notify(`Restored version v${v.versionNumber}.`)
                              } catch (err) {
                                const msg = err.response?.data?.message || 'Restore failed.'
                                if (notify) notify(msg, 'error')
                                else setFormError(msg)
                              }
                            }}
                          >
                            Restore v{v.versionNumber}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })()}
      {/* ========================================================================= */}
      {/* MODAL: WHATSAPP BROADCAST TEMPLATE PREVIEW                                */}
      {/* ========================================================================= */}
      {previewWaTemplate && (() => {
        const comps = Array.isArray(previewWaTemplate.components) ? previewWaTemplate.components : []
        const headerComp = comps.find((c) => c.type === 'HEADER')
        const bodyComp = comps.find((c) => c.type === 'BODY')
        const footerComp = comps.find((c) => c.type === 'FOOTER')
        const buttonsComp = comps.find((c) => c.type === 'BUTTONS')

        return (
          <div className="campaign-modal-backdrop" onClick={() => setPreviewWaTemplate(null)}>
            <div
              className="campaign-modal-content"
              style={{ maxWidth: 460 }}
              onClick={(e) => e.stopPropagation()}
            >
              <header className="modal-header">
                <div>
                  <span className="eyebrow">WHATSAPP TEMPLATE PREVIEW</span>
                  <h2>{previewWaTemplate.name}</h2>
                </div>
                <button
                  type="button"
                  className="close-btn"
                  onClick={() => setPreviewWaTemplate(null)}
                >
                  <X size={18} />
                </button>
              </header>

              <div className="modal-body" style={{ background: '#f8faf9', padding: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', fontSize: 12, color: '#64748b' }}>
                  <span>Language: <b>{previewWaTemplate.language}</b></span>
                  <span>&bull;</span>
                  <span>Category: <b>{previewWaTemplate.category}</b></span>
                  <span>&bull;</span>
                  <span className={`status-pill ${(previewWaTemplate.status || 'approved').toLowerCase()}`}>
                    {previewWaTemplate.status}
                  </span>
                </div>

                <div className="smartphone-shell" style={{ margin: '0 auto' }}>
                  <div className="phone-notch" />
                  <div className="phone-screen">
                    <div className="wa-chat-header">
                      <div className="wa-avatar">Git</div>
                      <div>
                        <strong>Gitakshmi Marketing</strong>
                        <small>Official Business Account</small>
                      </div>
                    </div>

                    <div className="wa-chat-body">
                      <div className="wa-message-bubble">
                        {headerComp?.text && (
                          <div className="wa-bubble-header">
                            {headerComp.text}
                          </div>
                        )}

                        <div className="wa-bubble-body">
                          {bodyComp?.text || 'No message content'}
                        </div>

                        {footerComp?.text && (
                          <div className="wa-bubble-footer">
                            {footerComp.text}
                          </div>
                        )}

                        {buttonsComp?.buttons && buttonsComp.buttons.length > 0 && (
                          <div className="wa-bubble-buttons">
                            {buttonsComp.buttons.map((btn, idx) => (
                              <div key={idx} className="wa-btn-item">
                                {btn.text}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="wa-bubble-time">
                          12:00 PM • <span style={{ color: '#53bdeb' }}>✓✓</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Share Template Modal */}
      {shareModalTemplate && (() => {
        const plainPreview = shareModalTemplate.whatsappContent?.body
          || shareModalTemplate.plainText
          || (shareModalTemplate.htmlContent || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        const shareSummary = `${shareModalTemplate.name}\nSubject: ${shareModalTemplate.subject || ''}\n${shareUrl ? `Preview: ${shareUrl}` : ''}`
        const contentToCopy = `Template: ${shareModalTemplate.name}\nSubject: ${shareModalTemplate.subject || ''}\n\n${plainPreview}`

        return (
          <div className="campaign-modal-backdrop" onClick={() => setShareModalTemplate(null)}>
            <div className="campaign-modal-content" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
              <header className="modal-header">
                <div>
                  <span className="eyebrow">SHARE TEMPLATE</span>
                  <h2>{shareModalTemplate.name}</h2>
                </div>
                <button type="button" className="close-btn" onClick={() => setShareModalTemplate(null)}>
                  <X size={18} />
                </button>
              </header>

              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                    Public Preview Link
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text"
                      readOnly
                      value={shareLoading ? 'Generating share link...' : shareUrl}
                      style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#f8fafc', color: '#0f172a' }}
                    />
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      disabled={shareLoading || !shareUrl}
                      onClick={() => handleCopyShareText(shareUrl, 'link')}
                    >
                      {shareCopied === 'link' ? <Check size={13} /> : <Copy size={13} />}
                      {shareCopied === 'link' ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {shareUrl && (
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="button button-secondary"
                      style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
                    >
                      <ExternalLink size={13} /> Open Shared Preview
                    </a>
                  )}
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareSummary)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="button button-secondary"
                    style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', color: '#15803d', borderColor: '#bbf7d0', background: '#f0fdf4' }}
                  >
                    <MessageCircle size={13} /> Share on WhatsApp
                  </a>
                  <a
                    href={`mailto:?subject=${encodeURIComponent(`Template: ${shareModalTemplate.name}`)}&body=${encodeURIComponent(shareSummary)}`}
                    className="button button-secondary"
                    style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', color: '#1d4ed8', borderColor: '#bfdbfe', background: '#eff6ff' }}
                  >
                    <Mail size={13} /> Share via Email
                  </a>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ padding: '8px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    onClick={() => handleCopyShareText(contentToCopy, 'content')}
                  >
                    {shareCopied === 'content' ? <Check size={13} /> : <Copy size={13} />}
                    {shareCopied === 'content' ? 'Content Copied' : 'Copy Content'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </>
  )
}
