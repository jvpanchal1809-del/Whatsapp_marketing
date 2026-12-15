import React, { useState, useEffect, useCallback } from 'react'
import {
  Users,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  ArrowRight,
  Sparkles,
  Info,
  CheckCheck,
  UserPlus,
  Eye,
  X,
} from 'lucide-react'
import apiClient from '../../api/client'

export default function GroupsTab({ notify, onSelectGroup, onAddContactsToGroup }) {
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupDesc, setNewGroupDesc] = useState('')
  const [newGroupColor, setNewGroupColor] = useState('#2563eb')
  const [creating, setCreating] = useState(false)
  const [deletingGroup, setDeletingGroup] = useState('')
  const [addContactGroup, setAddContactGroup] = useState(null)
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('+91 ')
  const [contactEmail, setContactEmail] = useState('')
  const [addingContact, setAddingContact] = useState(false)
  const [addContactError, setAddContactError] = useState('')

  const loadGroups = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiClient.get('/contacts/groups')
      setGroups(res.data.data?.groups || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load contact groups.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadGroups()
  }, [loadGroups])

  const handleCreateGroup = async (e) => {
    e.preventDefault()
    if (!newGroupName.trim()) return
    setCreating(true)
    try {
      await apiClient.post('/contacts/groups', {
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
        color: newGroupColor,
      })
      notify(`Group "${newGroupName.trim()}" created successfully!`)
      setIsModalOpen(false)
      setNewGroupName('')
      setNewGroupDesc('')
      await loadGroups()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create group.')
    } finally {
      setCreating(false)
    }
  }

  const handleDeleteGroup = async (name) => {
    if (!window.confirm(`Are you sure you want to delete the group "${name}"? Contacts in this group will remain in your workspace as individual contacts.`)) {
      return
    }
    setDeletingGroup(name)
    try {
      await apiClient.delete(`/contacts/groups/${encodeURIComponent(name)}`)
      notify(`Group "${name}" deleted.`)
      await loadGroups()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete group.')
    } finally {
      setDeletingGroup('')
    }
  }

  const handleAddContactToGroup = async (e) => {
    e.preventDefault()
    if (!contactName.trim() || !contactPhone.trim() || !addContactGroup) return
    setAddingContact(true)
    setAddContactError('')
    try {
      await apiClient.post('/contacts', {
        name: contactName.trim(),
        phone: contactPhone.trim(),
        email: contactEmail.trim() || undefined,
        groupId: addContactGroup.id || addContactGroup.group_id || addContactGroup.name,
        consentStatus: 'OPTED_IN',
        consentSource: `Group: ${addContactGroup.name}`,
        consentConfirmed: true,
      })
      notify?.(`Contact "${contactName.trim()}" added to "${addContactGroup.name}"!`)
      setAddContactGroup(null)
      setContactName('')
      setContactPhone('+91 ')
      setContactEmail('')
      await loadGroups()
    } catch (err) {
      setAddContactError(err.response?.data?.message || 'Failed to add contact to group.')
    } finally {
      setAddingContact(false)
    }
  }

  const filteredGroups = groups.filter((g) =>
    (g.name || '').toLowerCase().includes(search.trim().toLowerCase()) ||
    (g.description || '').toLowerCase().includes(search.trim().toLowerCase())
  )

  const totalMembers = groups.reduce((acc, g) => acc + (g.memberCount || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>Contact Groups & Segments</h1>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="button button-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 16px' }}
            onClick={() => setIsModalOpen(true)}
          >
            <FolderPlus size={16} /> Create Group
          </button>
        </div>
      </div>

      {error && <p className="campaign-form-error" role="alert">{error}</p>}

      {/* Toolbar / Search */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16, width: '100%' }}>
        <label className="table-search" style={{ flex: '1 1 300px', maxWidth: '100%', minWidth: 240 }}>
          <Search size={15} />
          <input
            placeholder="Search groups..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%' }}
          />
        </label>
        <span style={{ fontSize: 13, color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0, marginLeft: 'auto' }}>
          Showing {filteredGroups.length} of {groups.length} groups
        </span>
      </div>

      {/* Full Width Groups List (1 line per item, full width) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
        {filteredGroups.map((group) => {
          const color = group.color || '#0d9f6e'
          return (
            <div
              key={group.id || group.name}
              className="panel"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 20px',
                borderLeft: `4px solid ${color}`,
                width: '100%',
                gap: 16,
                borderRadius: 8,
                transition: 'all 0.15s ease',
              }}
            >
              {/* Left Details */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: '1 1 auto', minWidth: 0 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: color, flexShrink: 0 }} />
                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{group.name}</h3>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#334155',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        padding: '2px 8px',
                        borderRadius: 999,
                      }}
                    >
                      <Users size={12} color="#64748b" />
                      {group.memberCount || 0} {group.memberCount === 1 ? 'contact' : 'contacts'}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 12, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {group.description || <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>No description</span>}
                  </p>
                </div>
              </div>

              {/* Right Action Icons: Add, View, Delete */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                {/* 1. Add Contact Icon */}
                <button
                  type="button"
                  onClick={() => {
                    if (onAddContactsToGroup) {
                      onAddContactsToGroup(group.name)
                    } else {
                      setAddContactGroup(group)
                      setAddContactError('')
                      setContactName('')
                      setContactPhone('+91 ')
                      setContactEmail('')
                    }
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 34,
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid #bbf7d0',
                    background: '#f0fdf4',
                    color: '#16a34a',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#dcfce7'
                    e.currentTarget.style.borderColor = '#86efac'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = '#f0fdf4'
                    e.currentTarget.style.borderColor = '#bbf7d0'
                  }}
                  title={`Add contact to "${group.name}"`}
                  aria-label={`Add contact to ${group.name}`}
                >
                  <UserPlus size={16} />
                </button>

                {/* 2. View Contacts Icon */}
                <button
                  type="button"
                  onClick={() => onSelectGroup?.(group.name)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 34,
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    color: '#475569',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#f1f5f9'
                    e.currentTarget.style.color = '#0f172a'
                    e.currentTarget.style.borderColor = '#cbd5e1'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = '#f8fafc'
                    e.currentTarget.style.color = '#475569'
                    e.currentTarget.style.borderColor = '#e2e8f0'
                  }}
                  title={`View contacts in "${group.name}"`}
                  aria-label={`View contacts in ${group.name}`}
                >
                  <Eye size={16} />
                </button>

                {/* 3. Delete Group Icon */}
                <button
                  type="button"
                  onClick={() => handleDeleteGroup(group.name)}
                  disabled={deletingGroup === group.name}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 34,
                    height: 34,
                    borderRadius: 6,
                    border: '1px solid #fee2e2',
                    background: '#fef2f2',
                    color: '#dc2626',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = '#fee2e2'
                    e.currentTarget.style.borderColor = '#fca5a5'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = '#fef2f2'
                    e.currentTarget.style.borderColor = '#fee2e2'
                  }}
                  title={`Delete group "${group.name}"`}
                  aria-label={`Delete group ${group.name}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          )
        })}

        {filteredGroups.length === 0 && (
          <div className="panel" style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
            <p style={{ margin: 0, fontSize: 14 }}>No contact groups found.</p>
          </div>
        )}
      </div>

      {/* Create Group Modal */}
      {isModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <form onSubmit={handleCreateGroup} className="contact-form" style={{ marginTop: 16 }}>
              <div>
                <h1>Create Group</h1>
              </div>
              <label>
                Group Name *
                <input
                  required
                  placeholder="e.g. VIP Customers, Diwali 2026 Promo, Leads"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  autoFocus
                />
              </label>

              <label>
                Description (Optional)
                <input
                  placeholder="e.g. High-value clients and repeat buyers"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                />
              </label>

              <label>
                Group Color Indicator
                <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                  {['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0284c7', '#db2777'].map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setNewGroupColor(c)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        backgroundColor: c,
                        border: newGroupColor === c ? '3px solid #0f172a' : '2px solid transparent',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  ))}
                </div>
              </label>

              <div className="modal-actions" style={{ marginTop: 24 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Add Contact to Group Modal */}
      {addContactGroup && (
        <div className="modal-backdrop" onClick={() => setAddContactGroup(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 450 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 12, borderBottom: '1px solid #edf1ee' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 17, color: '#1e293b' }}>Add Contact to Group</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                  Adding to group: <strong style={{ color: '#0d9f6e' }}>{addContactGroup.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddContactGroup(null)}
                style={{ border: 0, background: 'none', cursor: 'pointer', color: '#85948b', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            {addContactError && <p className="campaign-form-error" role="alert" style={{ marginTop: 12 }}>{addContactError}</p>}

            <form onSubmit={handleAddContactToGroup} className="contact-form" style={{ marginTop: 14 }}>
              <label>
                Full Name *
                <input
                  required
                  placeholder="e.g. Alex Morgan"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  disabled={addingContact}
                />
              </label>

              <label>
                Phone Number with Country Code *
                <input
                  type="tel"
                  required
                  placeholder="+91 98765 43210"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  disabled={addingContact}
                />
              </label>

              <label>
                Email Address (Optional)
                <input
                  type="email"
                  placeholder="alex@example.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  disabled={addingContact}
                />
              </label>

              <div className="modal-actions" style={{ marginTop: 18 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setAddContactGroup(null)}
                  disabled={addingContact}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={addingContact}>
                  {addingContact ? 'Adding…' : 'Add to Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
