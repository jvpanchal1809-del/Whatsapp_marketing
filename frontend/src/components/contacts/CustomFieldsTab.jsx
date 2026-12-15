import React, { useState, useEffect } from 'react'
import {
  Settings,
  Plus,
  Copy,
  Check,
  Search,
  Users,
  Code,
  Tag,
  ArrowRight,
  Info,
  Sparkles,
  Trash2,
} from 'lucide-react'
import apiClient from '../../api/client'

export default function CustomFieldsTab({ notify, onNavigateToContacts }) {
  const [fields, setFields] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [copiedKey, setCopiedKey] = useState('')
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [newFieldName, setNewFieldName] = useState('')
  const [newFieldDesc, setNewFieldDesc] = useState('')

  const loadCustomFields = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiClient.get('/contacts/custom-field-keys')
      const fieldList = res.data.data?.fields || (res.data.data?.keys || []).map((k) => ({
        key: k,
        count: 0,
        sample: '',
      }))
      setFields(fieldList)
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load custom fields.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCustomFields()
  }, [])

  const handleCopyTag = (key) => {
    const tag = `{{${key}}}`
    navigator.clipboard?.writeText(tag)
    setCopiedKey(key)
    notify(`Copied ${tag} to clipboard!`)
    setTimeout(() => setCopiedKey(''), 2000)
  }

  const handleCreateField = async (e) => {
    e.preventDefault()
    const cleanKey = newFieldName.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^\w]/g, '')
    if (!cleanKey) return

    if (fields.some((f) => f.key === cleanKey)) {
      notify(`Custom field "${cleanKey}" already exists.`)
      return
    }

    try {
      const res = await apiClient.post('/contacts/custom-fields', {
        key: cleanKey,
        description: newFieldDesc.trim(),
      })
      const created = res.data?.data?.field || {
        key: cleanKey,
        count: 0,
        sample: newFieldDesc.trim() || 'Custom field',
        isDefined: true,
      }
      setFields((prev) => [created, ...prev])
      notify(`Custom field "{{${cleanKey}}}" saved! Ready for templates, contacts, and campaigns.`)
      setIsAddModalOpen(false)
      setNewFieldName('')
      setNewFieldDesc('')
    } catch (err) {
      notify(err.response?.data?.message || 'Could not save custom field.')
    }
  }

  const handleDeleteField = async (key) => {
    try {
      await apiClient.delete(`/contacts/custom-fields/${encodeURIComponent(key)}`)
      await loadCustomFields()
      notify(`Custom field "{{${key}}}" removed.`)
    } catch (err) {
      notify(err.response?.data?.message || 'Could not delete custom field.')
    }
  }

  const filteredFields = fields.filter((f) =>
    f.key.toLowerCase().includes(search.trim().toLowerCase())
  )

  const totalContactsWithData = fields.reduce((acc, f) => acc + (f.count || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>Custom Fields</h1>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="button button-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 16px' }}
            onClick={() => setIsAddModalOpen(true)}
          >
            <Plus size={16} /> Add Custom Field
          </button>
        </div>
      </div>

      {error && <p className="campaign-form-error" role="alert">{error}</p>}

      {/* Fields Table Panel */}
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h2>Workspace Custom Fields</h2>
          </div>
          <div className="table-controls">
            <label className="table-search">
              <Search size={15} />
              <input
                placeholder="Search custom fields..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th>Field Key</th>
                <th>Template Variable Tag</th>
                <th>Type</th>
                <th>Contacts Populated</th>
                <th>Sample / Description</th>
              </tr>
            </thead>
            <tbody>
              {filteredFields.map((f, idx) => (
                <tr key={f.key}>
                  <td style={{ color: '#94a3b8', fontSize: 12 }}>{idx + 1}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Tag size={15} color="#2563eb" />
                      <strong style={{ fontSize: 14, color: '#1e293b' }}>{f.key}</strong>
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleCopyTag(f.key)}
                      style={{
                        background: copiedKey === f.key ? '#dcfce7' : '#eff6ff',
                        color: copiedKey === f.key ? '#15803d' : '#1d4ed8',
                        border: `1px solid ${copiedKey === f.key ? '#86efac' : '#bfdbfe'}`,
                        padding: '4px 10px',
                        borderRadius: 6,
                        fontFamily: 'monospace',
                        fontWeight: 600,
                        fontSize: 12,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        transition: 'all 0.15s ease',
                      }}
                      title="Click to copy into campaign messages"
                    >
                      {copiedKey === f.key ? <Check size={13} /> : <Copy size={13} />}
                      &#123;&#123;{f.key}&#125;&#125;
                    </button>
                  </td>
                  <td>
                    <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 4, background: '#f1f5f9', color: '#475569', fontWeight: 500 }}>
                      Text / String
                    </span>
                  </td>
                  <td>
                    <span style={{ fontWeight: 600, color: f.count > 0 ? '#0f172a' : '#94a3b8', fontSize: 13 }}>
                      {f.count || 0} {f.count === 1 ? 'contact' : 'contacts'}
                    </span>
                  </td>
                  <td style={{ color: '#64748b', fontSize: 13, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f.sample || <span style={{ color: '#cbd5e1', fontStyle: 'italic' }}>Auto-detected</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && !filteredFields.length && (
          <div className="empty-state table-empty" style={{ padding: '40px 20px', textAlign: 'center' }}>
            <Settings size={28} style={{ color: '#94a3b8', margin: '0 auto 10px' }} />
            <strong style={{ display: 'block', fontSize: 15, color: '#334155' }}>No custom fields found</strong>
            <span style={{ fontSize: 13, color: '#64748b' }}>
              Import a CSV spreadsheet with custom headers or click "+ Add Custom Field" above.
            </span>
          </div>
        )}
      </section>

      {/* Add Custom Field Modal */}
      {isAddModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsAddModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <form onSubmit={handleCreateField} className="contact-form" style={{ marginTop: 16 }}>
              <label>
                Field Name *
                <input
                  required
                  placeholder="e.g. city, order_id, company_name"
                  value={newFieldName}
                  onChange={(e) => setNewFieldName(e.target.value)}
                  autoFocus
                />
                <small style={{ color: '#64748b', fontSize: 11, marginTop: 4, display: 'block' }}>
                  Will be formatted as lowercase letters and underscores (e.g. <code>&#123;&#123;order_id&#125;&#125;</code>).
                </small>
              </label>

              <label>
                Description / Sample Value (Optional)
                <input
                  placeholder="e.g. Customer's current residential city"
                  value={newFieldDesc}
                  onChange={(e) => setNewFieldDesc(e.target.value)}
                />
              </label>

              <div className="modal-actions" style={{ marginTop: 20 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIsAddModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary">
                  Save Field
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
