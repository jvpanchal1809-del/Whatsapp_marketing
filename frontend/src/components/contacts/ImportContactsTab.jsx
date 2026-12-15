import React, { useState, useRef, useEffect } from 'react'
import {
  CloudUpload,
  FileSpreadsheet,
  Check,
  CheckCheck,
  AlertCircle,
  Download,
  History,
  FolderPlus,
  Users,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Info,
} from 'lucide-react'
import apiClient from '../../api/client'
import { normalizeCsvTable, parseCsvRows } from './CsvImportModal'

const EMAIL_VALUE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function formatPhoneForImport(raw) {
  if (raw === undefined || raw === null) return ''
  let str = String(raw).trim()
  if (!str) return ''

  // 1. Handle scientific notation from Excel (e.g. 9.99854E+09 or 9.99854e+09)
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

  // 5. Extract only digits
  const digits = cleaned.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) {
    return ''
  }

  // 6. Prepend country code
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

export function detectColumns(headers = [], sampleRows = []) {
  const normHeaders = headers.map((h) => (h || '').trim().toLowerCase().replace(/[\s_\-.]+/g, ''))

  const phoneKeywords = [
    'phone', 'phonenumber', 'phoneno', 'mobile', 'mobilenumber', 'mobileno',
    'contactnumber', 'contactno', 'whatsapp', 'whatsappnumber', 'whatsappno',
    'cell', 'cellnumber', 'cellno', 'tel', 'telephone', 'telephonenumber', 'number',
  ]

  const nameKeywords = [
    'name', 'fullname', 'contact', 'contactname', 'customer', 'customername', 'client', 'user', 'person', 'lead',
  ]

  const emailKeywords = ['email', 'emailaddress', 'mail', 'email1']
  const groupKeywords = ['group', 'groupname', 'groupid', 'wacmgroup', 'segment', 'category', 'list']

  let nameIdx = normHeaders.findIndex((h) => nameKeywords.includes(h))
  let phoneIdx = normHeaders.findIndex((h) => phoneKeywords.includes(h))
  let emailIdx = normHeaders.findIndex((h) => emailKeywords.includes(h))
  let groupIdx = normHeaders.findIndex((h) => groupKeywords.includes(h))

  // Smart email data detection so custom headers or subdomain emails are always caught
  const hasEmailData = (idx) => {
    if (idx < 0) return false
    return sampleRows.some((row) => EMAIL_VALUE_REGEX.test(String(row[idx] || '').trim()))
  }

  if (emailIdx < 0 || !hasEmailData(emailIdx)) {
    for (let c = 0; c < headers.length; c++) {
      if (hasEmailData(c)) {
        emailIdx = c
        break
      }
    }
  }

  // Smart check: make sure phoneIdx actually contains digit data, not text like "Yes"/"Verified"
  const hasPhoneData = (idx) => {
    if (idx < 0) return false
    return sampleRows.some((row) => {
      const val = row[idx] || ''
      const cleaned = formatPhoneForImport(val)
      return cleaned && cleaned.replace(/\D/g, '').length >= 7
    })
  }

  if (phoneIdx < 0 || !hasPhoneData(phoneIdx)) {
    // Scan all columns for phone digits
    for (let c = 0; c < headers.length; c++) {
      if (c !== nameIdx && c !== emailIdx && hasPhoneData(c)) {
        phoneIdx = c
        break
      }
    }
  }

  if (nameIdx < 0) {
    nameIdx = normHeaders.findIndex((h, idx) => idx !== phoneIdx && idx !== emailIdx && !/^(sr|srno|sno|serial|serialno|no|id|\d+)$/.test(h))
  }
  if (nameIdx < 0) {
    nameIdx = normHeaders.findIndex((_, idx) => idx !== phoneIdx && idx !== emailIdx)
  }

  return { nameIdx, phoneIdx, emailIdx, groupIdx }
}

