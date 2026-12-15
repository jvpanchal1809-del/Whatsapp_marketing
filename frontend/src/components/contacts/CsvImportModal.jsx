import { useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  UploadCloud,
  User,
  Users,
  X,
} from 'lucide-react'
import apiClient from '../../api/client'

const EMAIL_CELL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function parseCsvRows(text) {
  const cleanText = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < cleanText.length; index += 1) {
    const character = cleanText[index]
    if (character === '"' && quoted && cleanText[index + 1] === '"') {
      cell += '"'
      index += 1
    } else if (character === '"') {
      quoted = !quoted
    } else if (character === ',' && !quoted) {
      row.push(cell)
      cell = ''
    } else if (character === '\n' && !quoted) {
      row.push(cell.replace(/\r$/, ''))
      if (row.some((value) => value.trim())) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }
  row.push(cell.replace(/\r$/, ''))
  if (row.some((value) => value.trim())) rows.push(row)
  return rows
}

export function isHeaderlessCsvRow(row = []) {
  if (!Array.isArray(row) || !row.length) return false
  const hasEmailCell = row.some((val) => EMAIL_CELL_REGEX.test(String(val || '').trim()))
  const startsWithSerial = /^\d+$/.test(String(row[0] || '').trim())
  const hasPhoneCell = row.some((val) => {
    const clean = String(val || '').trim()
    return /^[+\d][\d\s\-().]{6,}$/.test(clean) && clean.replace(/\D/g, '').length >= 7
  })
  return hasEmailCell || hasPhoneCell || (startsWithSerial && row.length >= 2)
}

export function normalizeCsvTable(rawRows = []) {
  const nonEmptyRows = (rawRows || []).filter((r) => Array.isArray(r) && r.some((c) => c && String(c).trim()))
  if (!nonEmptyRows.length) return { headers: [], dataRows: [], isHeaderless: false }

  const firstRow = nonEmptyRows[0]
  if (isHeaderlessCsvRow(firstRow)) {
    let assignedName = false
    const syntheticHeaders = firstRow.map((val, idx) => {
      const clean = String(val || '').trim()
      if (EMAIL_CELL_REGEX.test(clean)) return 'Email'
      if (idx === 0 && /^\d+$/.test(clean)) return 'Serial'
      if (/^[+\d][\d\s\-().]{6,}$/.test(clean) && clean.replace(/\D/g, '').length >= 7) return 'Phone'
      if (!assignedName && clean) {
        assignedName = true
        return 'Name'
      }
      return `Column ${idx + 1}`
    })
    return { headers: syntheticHeaders, dataRows: nonEmptyRows, isHeaderless: true }
  }

  return {
    headers: firstRow.map((h, idx) => (h && String(h).trim() ? String(h).trim() : `Column ${idx + 1}`)),
    dataRows: nonEmptyRows.slice(1),
    isHeaderless: false,
  }
}

export function formatPhoneForImport(raw) {
  if (raw === undefined || raw === null) return null
  let str = String(raw).trim()
  if (!str) return null

  // 1. Handle scientific notation from Excel (e.g. 9.99854E+09)
  if (/^[0-9.]+[eE][+-]?[0-9]+$/.test(str)) {
    const num = Number(str)
    if (!Number.isNaN(num)) {
      str = Math.round(num).toString()
    }
  }

  // 2. Strip trailing decimal from Excel integer export (e.g. 9998543416.0)
  if (/^\d+\.0+$/.test(str)) {
    str = str.split('.')[0]
  }

  // 3. Remove spaces, hyphens, brackets, dots
  let cleaned = str.replace(/[().\-\s]/g, '')

  // 4. Handle leading zero (e.g. 09998543416 -> 9998543416)
  if (cleaned.startsWith('0') && !cleaned.startsWith('00') && cleaned.replace(/\D/g, '').length === 11) {
    cleaned = cleaned.replace(/^0+/, '')
  }

  const digits = cleaned.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null

  if (cleaned.startsWith('+')) {
    return `+${digits}`
  }
  if (cleaned.startsWith('00')) {
    return `+${digits.slice(2)}`
  }
  if (digits.length === 10) {
    return `+91${digits}`
  }
  if (digits.length >= 11 && digits.startsWith('91')) {
    return `+${digits}`
  }
  return `+${digits}`
}

