import React, { useState, useEffect, useCallback } from 'react'
import {
  Tag,
  Plus,
  Search,
  Users,
  ArrowRight,
  Info,
  Sparkles,
} from 'lucide-react'
import apiClient from '../../api/client'

export default function TagsTab({ notify, onSelectTag }) {
  const [tags, setTags] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [newTagName, setNewTagName] = useState('')
  const [creating, setCreating] = useState(false)

  const loadTags = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiClient.get('/contacts/tags')
      setTags(res.data.data?.tags || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load contact tags.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadTags()
  }, [loadTags])

  const handleCreateTag = async (e) => {
    e.preventDefault()
    const cleanTag = newTagName.trim()
    if (!cleanTag) return

    setCreating(true)
    try {
      await apiClient.post('/contacts/tags', { name: cleanTag })
      notify(`Tag "${cleanTag}" created!`)
      setIsModalOpen(false)
      setNewTagName('')
      await loadTags()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create tag.')
    } finally {
      setCreating(false)
    }
  }

  const filteredTags = tags.filter((t) =>
    (t.name || '').toLowerCase().includes(search.trim().toLowerCase())
  )

  const totalTaggedContacts = tags.reduce((acc, t) => acc + (t.count || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>Contact Tags</h1>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="button button-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 16px' }}
            onClick={() => setIsModalOpen(true)}
          >
            <Plus size={16} /> Create Tag
          </button>
        </div>
      </div>

      {error && <p className="campaign-form-error" role="alert">{error}</p>}

      {/* Metrics Row */}
      <div className="contact-stat-row">
        <div className="contact-stat">
          <Tag size={18} />
          <span>Total Tags</span>
          <strong>{tags.length}</strong>
          <small className="subtle-small">Distinct labels</small>
        </div>
        <div className="contact-stat">
          <Users size={18} />
          <span>Tagged Contacts</span>
          <strong>{totalTaggedContacts}</strong>
          <small className="subtle-small">Total contact associations</small>
        </div>
        <div className="contact-stat">
          <Sparkles size={18} />
          <span>Quick Filtering</span>
          <strong style={{ fontSize: 14, color: '#2563eb' }}>Multi-tag search</strong>
          <small className="subtle-small">Filter in contacts table</small>
        </div>
      </div>

      {/* Search Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, width: '100%' }}>
        <label className="table-search" style={{ flex: '1 1 300px', maxWidth: '100%', minWidth: 240 }}>
          <Search size={15} />
          <input
            placeholder="Search tags..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%' }}
          />
        </label>
        <span style={{ fontSize: 13, color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0, marginLeft: 'auto' }}>
          Showing {filteredTags.length} of {tags.length} tags
        </span>
      </div>

      {/* Tags Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 14 }}>
        {filteredTags.map((tag) => (
          <div
            key={tag.name}
            className="panel"
            style={{
              padding: '16px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderRadius: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  backgroundColor: '#eff6ff',
                  color: '#2563eb',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Tag size={16} />
              </div>
              <div>
                <strong style={{ display: 'block', fontSize: 14, color: '#1e293b' }}>{tag.name}</strong>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  {tag.count || 0} {tag.count === 1 ? 'contact' : 'contacts'}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="button button-secondary"
              style={{ fontSize: 12, padding: '4px 10px' }}
              onClick={() => onSelectTag?.(tag.name)}
            >
              Filter <ArrowRight size={12} style={{ marginLeft: 4 }} />
            </button>
          </div>
        ))}

        {/* Quick Add Tag Card */}
        <div
          onClick={() => setIsModalOpen(true)}
          style={{
            border: '2px dashed #cbd5e1',
            borderRadius: 10,
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            cursor: 'pointer',
            background: '#fafafa',
            color: '#2563eb',
            fontWeight: 600,
            fontSize: 13,
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#2563eb')}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#cbd5e1')}
        >
          <Plus size={16} /> Create New Tag
        </div>
      </div>

      {!loading && !filteredTags.length && (
        <div className="empty-state table-empty" style={{ padding: '40px 20px', textAlign: 'center' }}>
          <Tag size={28} style={{ color: '#94a3b8', margin: '0 auto 10px' }} />
          <strong style={{ display: 'block', fontSize: 15, color: '#334155' }}>No tags yet</strong>
          <span style={{ fontSize: 13, color: '#64748b' }}>
            Create tags to classify contacts and track customer milestones.
          </span>
        </div>
      )}

      {/* Info Callout */}
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '14px 18px', display: 'flex', gap: 12, alignItems: 'center' }}>
        <Info size={18} color="#0284c7" />
        <span style={{ fontSize: 13, color: '#475569' }}>
          <strong>Tip:</strong> Tags can be assigned to contacts individually or automatically generated when leads arrive from web forms.
        </span>
      </div>

      {/* Create Tag Modal */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2>Create Contact Tag</h2>
              <p>Add a label to quickly categorize and filter contacts.</p>
            </div>
            <form onSubmit={handleCreateTag} className="contact-form" style={{ marginTop: 16 }}>
              <label>
                Tag Name *
                <input
                  required
                  placeholder="e.g. VIP, Hot Lead, Follow-up, Retail"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  autoFocus
                />
              </label>

              <div className="modal-actions" style={{ marginTop: 20 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Save Tag'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
