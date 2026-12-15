import { useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Code2, Copy, Eye, FileArchive, ImagePlus, Link2, Monitor, Smartphone, Upload } from 'lucide-react'
import apiClient from '../../api/client'

function analyzeOutsourcedHtml(html = '') {
  if (!html || typeof html !== 'string') {
    return { trackableLinks: [], unresolvedImages: [], totalImages: 0 }
  }

  const links = []
  const linkRegex = /<(?:a|area|v:roundrect|v:rect)\b[^>]*?\bhref=(["'])\s*([^"']+)\s*\1/gi
  let m
  while ((m = linkRegex.exec(html)) !== null) {
    const href = (m[2] || '').trim()
    if (href && !/^(mailto:|tel:|#|cid:|data:)/i.test(href)) {
      links.push(href)
    }
  }

  const unresolvedSet = new Set()
  let totalImages = 0
  const imgRegex = /<(?:img|v:fill|v:imagedata)\b[^>]*?\bsrc=(["'])\s*([^"']+)\s*\1/gi
  while ((m = imgRegex.exec(html)) !== null) {
    totalImages += 1
    const src = (m[2] || '').trim()
    if (src && !/^(https?:\/\/|data:|cid:|\/uploads\/)/i.test(src)) {
      unresolvedSet.add(src)
    }
  }

  return {
    trackableLinks: links,
    unresolvedImages: Array.from(unresolvedSet),
    totalImages,
  }
}

export default function OutsourcedHtmlStudio({ value = '', onChange, notify }) {
  const [previewDevice, setPreviewDevice] = useState('desktop') // 'desktop' | 'mobile'
  const [viewMode, setViewMode] = useState('split') // 'split' | 'code' | 'preview'
  const [uploadingBundle, setUploadingBundle] = useState(false)
  const [uploadingImages, setUploadingImages] = useState(false)
  const [uploadedAssets, setUploadedAssets] = useState([])
  const [statusMsg, setStatusMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  const diagnostics = useMemo(() => analyzeOutsourcedHtml(value), [value])

  const handleImportBundle = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return

    setUploadingBundle(true)
    setErrMsg('')
    setStatusMsg('')

    try {
      const formData = new FormData()
      files.forEach((f) => formData.append('files', f))
      if (value && !files.some((f) => /\.(zip|html|htm)$/i.test(f.name))) {
        formData.append('htmlContent', value)
      }

      const res = await apiClient.post('/email-templates/import-bundle', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const data = res.data?.data || {}
      if (data.htmlContent) onChange(data.htmlContent)
      if (Array.isArray(data.uploadedImages)) {
        setUploadedAssets((prev) => [...data.uploadedImages, ...prev].slice(0, 40))
      }
      const msg = `Imported HTML cleanly! Hosted ${data.uploadedImages?.length || 0} image(s) and auto-linked ${data.matchedCount || 0} path(s).`
      setStatusMsg(msg)
      if (notify) notify(msg)
    } catch (err) {
      setErrMsg(err.response?.data?.message || 'Failed to import HTML/ZIP bundle.')
    } finally {
      setUploadingBundle(false)
    }
  }

  const handleUploadImagesAndAutoLink = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return

    setUploadingImages(true)
    setErrMsg('')
    setStatusMsg('')

    try {
      const formData = new FormData()
      files.forEach((f) => formData.append('files', f))
      if (value) formData.append('htmlContent', value)

      const res = await apiClient.post('/email-templates/upload-images', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const data = res.data?.data || {}
      if (Array.isArray(data.uploadedImages)) {
        setUploadedAssets((prev) => [...data.uploadedImages, ...prev].slice(0, 40))
      }
      if (value && data.htmlContent) {
        onChange(data.htmlContent)
      }
      const msg = `Uploaded ${data.uploadedImages?.length || 0} image(s)${data.matchedCount ? ` & auto-linked ${data.matchedCount} image path(s) inside HTML!` : '.'}`
      setStatusMsg(msg)
      if (notify) notify(msg)
    } catch (err) {
      setErrMsg(err.response?.data?.message || 'Image upload failed.')
    } finally {
      setUploadingImages(false)
    }
  }

  const handleInsertImageTag = (asset) => {
    const snippet = `\n<img src="${asset.url}" alt="${asset.originalName}" style="max-width:100%;height:auto;display:block;border:0;" />\n`
    onChange(`${value || ''}${snippet}`)
    if (notify) notify(`Inserted <img> for ${asset.originalName}`)
  }

  const handleCopyUrl = (url) => {
    navigator.clipboard?.writeText(url).catch(() => {})
    if (notify) notify('Image URL copied!')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f8fafc' }}>
      {/* Top Action & Bundle Upload Bar */}
      <div style={{ padding: '12px 16px', background: '#ffffff', borderBottom: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 7,
              background: '#0f172a',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 600,
              cursor: uploadingBundle ? 'wait' : 'pointer',
            }}
          >
            <FileArchive size={14} />
            {uploadingBundle ? 'Extracting Bundle…' : 'Upload .ZIP or HTML + Images'}
            <input
              type="file"
              accept=".zip,.html,.htm,image/*"
              multiple
              disabled={uploadingBundle}
              style={{ display: 'none' }}
              onChange={handleImportBundle}
            />
          </label>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 7,
              background: '#eff6ff',
              color: '#1d4ed8',
              border: '1px solid #bfdbfe',
              fontSize: 12,
              fontWeight: 600,
              cursor: uploadingImages ? 'wait' : 'pointer',
            }}
          >
            <ImagePlus size={14} />
            {uploadingImages ? 'Uploading Images…' : 'Upload & Auto-Link Images'}
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploadingImages}
              style={{ display: 'none' }}
              onChange={handleUploadImagesAndAutoLink}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {['split', 'code', 'preview'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid',
                borderColor: viewMode === m ? '#2563eb' : '#cbd5e1',
                background: viewMode === m ? '#eff6ff' : '#ffffff',
                color: viewMode === m ? '#1d4ed8' : '#475569',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                textTransform: 'capitalize',
              }}
            >
              {m === 'split' ? 'Split View' : m === 'code' ? 'HTML Code' : 'Preview'}
            </button>
          ))}
          {viewMode !== 'code' && (
            <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: 6, overflow: 'hidden' }}>
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                title="Desktop Preview"
                style={{ padding: '5px 8px', border: 'none', background: previewDevice === 'desktop' ? '#0f172a' : '#ffffff', color: previewDevice === 'desktop' ? '#ffffff' : '#64748b', cursor: 'pointer' }}
              >
                <Monitor size={13} />
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                title="Mobile Preview"
                style={{ padding: '5px 8px', border: 'none', background: previewDevice === 'mobile' ? '#0f172a' : '#ffffff', color: previewDevice === 'mobile' ? '#ffffff' : '#64748b', cursor: 'pointer' }}
              >
                <Smartphone size={13} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Diagnostics & Status Banner */}
      <div style={{ padding: '8px 16px', background: '#f1f5f9', borderBottom: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', fontSize: 11.5 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#047857', fontWeight: 600 }}>
          <Link2 size={13} /> {diagnostics.trackableLinks.length} Trackable Link/Button(s) Detected (Auto-Tracked on Send)
        </span>
        <span style={{ color: '#475569' }}>•</span>
        {diagnostics.unresolvedImages.length > 0 ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#b45309', fontWeight: 600 }}>
            <AlertCircle size={13} /> {diagnostics.unresolvedImages.length} Local/Relative Image(s) Need Upload: {diagnostics.unresolvedImages.slice(0, 3).join(', ')}
          </span>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#0369a1', fontWeight: 600 }}>
            <CheckCircle2 size={13} /> {diagnostics.totalImages} Image(s) Verified
          </span>
        )}
      </div>

      {(statusMsg || errMsg) && (
        <div style={{ padding: '8px 16px', background: errMsg ? '#fef2f2' : '#f0fdf4', color: errMsg ? '#b91c1c' : '#166534', borderBottom: '1px solid #e2e8f0', fontSize: 12 }}>
          {errMsg || statusMsg}
        </div>
      )}

      {/* Uploaded Assets Tray */}
      {uploadedAssets.length > 0 && (
        <div style={{ padding: '8px 16px', background: '#ffffff', borderBottom: '1px solid #e2e8f0', display: 'flex', gap: 8, overflowX: 'auto', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b', flexShrink: 0 }}>Hosted Assets:</span>
          {uploadedAssets.map((asset, i) => (
            <div key={`${asset.url}-${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 6, flexShrink: 0, fontSize: 11 }}>
              <img src={asset.url} alt="" style={{ width: 20, height: 20, objectFit: 'cover', borderRadius: 3 }} />
              <span style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{asset.originalName}</span>
              <button type="button" onClick={() => handleInsertImageTag(asset)} style={{ border: 'none', background: '#e0f2fe', color: '#0369a1', borderRadius: 4, padding: '2px 5px', fontSize: 10, cursor: 'pointer', fontWeight: 700 }}>
                + &lt;img&gt;
              </button>
              <button type="button" onClick={() => handleCopyUrl(asset.url)} title="Copy URL" style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', padding: 2 }}>
                <Copy size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Code + Live Preview Workspace */}
      <div style={{ display: 'flex', flex: 1, minHeight: 500, overflow: 'hidden' }}>
        {viewMode !== 'preview' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: viewMode === 'split' ? '1px solid #e2e8f0' : 'none' }}>
            <div style={{ padding: '6px 12px', background: '#0f172a', color: '#cbd5e1', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Code2 size={12} /> Paste Full Outsourced HTML (Stripo / Canva / BeeFree / Figma / Designer)
              </span>
              <span style={{ fontSize: 10.5, opacity: 0.8 }}>Preserves &lt;style&gt;, tables &amp; Outlook VML</span>
            </div>
            <textarea
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={'Paste your full outsourced HTML template code here (<!DOCTYPE html>...) or upload a .zip bundle above.\n\nUse {{name}}, {{email}}, {{company}}, or {{appUrl}}/chat?tmpl=Offer anytime.'}
              spellCheck={false}
              style={{
                flex: 1,
                width: '100%',
                minHeight: 460,
                padding: 14,
                border: 0,
                outline: 'none',
                resize: 'none',
                fontFamily: 'Consolas, Monaco, "Courier New", monospace',
                fontSize: 12,
                lineHeight: 1.55,
                background: '#0b1220',
                color: '#e2e8f0',
              }}
            />
          </div>
        )}

        {viewMode !== 'code' && (
          <div style={{ flex: 1, background: '#e2e8f0', padding: 14, overflow: 'auto', display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
            {value && value.trim() ? (
              <iframe
                title="Outsourced HTML Live Preview"
                sandbox="allow-same-origin"
                srcDoc={value}
                style={{
                  width: previewDevice === 'mobile' ? 375 : '100%',
                  minHeight: 480,
                  height: '100%',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  background: '#ffffff',
                  boxShadow: '0 4px 16px rgba(15, 23, 42, 0.08)',
                }}
              />
            ) : (
              <div style={{ marginTop: 90, textAlign: 'center', color: '#64748b', maxWidth: 320, fontSize: 13 }}>
                <Eye size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
                <div><strong>Live HTML Preview</strong></div>
                <p style={{ margin: '6px 0 0', fontSize: 12 }}>
                  Paste your custom HTML on the left or upload a <code>.zip</code> bundle above to preview and auto-host all images.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