export default function CsvImportModal({ isOpen, onClose, existingGroups = [], onSuccess }) {
  const [step, setStep] = useState(1) // 1: Upload & Preview, 2: Group Assignment, 3: Review
  const [file, setFile] = useState(null)
  const [rawHeaders, setRawHeaders] = useState([])
  const [previewRows, setPreviewRows] = useState([])
  const [parsedContacts, setParsedContacts] = useState([])
  const [skippedCount, setSkippedCount] = useState(0)
  const [columnMapping, setColumnMapping] = useState({ nameIdx: -1, phoneIdx: -1, emailIdx: -1, groupIdx: -1, customIndices: [] })

  // Group choice: 'EXISTING' | 'NEW' | 'NONE'
  const [groupAction, setGroupAction] = useState('EXISTING')
  const [selectedGroupId, setSelectedGroupId] = useState(existingGroups[0]?.id || existingGroups[0]?.group_id || existingGroups[0]?.name || '')
  const [newGroupName, setNewGroupName] = useState('')
  const [consentSource, setConsentSource] = useState('CSV Import')
  const [consentConfirmed, setConsentConfirmed] = useState(true)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (!isOpen) return null

  const handleFileChange = async (e) => {
    const selectedFile = e.target.files?.[0]
    if (!selectedFile) return
    setError('')
    setFile(selectedFile)

    try {
      const text = await selectedFile.text()
      const { headers, dataRows: records } = normalizeCsvTable(parseCsvRows(text))
      if (!headers.length || !records.length) {
        setError('The selected CSV file is empty or missing contact rows.')
        return
      }

      const columns = headers.map((val) => val.trim().toLowerCase().replace(/[\s_-]+/g, ''))
      let nameIndex = columns.findIndex((col) => ['name', 'fullname', 'contactname', 'customer', 'customername', 'client', 'user', 'lead'].includes(col))
      const phoneIndex = columns.findIndex((col) => ['phone', 'phonenumber', 'contactnumber', 'mobile', 'mobilenumber', 'whatsapp', 'whatsappnumber', 'tel', 'cell', 'phone1'].includes(col))
      let emailIndex = columns.findIndex((col) => ['email', 'emailaddress', 'mail', 'email1'].includes(col))
      const groupIdIndex = columns.findIndex((col) => ['group', 'groupname', 'groupid', 'wacmgroup', 'wacmgroupid', 'segment', 'category', 'list'].includes(col))
      const consentSourceIndex = columns.findIndex((col) => ['consentsource', 'source', 'consent', 'optin', 'optinsource'].includes(col))

      // Fallback: scan first 5 rows for email cells (handles nested subdomain emails cleanly)
      if (emailIndex < 0) {
        const sample = records.slice(0, 5)
        emailIndex = headers.findIndex((_, cIdx) =>
          sample.some((r) => EMAIL_CELL_REGEX.test(String(r[cIdx] || '').trim()))
        )
      }

      if (nameIndex < 0) {
        nameIndex = columns.findIndex((col, idx) => idx !== phoneIndex && idx !== emailIndex && !/^(sr|srno|sno|serial|serialno|no|id|\d+)$/.test(col))
      }

      const standardColumns = new Set([nameIndex, phoneIndex, emailIndex, groupIdIndex, consentSourceIndex].filter((idx) => idx >= 0))
      const customIndices = headers.map((_, idx) => idx).filter((idx) => !standardColumns.has(idx))

      setRawHeaders(headers)
      setPreviewRows(records.slice(0, 3))
      setColumnMapping({ nameIdx: nameIndex, phoneIdx: phoneIndex, emailIdx: emailIndex, groupIdx: groupIdIndex, customIndices })

      // Transform records (Phone is optional; import works with email / custom fields too)
      let skipped = 0
      const transformed = records.map((record, rIdx) => {
        const rawEmail = emailIndex >= 0 ? (record[emailIndex]?.trim() || '') : ''
        const rawName = nameIndex >= 0 ? (record[nameIndex]?.trim() || '') : ''
        const rawPhone = phoneIndex >= 0 ? (record[phoneIndex] || '').trim() : ''
        const normalizedPhone = rawPhone ? (formatPhoneForImport(rawPhone) || '') : ''
        const finalName = rawName || (rawEmail ? rawEmail.split('@')[0] : '') || (normalizedPhone ? `Contact ${rIdx + 1}` : '')

        if (!finalName && !rawEmail && !normalizedPhone) {
          skipped++
          return null
        }

        const itemConsent = consentSourceIndex >= 0 && record[consentSourceIndex]?.trim()
          ? record[consentSourceIndex].trim()
          : consentSource

        const rowGroup = groupIdIndex >= 0 && record[groupIdIndex]?.trim() ? record[groupIdIndex].trim() : ''

        return {
          name: finalName || `Contact ${rIdx + 1}`,
          phone: normalizedPhone,
          email: rawEmail,
          groupId: rowGroup,
          consentConfirmed: true,
          consentSource: itemConsent,
          customFields: Object.fromEntries(customIndices.map((idx) => [headers[idx]?.trim() || `column_${idx + 1}`, record[idx]?.trim() || ''])),
        }
      }).filter(Boolean)

      setSkippedCount(skipped)
      setParsedContacts(transformed)
    } catch (err) {
      setError(`Failed to read CSV: ${err.message || String(err)}`)
    }
  }

  const handleNextStep1 = () => {
    if (!file) return setError('Please choose a CSV file first.')
    if (!parsedContacts.length) return setError('No valid contact rows found in this CSV.')
    setError('')
    setStep(2)
  }

  const handleNextStep2 = () => {
    setError('')
    if (groupAction === 'NEW' && !newGroupName.trim()) {
      return setError('Please enter a name for the new contact group.')
    }
    if (groupAction === 'EXISTING' && !selectedGroupId && existingGroups.length > 0) {
      setSelectedGroupId(existingGroups[0]?.id || existingGroups[0]?.name)
    }
    if (!consentConfirmed) {
      return setError('Please confirm that contacts explicitly opted in to messages.')
    }
    setStep(3)
  }

  const handleExecuteImport = async () => {
    setError('')
    setLoading(true)
    try {
      const payload = {
        contacts: parsedContacts,
        groupAction,
        existingGroupId: groupAction === 'EXISTING' ? selectedGroupId : undefined,
        newGroupName: groupAction === 'NEW' ? newGroupName.trim() : undefined,
        consentConfirmed: true,
        consentSource: consentSource.trim() || 'CSV Import',
        duplicateMode: 'SKIP',
      }

      const response = await apiClient.post('/contacts/import', payload)
      if (onSuccess) {
        onSuccess(response.data)
      }
      onClose()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to import contacts. Please check file formatting.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !loading) onClose() }}>
      <section className="modal-card" style={{ maxWidth: 680, width: '92%' }} role="dialog" aria-modal="true">
        <header>
          <div>
            <h2>Import Contacts from CSV</h2>
            <p>Upload any CSV file. Map custom fields and organize into existing, new, or individual contacts.</p>
          </div>
          {!loading && (
            <button className="icon-button" onClick={onClose} aria-label="Close dialog">
              <X size={18} />
            </button>
          )}
        </header>

        {/* Stepper Progress */}
        <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', padding: '10px 20px', gap: 16 }}>
          {[
            { num: 1, label: '1. File & Fields' },
            { num: 2, label: '2. Group Options' },
            { num: 3, label: '3. Confirmation' },
          ].map((s) => (
            <div
              key={s.num}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: step === s.num ? 700 : 500,
                color: step === s.num ? '#059669' : step > s.num ? '#10b981' : '#64748b',
              }}
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: step === s.num ? '#059669' : step > s.num ? '#d1fae5' : '#e2e8f0',
                  color: step === s.num ? '#fff' : step > s.num ? '#065f46' : '#64748b',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {step > s.num ? <Check size={12} /> : s.num}
              </span>
              <span>{s.label}</span>
            </div>
          ))}
        </div>

        {error && (
          <div style={{ margin: '14px 20px 0', padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, color: '#b91c1c', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: UPLOAD & FIELD PREVIEW */}
        {step === 1 && (
          <div style={{ padding: '20px' }}>
            <label
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px dashed #cbd5e1',
                borderRadius: 8,
                padding: '30px 20px',
                textAlign: 'center',
                cursor: 'pointer',
                background: '#f8fafc',
                transition: 'all 0.2s',
              }}
            >
              <UploadCloud size={38} color="#059669" />
              <strong style={{ marginTop: 10, fontSize: 15, color: '#0f172a' }}>
                {file ? file.name : 'Click to select CSV file'}
              </strong>
              <span style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                Supports any standard CSV format (.csv). Columns are detected automatically.
              </span>
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} style={{ display: 'none' }} />
            </label>

            {parsedContacts.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13, color: '#0f172a' }}>
                    Detected Columns ({rawHeaders.length}) · Found {parsedContacts.length} Contacts
                  </strong>
                  <span style={{ fontSize: 12, color: '#059669', fontWeight: 600 }}>All fields mapped dynamically</span>
                </div>

                {/* Column Badges */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                  {rawHeaders.map((header, idx) => {
                    const isName = idx === columnMapping.nameIdx
                    const isPhone = idx === columnMapping.phoneIdx
                    const isEmail = idx === columnMapping.emailIdx
                    const isGroup = idx === columnMapping.groupIdx
                    const isPrimary = isName || isPhone || isEmail || isGroup
                    return (
                      <span
                        key={header}
                        style={{
                          fontSize: 11,
                          padding: '3px 8px',
                          borderRadius: 4,
                          background: isPrimary ? '#dcfce7' : '#e0f2fe',
                          color: isPrimary ? '#166534' : '#0369a1',
                          border: `1px solid ${isPrimary ? '#bbf7d0' : '#bae6fd'}`,
                          fontWeight: 600,
                        }}
                      >
                        {header} {isPrimary ? '✓ (Primary)' : '★ (Custom Field)'}
                      </span>
                    )
                  })}
                </div>

                {skippedCount > 0 && (
                  <div style={{ marginBottom: 12, padding: '7px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, color: '#92400e', fontSize: 12 }}>
                    ⚠️ <b>{skippedCount} completely empty row(s)</b> were skipped.
                  </div>
                )}

                {/* Quick Row Preview Table */}
                <div style={{ overflowX: 'auto', maxHeight: 170, border: '1px solid #e2e8f0', borderRadius: 6 }}>
                  <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                        <th style={{ padding: '6px 10px', color: '#475569' }}>Name</th>
                        <th style={{ padding: '6px 10px', color: '#475569' }}>Phone (Normalized)</th>
                        <th style={{ padding: '6px 10px', color: '#475569' }}>Email</th>
                        <th style={{ padding: '6px 10px', color: '#475569' }}>Group</th>
                        <th style={{ padding: '6px 10px', color: '#475569' }}>Custom Fields</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsedContacts.slice(0, 3).map((contact, rIdx) => (
                        <tr key={rIdx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '6px 10px', color: '#1e293b', fontWeight: 600 }}>{contact.name}</td>
                          <td style={{ padding: '6px 10px', color: contact.phone ? '#059669' : '#94a3b8', fontWeight: contact.phone ? 600 : 400 }}>{contact.phone || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#64748b' }}>{contact.email || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#64748b' }}>{contact.groupId || '—'}</td>
                          <td style={{ padding: '6px 10px', color: '#64748b' }}>
                            {Object.entries(contact.customFields || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
              <button type="button" className="button button-secondary" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={handleNextStep1}
                disabled={!parsedContacts.length}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                Next: Choose Group <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: GROUP ASSIGNMENT OPTIONS */}
        {step === 2 && (
          <div style={{ padding: '20px' }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>
              How would you like to organize these {parsedContacts.length} contacts?
            </h3>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
              Choose whether to add all imported contacts to an existing group, create a new segment, or keep them unassigned.
            </p>

            {/* Radio 1: Existing Group */}
            <div
              onClick={() => setGroupAction('EXISTING')}
              style={{
                border: `2px solid ${groupAction === 'EXISTING' ? '#059669' : '#e2e8f0'}`,
                background: groupAction === 'EXISTING' ? '#f0fdf4' : '#fff',
                borderRadius: 8,
                padding: '14px 16px',
                marginBottom: 12,
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="radio"
                  name="groupAction"
                  checked={groupAction === 'EXISTING'}
                  onChange={() => setGroupAction('EXISTING')}
                />
                <Users size={18} color="#059669" />
                <div>
                  <strong style={{ fontSize: 14, color: '#0f172a' }}>Add to an Existing Group</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>Assign all imported contacts to a group that already exists.</div>
                </div>
              </div>

              {groupAction === 'EXISTING' && (
                <div style={{ marginTop: 12, marginLeft: 28 }}>
                  {existingGroups.length > 0 ? (
                    <select
                      className="select-control"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      style={{ maxWidth: 360, width: '100%' }}
                    >
                      {existingGroups.map((g) => (
                        <option key={g.id || g.group_id || g.name} value={g.id || g.group_id || g.name}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ fontSize: 12, color: '#b91c1c' }}>
                      No groups exist yet. Please select "Create a New Group" below.
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Radio 2: Create New Group */}
            <div
              onClick={() => setGroupAction('NEW')}
              style={{
                border: `2px solid ${groupAction === 'NEW' ? '#059669' : '#e2e8f0'}`,
                background: groupAction === 'NEW' ? '#f0fdf4' : '#fff',
                borderRadius: 8,
                padding: '14px 16px',
                marginBottom: 12,
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="radio"
                  name="groupAction"
                  checked={groupAction === 'NEW'}
                  onChange={() => setGroupAction('NEW')}
                />
                <FolderPlus size={18} color="#059669" />
                <div>
                  <strong style={{ fontSize: 14, color: '#0f172a' }}>Create a New Group</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>Create a new segment on the fly and add all imported contacts to it.</div>
                </div>
              </div>

              {groupAction === 'NEW' && (
                <div style={{ marginTop: 12, marginLeft: 28 }}>
                  <input
                    type="text"
                    required
                    placeholder="e.g. VIP Customers, Ahmedabad Inquiries, Exhibition Leads"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    style={{
                      maxWidth: 360,
                      width: '100%',
                      padding: '8px 12px',
                      border: '1px solid #cbd5e1',
                      borderRadius: 6,
                      fontSize: 13,
                    }}
                  />
                </div>
              )}
            </div>

            {/* Radio 3: Individual Contacts */}
            <div
              onClick={() => setGroupAction('NONE')}
              style={{
                border: `2px solid ${groupAction === 'NONE' ? '#059669' : '#e2e8f0'}`,
                background: groupAction === 'NONE' ? '#f0fdf4' : '#fff',
                borderRadius: 8,
                padding: '14px 16px',
                marginBottom: 16,
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="radio"
                  name="groupAction"
                  checked={groupAction === 'NONE'}
                  onChange={() => setGroupAction('NONE')}
                />
                <User size={18} color="#059669" />
                <div>
                  <strong style={{ fontSize: 14, color: '#0f172a' }}>Keep as Individual Contacts (No Group)</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    Contacts will be saved individually without any group tag. You can assign them later at any time.
                  </div>
                </div>
              </div>
            </div>

            {/* Consent Source & Opt-in Confirmation */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '14px 16px', marginTop: 14 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#0f172a', marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={consentConfirmed}
                  onChange={(e) => setConsentConfirmed(e.target.checked)}
                />
                <span>Confirm that all contacts have explicitly opted in to receive messages.</span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label style={{ fontSize: 12, color: '#475569', minWidth: 95 }}>Consent Source:</label>
                <input
                  type="text"
                  value={consentSource}
                  onChange={(e) => setConsentSource(e.target.value)}
                  placeholder="e.g. Website Signup, CSV Upload 2026"
                  style={{ flex: 1, padding: '6px 10px', fontSize: 12, border: '1px solid #cbd5e1', borderRadius: 5 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
              <button type="button" className="button button-secondary" onClick={() => setStep(1)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ArrowLeft size={15} /> Back
              </button>
              <button type="button" className="button button-primary" onClick={handleNextStep2} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Next: Review & Import <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: REVIEW & CONFIRM */}
        {step === 3 && (
          <div style={{ padding: '20px' }}>
            <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '16px', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#166534', fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
                <CheckCircle2 size={18} />
                <span>Ready to Import {parsedContacts.length} Contacts</span>
              </div>
              <ul style={{ fontSize: 13, color: '#1e293b', lineHeight: 1.8, margin: 0, paddingLeft: 20 }}>
                <li><b>File:</b> {file?.name}</li>
                <li>
                  <b>Group Destination:</b>{' '}
                  {groupAction === 'NEW' && <span style={{ color: '#059669', fontWeight: 700 }}>New Group: "{newGroupName.trim()}"</span>}
                  {groupAction === 'EXISTING' && (
                    <span style={{ color: '#059669', fontWeight: 700 }}>
                      Existing Group: "{existingGroups.find((g) => (g.id || g.name) === selectedGroupId)?.name || selectedGroupId}"
                    </span>
                  )}
                  {groupAction === 'NONE' && <span style={{ color: '#475569', fontStyle: 'italic' }}>Individual Contacts (No group assigned)</span>}
                </li>
                <li><b>Custom Fields Captured:</b> {columnMapping.customIndices.length} extra attributes saved per contact</li>
                <li><b>Consent Status:</b> Recorded as OPTED_IN ({consentSource || 'CSV Import'})</li>
              </ul>
            </div>

            <p style={{ fontSize: 12, color: '#64748b' }}>
              💡 Contacts will immediately be available in your workspace for WhatsApp broadcasts and Email campaigns.
            </p>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
              <button type="button" className="button button-secondary" disabled={loading} onClick={() => setStep(2)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={loading}
                onClick={handleExecuteImport}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 150, justifyContent: 'center' }}
              >
                {loading ? 'Importing…' : 'Complete Import'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