export default function ImportContactsTab({ notify, onImportSuccess, existingGroups = [] }) {
  const [step, setStep] = useState(1) // 1: File & Column Mapping, 2: Group Assignment, 3: Confirmation
  const [file, setFile] = useState(null)
  const [batchFiles, setBatchFiles] = useState([])
  const [parsedRows, setParsedRows] = useState([])
  const [headers, setHeaders] = useState([])

  // Column Mappings (indices)
  const [selectedPhoneIdx, setSelectedPhoneIdx] = useState(-1)
  const [selectedNameIdx, setSelectedNameIdx] = useState(-1)
  const [selectedEmailIdx, setSelectedEmailIdx] = useState(-1)
  const [selectedGroupIdx, setSelectedGroupIdx] = useState(-1)

  // Group Assignment State
  const [groupAction, setGroupAction] = useState('EXISTING') // 'EXISTING' | 'NEW' | 'NONE'
  const [selectedGroupId, setSelectedGroupId] = useState(existingGroups[0]?.id || existingGroups[0]?.name || '')
  const [newGroupName, setNewGroupName] = useState('')
  const [consentConfirmed, setConsentConfirmed] = useState(true)

  // Status & Duplicate Guard
  const [fileType, setFileType] = useState('csv') // 'csv' | 'xlsx'
  const [worksheets, setWorksheets] = useState([])
  const [selectedSheet, setSelectedSheet] = useState('')
  const [headerRowIndex, setHeaderRowIndex] = useState(1)
  const [xlsxTotalRows, setXlsxTotalRows] = useState(0)
  const [inspectingXlsx, setInspectingXlsx] = useState(false)
  const [duplicateMode, setDuplicateMode] = useState('SKIP') // 'SKIP' | 'UPDATE'
  const [restoreTrashed, setRestoreTrashed] = useState(false)
  const [duplicateCheck, setDuplicateCheck] = useState(null)
  const [checkingDuplicates, setCheckingDuplicates] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [importProgress, setImportProgress] = useState(0)
  const [importResult, setImportResult] = useState(null)
  const [importHistory, setImportHistory] = useState([])
  const [showHistory, setShowHistory] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)

  const loadImportHistory = async () => {
    try {
      const res = await apiClient.get('/contacts/import-history')
      setImportHistory(res.data?.data?.jobs || [])
    } catch {
      // Ignore silent history fetch failures
    }
  }

  useEffect(() => {
    loadImportHistory()
  }, [])

  const inspectXlsxFile = async (selectedFile, nextSheet = '', nextHeaderRow = null) => {
    setInspectingXlsx(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', selectedFile)
      if (nextSheet) fd.append('sheetName', nextSheet)
      if (nextHeaderRow) fd.append('headerRowIndex', String(nextHeaderRow))
      const res = await apiClient.post('/contacts/import-xlsx/inspect', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const info = res.data?.data
      if (!info || !info.headers?.length) {
        setError('No readable headers or rows found in this Excel worksheet.')
        return
      }
      setWorksheets(info.worksheets || [])
      setSelectedSheet(info.selectedSheet || '')
      setHeaderRowIndex(info.headerRowNumber || 1)
      setXlsxTotalRows(Math.max(0, (info.totalSheetRows || 0) - (info.headerRowNumber || 1)))
      setHeaders(info.headers)
      setParsedRows(info.sampleRows || [])
      const detected = detectColumns(info.headers, info.sampleRows || [])
      setSelectedPhoneIdx(detected.phoneIdx >= 0 ? detected.phoneIdx : -1)
      setSelectedNameIdx(detected.nameIdx >= 0 ? detected.nameIdx : -1)
      setSelectedEmailIdx(detected.emailIdx >= 0 ? detected.emailIdx : -1)
      setSelectedGroupIdx(detected.groupIdx >= 0 ? detected.groupIdx : -1)
    } catch (err) {
      setError(err.response?.data?.message || `Failed to inspect Excel workbook: ${err.message}`)
    } finally {
      setInspectingXlsx(false)
    }
  }

  const handleFileChange = async (e) => {
    setError('')
    const selectedList = Array.from(e.target.files || []).slice(0, 10)
    if (!selectedList.length) return
    setBatchFiles(selectedList)
    const selectedFile = selectedList[0]
    setFile(selectedFile)

    if (selectedList.length > 1) {
      setFileType('xlsx-batch')
      setWorksheets([])
      setSelectedSheet('')
      setHeaderRowIndex(1)
      setXlsxTotalRows(0)
      setHeaders([])
      setParsedRows([])
      // Inspect first xlsx if available so user can still preview sample headers cleanly
      if (/\.xlsx$/i.test(selectedFile.name || '')) {
        await inspectXlsxFile(selectedFile)
      }
      return
    }

    const isXlsx = /\.xlsx$/i.test(selectedFile.name || '')
    setFileType(isXlsx ? 'xlsx' : 'csv')
    if (isXlsx) {
      await inspectXlsxFile(selectedFile)
      return
    }

    setWorksheets([])
    setSelectedSheet('')
    setHeaderRowIndex(1)
    setXlsxTotalRows(0)
    try {
      const text = await selectedFile.text()
      const { headers: headerRow, dataRows } = normalizeCsvTable(parseCsvRows(text))
      if (!headerRow.length || !dataRows.length) {
        setError('CSV must contain at least 1 contact record.')
        return
      }
      setHeaders(headerRow)
      setParsedRows(dataRows)

      const detected = detectColumns(headerRow, dataRows.slice(0, 5))
      setSelectedPhoneIdx(detected.phoneIdx >= 0 ? detected.phoneIdx : -1)
      setSelectedNameIdx(detected.nameIdx >= 0 ? detected.nameIdx : -1)
      setSelectedEmailIdx(detected.emailIdx >= 0 ? detected.emailIdx : -1)
      setSelectedGroupIdx(detected.groupIdx >= 0 ? detected.groupIdx : -1)
    } catch (err) {
      setError(`Failed to read CSV: ${err.message || 'Check file encoding'}`)
    }
  }

  // Compute standard and custom columns based on current mappings
  const standardIndices = new Set([selectedNameIdx, selectedPhoneIdx, selectedEmailIdx, selectedGroupIdx].filter((idx) => idx >= 0))
  const customFieldKeys = headers.filter((_, idx) => !standardIndices.has(idx)).map((h) => h.trim())

  // Generate preview of first 5 rows with current mappings
  const previewContacts = parsedRows.slice(0, 5).map((row, rIdx) => {
    const rawPhone = selectedPhoneIdx >= 0 ? (row[selectedPhoneIdx] || '').trim() : ''
    const formattedPhone = rawPhone ? formatPhoneForImport(rawPhone) : ''
    const emailVal = selectedEmailIdx >= 0 && row[selectedEmailIdx]?.trim() ? row[selectedEmailIdx].trim() : ''
    const rawName = selectedNameIdx >= 0 && row[selectedNameIdx]?.trim() ? row[selectedNameIdx].trim() : ''
    const nameVal = rawName || (emailVal ? emailVal.split('@')[0] : `Contact ${rIdx + 1}`)

    const custom = {}
    headers.forEach((colName, cIdx) => {
      if (!standardIndices.has(cIdx) && row[cIdx]?.trim()) {
        custom[colName.trim()] = row[cIdx].trim()
      }
    })

    return {
      name: nameVal,
      phone: formattedPhone || rawPhone || '',
      isPhoneValid: Boolean(formattedPhone),
      isPhoneMissing: !rawPhone,
      email: emailVal,
      customFields: custom,
    }
  })

  const buildContactsPayload = () => {
    let skippedInvalid = 0
    const contactsPayload = parsedRows.map((row, idx) => {
      const rawPhone = selectedPhoneIdx >= 0 ? (row[selectedPhoneIdx] || '') : ''
      const cleanedPhone = rawPhone ? formatPhoneForImport(rawPhone) : ''

      const emailVal = selectedEmailIdx >= 0 && row[selectedEmailIdx]?.trim() ? row[selectedEmailIdx].trim() : ''
      const rawName = selectedNameIdx >= 0 && row[selectedNameIdx]?.trim() ? row[selectedNameIdx].trim() : ''
      const rowGroup = selectedGroupIdx >= 0 && row[selectedGroupIdx]?.trim() ? row[selectedGroupIdx].trim() : undefined

      const custom = {}
      headers.forEach((colName, cIdx) => {
        if (!standardIndices.has(cIdx) && row[cIdx]?.trim()) {
          const safeKey = colName.trim().replace(/[^\w\s-]/g, '').trim()
          custom[safeKey] = row[cIdx].trim()
        }
      })

      if (!rawName && !emailVal && !cleanedPhone && Object.keys(custom).length === 0) {
        skippedInvalid++
        return null
      }

      const nameVal = rawName || (emailVal ? emailVal.split('@')[0] : `Contact ${idx + 1}`)

      return {
        name: nameVal,
        phone: cleanedPhone || '',
        email: emailVal,
        groupId: rowGroup,
        customFields: custom,
        consentConfirmed: true,
        consentSource: 'CSV Import',
      }
    }).filter(Boolean)

    return { contactsPayload, skippedInvalid }
  }

  const handleEnterReviewStep = async () => {
    setError('')
    setStep(3)
    if (fileType === 'xlsx' || fileType === 'xlsx-batch') {
      setDuplicateCheck(null)
      return
    }
    const { contactsPayload } = buildContactsPayload()
    if (!contactsPayload.length) return
    setCheckingDuplicates(true)
    try {
      const res = await apiClient.post('/contacts/check-duplicates', { contacts: contactsPayload })
      setDuplicateCheck(res.data?.data || null)
    } catch {
      setDuplicateCheck(null)
    } finally {
      setCheckingDuplicates(false)
    }
  }

  const handleCompleteImport = async () => {
    if (!parsedRows.length && fileType !== 'xlsx' && fileType !== 'xlsx-batch') return
    setIsSubmitting(true)
    setImportProgress(25)
    setError('')

    try {
      let data = {}
      let skippedInvalid = 0

      if (fileType === 'xlsx-batch' && batchFiles.length > 1) {
        setImportProgress(45)
        const fd = new FormData()
        batchFiles.forEach((bf) => fd.append('files', bf))
        fd.append('consentConfirmed', 'true')
        fd.append('consentSource', 'Multi-Excel Batch Import')
        fd.append('groupAction', groupAction)
        if (groupAction === 'EXISTING' && selectedGroupId) fd.append('existingGroupId', selectedGroupId)
        if (groupAction === 'NEW' && newGroupName.trim()) fd.append('newGroupName', newGroupName.trim())
        fd.append('duplicateMode', duplicateMode)
        fd.append('restoreTrashed', String(restoreTrashed))

        const res = await apiClient.post('/contacts/import-xlsx-batch', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (evt) => {
            if (evt.total) setImportProgress(Math.min(85, Math.round((evt.loaded / evt.total) * 70) + 15))
          },
        })
        data = res.data?.data || {}
      } else if (fileType === 'xlsx' && file) {
        setImportProgress(45)
        const fd = new FormData()
        fd.append('file', file)
        fd.append('sheetName', selectedSheet)
        fd.append('headerRowIndex', String(headerRowIndex || 1))
        fd.append('nameCol', String(selectedNameIdx))
        fd.append('phoneCol', String(selectedPhoneIdx))
        fd.append('emailCol', String(selectedEmailIdx))
        fd.append('groupCol', String(selectedGroupIdx))
        fd.append('consentConfirmed', 'true')
        fd.append('consentSource', 'Excel Import')
        fd.append('groupAction', groupAction)
        if (groupAction === 'EXISTING' && selectedGroupId) fd.append('existingGroupId', selectedGroupId)
        if (groupAction === 'NEW' && newGroupName.trim()) fd.append('newGroupName', newGroupName.trim())
        fd.append('duplicateMode', duplicateMode)
        fd.append('restoreTrashed', String(restoreTrashed))

        const res = await apiClient.post('/contacts/import-xlsx', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (evt) => {
            if (evt.total) setImportProgress(Math.min(85, Math.round((evt.loaded / evt.total) * 70) + 15))
          },
        })
        data = res.data?.data || {}
      } else {
        const built = buildContactsPayload()
        skippedInvalid = built.skippedInvalid
        const contactsPayload = built.contactsPayload

        if (!contactsPayload.length) {
          setError('No non-empty contact rows were found in this CSV file.')
          setIsSubmitting(false)
          setImportProgress(0)
          return
        }

        setImportProgress(60)
        const res = await apiClient.post('/contacts/import', {
          contacts: contactsPayload,
          filename: file?.name || 'csv-import.csv',
          consentConfirmed: true,
          consentSource: 'CSV Import',
          groupAction,
          existingGroupId: groupAction === 'EXISTING' ? selectedGroupId : undefined,
          newGroupName: groupAction === 'NEW' ? newGroupName.trim() : undefined,
          duplicateMode,
          restoreTrashed,
        })
        data = res.data?.data || {}
      }

      setImportProgress(100)
      const importedCount = data.imported ?? 0
      setImportResult({
        ...data,
        skippedInvalid: skippedInvalid + (data.failed || 0),
        importedCount,
      })
      notify(`Import complete: ${importedCount} contact(s) processed${data.skipped ? `, ${data.skipped} skipped` : ''}.`)
      loadImportHistory()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to complete contact import.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDownloadErrorsCsv = async (jobId) => {
    if (!jobId) return
    try {
      const res = await apiClient.get(`/contacts/import-history/${jobId}/errors.csv`, { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `import-errors-${jobId}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    } catch {
      notify?.('Could not download import error CSV.')
    }
  }

  const resetAll = () => {
    setStep(1)
    setFile(null)
    setBatchFiles([])
    setFileType('csv')
    setWorksheets([])
    setSelectedSheet('')
    setHeaderRowIndex(1)
    setXlsxTotalRows(0)
    setParsedRows([])
    setHeaders([])
    setSelectedPhoneIdx(-1)
    setSelectedNameIdx(-1)
    setSelectedEmailIdx(-1)
    setSelectedGroupIdx(-1)
    setDuplicateCheck(null)
    setDuplicateMode('SKIP')
    setRestoreTrashed(false)
    setImportProgress(0)
    setImportResult(null)
    setError('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#0f172a' }}>Import Contacts (CSV &amp; Excel .xlsx)</h1>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => { setShowHistory((v) => !v); loadImportHistory() }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px' }}
          >
            <History size={15} /> Import History ({importHistory.length})
          </button>
          <a
            href="/contacts_sample_template.csv"
            download="contacts_sample_template.csv"
            className="button button-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', padding: '8px 16px' }}
          >
            <FileSpreadsheet size={16} /> Download Sample CSV
          </a>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '12px 16px', borderRadius: 8, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
          {step > 1 && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => { setError(''); setStep(1); }}
              style={{ fontSize: 12, padding: '4px 12px', background: '#fff', borderColor: '#fca5a5', color: '#b91c1c' }}
            >
              <ArrowLeft size={13} style={{ marginRight: 4 }} /> Go back to Step 1 to change column
            </button>
          )}
        </div>
      )}

      {/* Success View */}
      {importResult ? (
        <div className="panel" style={{ padding: '40px 30px', textAlign: 'center', borderRadius: 12 }}>
          <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#dcfce7', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
            <CheckCheck size={28} />
          </div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>Import Completed!</h2>
          <p style={{ fontSize: 14, color: '#64748b', maxWidth: 640, margin: '0 auto 24px', lineHeight: 1.6 }}>
            <strong>{importResult.importedCount ?? 0}</strong> contact(s) processed cleanly ({importResult.newlyCreated || 0} created, {importResult.updated || 0} updated, {importResult.restored || 0} restored).
            {importResult.skippedSameEmail ? ` • ${importResult.skippedSameEmail} skipped (Same Email)` : ''}
            {importResult.skippedSamePhone ? ` • ${importResult.skippedSamePhone} skipped (Same Phone)` : ''}
            {importResult.skippedBothMatched ? ` • ${importResult.skippedBothMatched} skipped (Same Email & Phone)` : ''}
            {importResult.skippedInTrash ? ` • ${importResult.skippedInTrash} in Trash skipped` : ''}
            {importResult.failed ? ` • ${importResult.failed} invalid rows` : ''}
            {importResult.skippedSuppressed ? ` • ${importResult.skippedSuppressed} suppression-protected` : ''}
          </p>

          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            {importResult.jobId && importResult.rowErrorsCount > 0 && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => handleDownloadErrorsCsv(importResult.jobId)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, borderColor: '#fca5a5', color: '#b91c1c' }}
              >
                <Download size={15} /> Download Audit / Skip CSV ({importResult.rowErrorsCount})
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={resetAll}
            >
              Import Another File
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => onImportSuccess?.(importResult)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              Go to All Contacts <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : (
        <div className="panel" style={{ padding: '24px 28px', borderRadius: 12 }}>
          {/* Step Progress Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 28, position: 'relative' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: step >= 1 ? '#2563eb' : '#94a3b8',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: step >= 1 ? '#eff6ff' : '#f1f5f9', border: `2px solid ${step >= 1 ? '#2563eb' : '#cbd5e1'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                1
              </div>
              <span>1. File & Column Mapping</span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: step >= 2 ? '#2563eb' : '#94a3b8',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: step >= 2 ? '#eff6ff' : '#f1f5f9', border: `2px solid ${step >= 2 ? '#2563eb' : '#cbd5e1'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                2
              </div>
              <span>2. Group Options</span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: step >= 3 ? '#2563eb' : '#94a3b8',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: step >= 3 ? '#eff6ff' : '#f1f5f9', border: `2px solid ${step >= 3 ? '#2563eb' : '#cbd5e1'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                3
              </div>
              <span>3. Review & Import</span>
            </div>
          </div>

          {/* Step 1: File Upload & Column Mapping */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div
                style={{
                  border: '2px dashed #cbd5e1',
                  borderRadius: 12,
                  padding: '36px 20px',
                  textAlign: 'center',
                  background: file ? '#f8fafc' : '#ffffff',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                />
                <CloudUpload size={36} color={file ? '#2563eb' : '#94a3b8'} style={{ margin: '0 auto 10px' }} />
                {batchFiles.length > 1 ? (
                  <div>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>{batchFiles.length} Excel / CSV Files Selected</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                      {batchFiles.map((f) => f.name).join(' • ')}
                    </p>
                    <span style={{ fontSize: 12, color: '#0f766e', fontWeight: 600, marginTop: 8, display: 'inline-block' }}>
                      Multi-file deduplication active: Same user with different Email or Phone will be added; identical Email or Phone will be skipped.
                    </span>
                  </div>
                ) : file ? (
                  <div>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>{file.name}</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                      {(file.size / 1024).toFixed(1)} KB &bull; {fileType === 'xlsx' ? `${xlsxTotalRows || parsedRows.length} Excel rows detected` : `${parsedRows.length} contacts found`}
                    </p>
                    <span style={{ fontSize: 12, color: '#2563eb', fontWeight: 600, marginTop: 8, display: 'inline-block' }}>
                      Click to choose single or multiple CSV / Excel (.xlsx) files
                    </span>
                  </div>
                ) : (
                  <div>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>Click to upload 1 or Multiple CSV / Excel (.xlsx) Files</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                      Upload up to 10 workbooks at once — identical names with different emails/phones are kept separately; duplicate emails or phones are skipped cleanly.
                    </p>
                  </div>
                )}
              </div>

              {fileType === 'xlsx-batch' && batchFiles.length > 1 && (
                <div style={{ padding: 14, borderRadius: 10, border: '1px solid #bbf7d0', background: '#f0fdf4', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ fontSize: 13, color: '#14532d' }}>
                    <strong>{batchFiles.length} files queued:</strong> Columns are auto-detected per workbook/CSV during streaming merge.
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="button button-secondary" onClick={resetAll}>Cancel</button>
                    <button type="button" className="button button-primary" onClick={() => { setError(''); setStep(2) }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      Continue to Group Options <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
              )}

              {fileType === 'xlsx' && worksheets.length > 0 && (
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', padding: 14, borderRadius: 10, border: '1px solid #bfdbfe', background: '#eff6ff', alignItems: 'flex-end' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#1e3a8a', minWidth: 200 }}>
                    <span>Excel Worksheet</span>
                    <select
                      value={selectedSheet}
                      disabled={inspectingXlsx}
                      onChange={(e) => {
                        const nextWs = e.target.value
                        setSelectedSheet(nextWs)
                        if (file) inspectXlsxFile(file, nextWs, headerRowIndex)
                      }}
                      style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #93c5fd', background: '#fff' }}
                    >
                      {worksheets.map((ws) => (
                        <option key={ws.name} value={ws.name}>{ws.name} ({ws.rowCount} rows)</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#1e3a8a', width: 150 }}>
                    <span>Header Row #</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={headerRowIndex}
                      disabled={inspectingXlsx}
                      onChange={(e) => {
                        const nextHr = Math.max(1, Number(e.target.value) || 1)
                        setHeaderRowIndex(nextHr)
                        if (file) inspectXlsxFile(file, selectedSheet, nextHr)
                      }}
                      style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #93c5fd', background: '#fff' }}
                    />
                  </label>
                  {inspectingXlsx && <span style={{ fontSize: 12, color: '#1d4ed8', fontWeight: 600 }}>Inspecting Excel stream…</span>}
                </div>
              )}

              {parsedRows.length > 0 && (
                <div>
                  {/* Column Mapping Selectors (Phone is optional) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                      gap: 12,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: 10,
                      padding: 14,
                      marginBottom: 16,
                    }}
                  >
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
                      <span>Name Column</span>
                      <select
                        value={selectedNameIdx}
                        onChange={(e) => setSelectedNameIdx(Number(e.target.value))}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                      >
                        <option value={-1}>-- Auto / Fallback Name --</option>
                        {headers.map((h, i) => (
                          <option key={`name-${i}`} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
                      <span>Phone Column (Optional)</span>
                      <select
                        value={selectedPhoneIdx}
                        onChange={(e) => setSelectedPhoneIdx(Number(e.target.value))}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                      >
                        <option value={-1}>-- No Phone Column --</option>
                        {headers.map((h, i) => (
                          <option key={`phone-${i}`} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
                      <span>Email Column (Optional)</span>
                      <select
                        value={selectedEmailIdx}
                        onChange={(e) => setSelectedEmailIdx(Number(e.target.value))}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                      >
                        <option value={-1}>-- No Email Column --</option>
                        {headers.map((h, i) => (
                          <option key={`email-${i}`} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
                      <span>Group Column (Optional)</span>
                      <select
                        value={selectedGroupIdx}
                        onChange={(e) => setSelectedGroupIdx(Number(e.target.value))}
                        style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                      >
                        <option value={-1}>-- No Group Column --</option>
                        {headers.map((h, i) => (
                          <option key={`group-${i}`} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Live Table Preview */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' }}>Live Column Preview (First 5 Rows)</h3>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                        Phone numbers are optional — contacts without a phone number still import with Email &amp; custom fields.
                      </p>
                    </div>
                    {customFieldKeys.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {customFieldKeys.map((k) => (
                          <span
                            key={k}
                            style={{
                              fontSize: 11,
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontFamily: 'monospace',
                              fontWeight: 600,
                            }}
                          >
                            &#123;&#123;{k}&#125;&#125;
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Phone (Formatted)</th>
                          <th>Email</th>
                          {customFieldKeys.map((k) => (
                            <th key={k}>{k}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {previewContacts.map((c, idx) => (
                          <tr key={idx}>
                            <td><strong>{c.name}</strong></td>
                            <td className="phone-cell">
                              {c.isPhoneMissing ? (
                                <span style={{ color: '#94a3b8' }}>—</span>
                              ) : c.isPhoneValid ? (
                                <span style={{ color: '#059669', fontWeight: 600 }}>{c.phone}</span>
                              ) : (
                                <span style={{ color: '#d97706', fontWeight: 600, fontSize: 12 }}>{c.phone} (skipped)</span>
                              )}
                            </td>
                            <td>{c.email || <span style={{ color: '#94a3b8' }}>—</span>}</td>
                            {customFieldKeys.map((k) => (
                              <td key={k}>{c.customFields[k] || <span style={{ color: '#94a3b8' }}>—</span>}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={resetAll}
                      style={{ padding: '8px 18px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => { setError(''); setStep(2) }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 20px' }}
                    >
                      Continue to Group Options <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 2: Group Assignment */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                  Organize Imported Contacts into Groups
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                  Decide whether all imported contacts should be assigned to a specific group or imported individually.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Option 1: Existing Group */}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '16px 18px',
                    border: `1px solid ${groupAction === 'EXISTING' ? '#2563eb' : '#e2e8f0'}`,
                    borderRadius: 10,
                    background: groupAction === 'EXISTING' ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="groupOption"
                    checked={groupAction === 'EXISTING'}
                    onChange={() => setGroupAction('EXISTING')}
                    style={{ marginTop: 3 }}
                  />
                  <div style={{ flex: 1 }}>
                    <strong style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>Add to Existing Group</strong>
                    <span style={{ fontSize: 12, color: '#64748b' }}>Append these contacts into a previously created audience segment.</span>

                    {groupAction === 'EXISTING' && (
                      <div style={{ marginTop: 10 }}>
                        <select
                          value={selectedGroupId}
                          onChange={(e) => setSelectedGroupId(e.target.value)}
                          style={{ maxWidth: 360, width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        >
                          {existingGroups.map((g) => (
                            <option key={g.id || g.name} value={g.id || g.name}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </label>

                {/* Option 2: New Group */}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '16px 18px',
                    border: `1px solid ${groupAction === 'NEW' ? '#2563eb' : '#e2e8f0'}`,
                    borderRadius: 10,
                    background: groupAction === 'NEW' ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="groupOption"
                    checked={groupAction === 'NEW'}
                    onChange={() => setGroupAction('NEW')}
                    style={{ marginTop: 3 }}
                  />
                  <div style={{ flex: 1 }}>
                    <strong style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>Create New Group for this Batch</strong>
                    <span style={{ fontSize: 12, color: '#64748b' }}>Instantly create a fresh group segment and assign all contacts to it.</span>

                    {groupAction === 'NEW' && (
                      <div style={{ marginTop: 10 }}>
                        <input
                          placeholder="e.g. Surat Exhibition 2026, Retail VIPs"
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                          required={groupAction === 'NEW'}
                          style={{ maxWidth: 360, width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                      </div>
                    )}
                  </div>
                </label>

                {/* Option 3: Individual Contacts */}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '16px 18px',
                    border: `1px solid ${groupAction === 'NONE' ? '#2563eb' : '#e2e8f0'}`,
                    borderRadius: 10,
                    background: groupAction === 'NONE' ? '#eff6ff' : '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="groupOption"
                    checked={groupAction === 'NONE'}
                    onChange={() => setGroupAction('NONE')}
                    style={{ marginTop: 3 }}
                  />
                  <div style={{ flex: 1 }}>
                    <strong style={{ display: 'block', fontSize: 14, color: '#0f172a' }}>Individual Contacts (No Group)</strong>
                    <span style={{ fontSize: 12, color: '#64748b' }}>Save contacts individually without attaching them to any group.</span>
                  </div>
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setStep(1)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <ArrowLeft size={15} /> Back
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={groupAction === 'NEW' && !newGroupName.trim()}
                  onClick={handleEnterReviewStep}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 20px' }}
                >
                  Review &amp; Check Duplicates <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Review & Complete Import */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                  Ready to Complete Import
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                  Please review the batch summary before adding contacts to your workspace.
                </p>
              </div>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '20px 24px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
                  <div>
                    <span style={{ fontSize: 12, color: '#64748b', display: 'block' }}>File(s)</span>
                    <strong style={{ fontSize: 14, color: '#0f172a' }}>
                      {batchFiles.length > 1 ? `${batchFiles.length} files (${batchFiles.map((f) => f.name).join(', ')})` : file?.name}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: 12, color: '#64748b', display: 'block' }}>Total Contacts</span>
                    <strong style={{ fontSize: 14, color: '#059669' }}>
                      {fileType === 'xlsx-batch' ? 'Streaming Multi-File Parse' : `${fileType === 'xlsx' ? (xlsxTotalRows || parsedRows.length) : parsedRows.length} contacts`}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: 12, color: '#64748b', display: 'block' }}>Group Destination</span>
                    <strong style={{ fontSize: 14, color: '#2563eb' }}>
                      {groupAction === 'NEW' ? `New: "${newGroupName}"` : groupAction === 'EXISTING' ? `Existing: "${selectedGroupId}"` : 'Individual (No group)'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ fontSize: 12, color: '#64748b', display: 'block' }}>Custom Columns</span>
                    <strong style={{ fontSize: 14, color: '#7c3aed' }}>
                      {customFieldKeys.length} extra {customFieldKeys.length === 1 ? 'attribute' : 'attributes'}
                    </strong>
                  </div>
                </div>

                <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
                    Duplicate Protection Check
                  </div>
                  {checkingDuplicates ? (
                    <div style={{ fontSize: 12.5, color: '#64748b' }}>Scanning workspace &amp; Trash for duplicate phones/emails…</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {fileType === 'xlsx-batch' ? (
                        <div style={{ fontSize: 12.5, color: '#0f766e', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: 10, borderRadius: 8 }}>
                          All <strong>{batchFiles.length}</strong> files will be merged cleanly: contacts sharing the same Name with different Email/Phone are ALL imported; any exact matching Email or Phone is strictly deduplicated and logged.
                        </div>
                      ) : fileType === 'xlsx' ? (
                        <div style={{ fontSize: 12.5, color: '#475569' }}>
                          Native Excel (.xlsx) workbook rows from worksheet <strong>{selectedSheet}</strong> will be deduplicated &amp; suppression-checked during streaming import.
                        </div>
                      ) : duplicateCheck ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12.5 }}>
                          <span style={{ padding: '4px 10px', borderRadius: 999, background: '#dcfce7', color: '#166534', fontWeight: 700 }}>
                            {duplicateCheck.newCount} Brand-New Contact(s)
                          </span>
                          {duplicateCheck.existingCount > 0 && (
                            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 700 }}>
                              {duplicateCheck.existingCount} Already Exist in Workspace
                            </span>
                          )}
                          {duplicateCheck.inTrashCount > 0 && (
                            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#fee2e2', color: '#991b1b', fontWeight: 700 }}>
                              {duplicateCheck.inTrashCount} Deleted in Trash
                            </span>
                          )}
                          {duplicateCheck.inFileDuplicates > 0 && (
                            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#f1f5f9', color: '#475569', fontWeight: 700 }}>
                              {duplicateCheck.inFileDuplicates} Duplicate Row(s) Inside CSV
                            </span>
                          )}
                        </div>
                      ) : null}

                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12.5 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: duplicateMode === 'SKIP' ? 700 : 500 }}>
                          <input
                            type="radio"
                            name="duplicateMode"
                            checked={duplicateMode === 'SKIP'}
                            onChange={() => setDuplicateMode('SKIP')}
                          />
                          Skip Duplicates — Only Upload New Contacts (Recommended)
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: duplicateMode === 'UPDATE' ? 700 : 500 }}>
                          <input
                            type="radio"
                            name="duplicateMode"
                            checked={duplicateMode === 'UPDATE'}
                            onChange={() => setDuplicateMode('UPDATE')}
                          />
                          Update &amp; Merge Groups for Existing Contacts
                        </label>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5, color: '#475569' }}>
                        <input
                          type="checkbox"
                          checked={restoreTrashed}
                          onChange={(e) => setRestoreTrashed(e.target.checked)}
                        />
                        Restore matching contacts found in Trash (preserves SuppressionList OPTED_OUT protection)
                      </label>
                    </div>
                  )}
                </div>

                <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #e2e8f0' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 13, color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={consentConfirmed}
                      onChange={(e) => setConsentConfirmed(e.target.checked)}
                      required
                    />
                    <span>I confirm these contacts explicitly consented to receive WhatsApp & Email communications.</span>
                  </label>
                </div>
              </div>

              {isSubmitting && (
                <div style={{ background: '#eff6ff', borderRadius: 8, padding: 10, border: '1px solid #bfdbfe' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4, color: '#1e3a8a', fontWeight: 600 }}>
                    <span>Processing &amp; validating rows…</span>
                    <span>{importProgress}%</span>
                  </div>
                  <div style={{ height: 6, background: '#dbeafe', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ width: `${importProgress}%`, height: '100%', background: '#2563eb', transition: 'width 0.25s ease' }} />
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setStep(2)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <ArrowLeft size={15} /> Back
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={
                    !consentConfirmed ||
                    isSubmitting ||
                    (fileType === 'csv' && duplicateMode === 'SKIP' && duplicateCheck && duplicateCheck.newCount === 0)
                  }
                  onClick={handleCompleteImport}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 24px', fontSize: 14 }}
                >
                  {isSubmitting ? (
                    <>Importing Contacts...</>
                  ) : duplicateMode === 'SKIP' && duplicateCheck && fileType === 'csv' ? (
                    <>
                      <CheckCheck size={16} /> Import {duplicateCheck.newCount} New Contact(s)
                    </>
                  ) : (
                    <>
                      <CheckCheck size={16} /> Complete Import ({fileType === 'xlsx' ? (xlsxTotalRows || parsedRows.length) : parsedRows.length} Rows)
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showHistory && (
        <div className="panel" style={{ padding: 20, borderRadius: 12 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
            Recent Contact Import Jobs
          </h3>
          {importHistory.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>No contact import jobs recorded yet.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>File</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Updated</th>
                    <th>Duplicates</th>
                    <th>Failed / Notes</th>
                    <th>Error CSV</th>
                  </tr>
                </thead>
                <tbody>
                  {importHistory.map((job) => (
                    <tr key={job._id}>
                      <td style={{ fontSize: 12 }}>{new Date(job.createdAt).toLocaleString()}</td>
                      <td>
                        <strong>{job.filename}</strong>
                        {job.worksheetName ? <div style={{ fontSize: 11, color: '#64748b' }}>Sheet: {job.worksheetName}</div> : null}
                      </td>
                      <td><span className="badge badge-neutral">{String(job.fileType || 'csv').toUpperCase()}</span></td>
                      <td><span className="badge badge-neutral">{job.status}</span></td>
                      <td>{job.newlyCreatedCount || 0}</td>
                      <td>{job.updatedCount || 0}</td>
                      <td>{job.skippedDuplicateCount || 0}</td>
                      <td>{job.failedCount || 0}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 11.5, padding: '4px 10px' }}
                          onClick={() => handleDownloadErrorsCsv(job._id)}
                        >
                          <Download size={12} /> Error CSV
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
