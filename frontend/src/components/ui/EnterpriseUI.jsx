import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  HelpCircle,
  Inbox,
  Info,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'

const STATUS_STYLES = {
  SUCCESS: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  COMPLETED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  CONNECTED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  VERIFIED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  PUBLISHED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  WINNER_SELECTED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  APPROVED: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },
  OPTED_IN: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0', dot: '#10b981' },

  RUNNING: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  PROCESSING: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  IN_PROGRESS: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  OPEN: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  NEW: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  INFO: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },
  LOCAL_FALLBACK: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe', dot: '#3b82f6' },

  SCHEDULED: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  PENDING: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  PENDING_APPROVAL: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  WARNING: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  PAUSED: { bg: '#fff7ed', fg: '#c2410c', border: '#fed7aa', dot: '#f97316' },
  WAITING: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },
  PARTIALLY_COMPLETED: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a', dot: '#f59e0b' },

  FAILED: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca', dot: '#ef4444' },
  ERROR: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca', dot: '#ef4444' },
  DISCONNECTED: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca', dot: '#ef4444' },
  OPTED_OUT: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca', dot: '#ef4444' },
  SUPPRESSED: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca', dot: '#ef4444' },
  CANCELLED: { bg: '#f8fafc', fg: '#475569', border: '#cbd5e1', dot: '#94a3b8' },

  DRAFT: { bg: '#f8fafc', fg: '#475569', border: '#cbd5e1', dot: '#94a3b8' },
  INCONCLUSIVE: { bg: '#f8fafc', fg: '#475569', border: '#cbd5e1', dot: '#64748b' },
  RESOLVED: { bg: '#f0fdf4', fg: '#15803d', border: '#bbf7d0', dot: '#22c55e' },
  CLOSED: { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1', dot: '#64748b' },
}

export function StatusBadge({ status, label, size = 'sm' }) {
  const key = String(status || 'DRAFT').toUpperCase()
  const palette = STATUS_STYLES[key] || STATUS_STYLES.DRAFT
  return (
    <span
      className="gaxis-status-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: size === 'xs' ? '2px 7px' : '3px 9px',
        borderRadius: 999,
        fontSize: size === 'xs' ? 10.5 : 11,
        fontWeight: 700,
        letterSpacing: 0.2,
        background: palette.bg,
        color: palette.fg,
        border: `1px solid ${palette.border}`,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: palette.dot, flexShrink: 0 }} />
      {label || String(status || '').replace(/_/g, ' ')}
    </span>
  )
}

export function HelpTooltip({ text }) {
  if (!text) return null
  return (
    <span title={text} aria-label={text} style={{ display: 'inline-flex', alignItems: 'center', color: '#64748b', cursor: 'help', verticalAlign: 'middle' }}>
      <HelpCircle size={13} />
    </span>
  )
}

export function PageHeader({ eyebrow, title, description, subtitle, breadcrumbs = [], actions }) {
  const desc = description ?? subtitle
  return (
    <header className="gaxis-page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14, marginBottom: 18 }}>
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        {breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#64748b', marginBottom: 4 }}>
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span>/</span>}
                <span style={{ fontWeight: i === breadcrumbs.length - 1 ? 600 : 400, color: i === breadcrumbs.length - 1 ? '#334155' : '#64748b' }}>
                  {b}
                </span>
              </React.Fragment>
            ))}
          </nav>
        )}
        {eyebrow && <p className="eyebrow" style={{ marginBottom: 4 }}>{eyebrow}</p>}
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a', fontFamily: 'Manrope, DM Sans, sans-serif', letterSpacing: '-0.4px' }}>
          {title}
        </h1>
        {desc && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>{desc}</p>}
      </div>
      {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{actions}</div>}
    </header>
  )
}

export function MetricCard({ label, value, subtitle, detail, icon: Icon, tone = 'neutral', tooltip, onClick, actionLabel }) {
  const sub = subtitle ?? detail
  const toneColors = {
    green: { bg: '#ecfdf5', fg: '#0d9f6e', accent: '#10b981', border: '#a7f3d0' },
    blue: { bg: '#eff6ff', fg: '#2563eb', accent: '#3b82f6', border: '#bfdbfe' },
    violet: { bg: '#f5f3ff', fg: '#7c3aed', accent: '#8b5cf6', border: '#ddd6fe' },
    slate: { bg: '#f1f5f9', fg: '#475569', accent: '#64748b', border: '#cbd5e1' },
    amber: { bg: '#fffbeb', fg: '#d97706', accent: '#f59e0b', border: '#fde68a' },
    red: { bg: '#fef2f2', fg: '#dc2626', accent: '#ef4444', border: '#fecaca' },
    neutral: { bg: '#f1f5f9', fg: '#475569', accent: '#94a3b8', border: '#cbd5e1' },
  }
  const t = toneColors[tone] || toneColors.neutral
  const interactiveProps = onClick
    ? {
        role: 'button',
        tabIndex: 0,
        onKeyDown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onClick()
          }
        },
      }
    : {}

  return (
    <article
      onClick={onClick}
      {...interactiveProps}
      className={`panel gaxis-kpi-card${onClick ? ' is-clickable' : ''}`}
      style={{
        '--kpi-accent': t.accent,
        '--kpi-tint': t.bg,
        '--kpi-fg': t.fg,
        padding: '15px 17px 13px',
        borderRadius: 12,
        border: '1px solid #e2e8f0',
        borderTop: `3px solid ${t.accent}`,
        background: '#ffffff',
        cursor: onClick ? 'pointer' : 'default',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 5, letterSpacing: '0.1px' }}>
          {label}
          {tooltip && <HelpTooltip text={tooltip} />}
        </span>
        {Icon && (
          <span style={{ width: 32, height: 32, borderRadius: 9, background: t.bg, color: t.fg, border: `1px solid ${t.border}`, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Icon size={16} />
          </span>
        )}
      </div>
      <div style={{ fontSize: 25, fontWeight: 800, color: '#0f172a', lineHeight: 1.15, letterSpacing: '-0.4px' }}>{value}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
        {sub ? <span style={{ fontSize: 11.5, color: '#64748b' }}>{sub}</span> : <span />}
        {onClick && (
          <span className="gaxis-kpi-cta" style={{ fontSize: 11.5, fontWeight: 700, color: t.fg, whiteSpace: 'nowrap' }}>
            {actionLabel || 'View'} →
          </span>
        )}
      </div>
    </article>
  )
}

export function SearchInput({ value, onChange, placeholder = 'Search...', ariaLabel = 'Search', style = {} }) {
  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', ...style }}>
      <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 10, pointerEvents: 'none' }} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        style={{
          width: '100%',
          height: 36,
          padding: '0 10px 0 32px',
          borderRadius: 7,
          border: '1px solid #cbd5e1',
          background: '#ffffff',
          fontSize: 13,
          color: '#0f172a',
        }}
      />
    </div>
  )
}

export function FilterBar({ children, left, right }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '10px 12px', borderRadius: 9, border: '1px solid #e2e8f0', background: '#f8fafc', marginBottom: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{left || children}</div>
      {right && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{right}</div>}
    </div>
  )
}

export function FormField({ label, htmlFor, required = false, hint, error, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {label && (
        <label htmlFor={htmlFor} style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
          {label} {required && <span style={{ color: '#dc2626' }}>*</span>}
        </label>
      )}
      {children}
      {error ? (
        <span style={{ fontSize: 11.5, color: '#dc2626' }}>{error}</span>
      ) : hint ? (
        <span style={{ fontSize: 11, color: '#64748b' }}>{hint}</span>
      ) : null}
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, actionLabel, onAction, secondaryNote }) {
  return (
    <div style={{ padding: '42px 24px', textAlign: 'center', borderRadius: 10, border: '1px dashed #cbd5e1', background: '#fafcfb', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 44, height: 44, borderRadius: 10, background: '#f1f5f9', color: '#64748b', display: 'grid', placeItems: 'center' }}>
        <Icon size={22} />
      </div>
      <strong style={{ fontSize: 15, color: '#0f172a' }}>{title}</strong>
      {description && <p style={{ margin: 0, maxWidth: 460, fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>{description}</p>}
      {secondaryNote && <p style={{ margin: 0, fontSize: 11.5, color: '#94a3b8' }}>{secondaryNote}</p>}
      {action ? (
        <div style={{ marginTop: 8 }}>{action}</div>
      ) : (
        actionLabel &&
        onAction && (
          <button type="button" className="button button-primary" style={{ marginTop: 8 }} onClick={onAction}>
            {actionLabel}
          </button>
        )
      )}
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" style={{ padding: 14, borderRadius: 9, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <AlertCircle size={16} />
        {message}
      </span>
      {onRetry && (
        <button type="button" className="button button-secondary" style={{ fontSize: 12, height: 30 }} onClick={onRetry}>
          <RefreshCw size={12} /> Retry
        </button>
      )}
    </div>
  )
}

export function IntegrationStatus({ label, name, status, detail, actionLabel, onAction }) {
  const displayLabel = label ?? name
  const isOk = ['CONNECTED', 'VERIFIED', 'CONFIGURED'].includes(String(status || '').toUpperCase())
  const isFallback = String(status || '').toUpperCase() === 'LOCAL_FALLBACK'
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        padding: '10px 14px',
        borderRadius: 9,
        border: `1px solid ${isOk ? '#bbf7d0' : isFallback ? '#bfdbfe' : '#fde68a'}`,
        background: isOk ? '#f0fdf4' : isFallback ? '#eff6ff' : '#fffbeb',
        fontSize: 12.5,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {isOk ? <CheckCircle2 size={16} color="#16a34a" /> : isFallback ? <Info size={16} color="#2563eb" /> : <AlertTriangle size={16} color="#d97706" />}
        <div>
          <strong>{displayLabel}</strong> <StatusBadge status={status} size="xs" />
          {detail && <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>{detail}</div>}
        </div>
      </div>
      {actionLabel && onAction && (
        <button type="button" className="button button-secondary" style={{ fontSize: 12, height: 30 }} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

export function ChartContainer({ title, subtitle, actions, isEmpty = false, emptyText = 'No data available.', height = 220, children }) {
  return (
    <section className="panel" style={{ padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', background: '#fff' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{title}</h2>
          {subtitle && <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>{subtitle}</p>}
        </div>
        {actions}
      </header>
      {isEmpty ? (
        <div style={{ height, display: 'grid', placeItems: 'center', background: '#f8fafc', borderRadius: 8, border: '1px dashed #cbd5e1', color: '#64748b', fontSize: 12.5, textAlign: 'center', padding: 16 }}>
          {emptyText}
        </div>
      ) : (
        children
      )}
    </section>
  )
}

export function StepWizard({ steps = [], currentStep = 0, onStepClick }) {
  return (
    <nav aria-label="Wizard Steps" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
      {steps.map((label, idx) => {
        const active = idx === currentStep
        const done = idx < currentStep
        return (
          <button
            key={label}
            type="button"
            disabled={!onStepClick || idx > currentStep}
            onClick={() => onStepClick?.(idx)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '7px 12px',
              borderRadius: 8,
              border: active ? '1.5px solid #0d9f6e' : '1px solid #e2e8f0',
              background: active ? '#ecfdf5' : done ? '#f8fafc' : '#fff',
              color: active ? '#047857' : done ? '#334155' : '#94a3b8',
              fontSize: 12,
              fontWeight: active ? 700 : 600,
              cursor: onStepClick && idx <= currentStep ? 'pointer' : 'default',
            }}
          >
            <span style={{ width: 20, height: 20, borderRadius: '50%', background: active ? '#0d9f6e' : done ? '#10b981' : '#e2e8f0', color: active || done ? '#fff' : '#475569', display: 'grid', placeItems: 'center', fontSize: 11 }}>
              {done ? '✓' : idx + 1}
            </span>
            {label}
          </button>
        )
      })}
    </nav>
  )
}

export function Pagination({ page, totalPages, onPageChange }) {
  if (!totalPages || totalPages <= 1) return null
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12.5 }}>
      <button type="button" className="button button-secondary" style={{ height: 30, padding: '0 10px' }} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        <ChevronLeft size={14} /> Prev
      </button>
      <span style={{ color: '#475569' }}>Page <strong>{page}</strong> of {totalPages}</span>
      <button type="button" className="button button-secondary" style={{ height: 30, padding: '0 10px' }} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
        Next <ChevronRight size={14} />
      </button>
    </div>
  )
}

export function Drawer({ open, title, subtitle, onClose, width = 520, children }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(15, 23, 42, 0.42)', display: 'flex', justifyContent: 'flex-end' }}>
      <aside
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ width: `min(100vw, ${width}px)`, height: '100%', background: '#ffffff', borderLeft: '1px solid #e2e8f0', boxShadow: '-12px 0 36px rgba(15, 23, 42, 0.14)', display: 'flex', flexDirection: 'column' }}
      >
        <header style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>{title}</h2>
            {subtitle && <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button type="button" className="icon-button" aria-label="Close drawer" onClick={onClose}><X size={18} /></button>
        </header>
        <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>{children}</div>
      </aside>
    </div>
  )
}

export function ConfirmationDialog({ open, title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel }) {
  if (!open) return null
  return (
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(15, 23, 42, 0.48)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} style={{ width: 'min(100%, 420px)', background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e2e8f0', boxShadow: '0 20px 44px rgba(15, 23, 42, 0.2)' }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#0f172a' }}>{title}</h3>
        <p style={{ margin: '0 0 18px', fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{message}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="button button-secondary" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="button button-primary"
            style={danger ? { background: '#dc2626', borderColor: '#dc2626' } : undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ExportMenu({ onExport, busyFormat = '', includePrint = true }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button type="button" className="button button-secondary" onClick={() => setOpen((v) => !v)} disabled={Boolean(busyFormat)}>
        <Download size={14} /> {busyFormat ? `Exporting ${busyFormat.toUpperCase()}…` : 'Export'}
      </button>
      {open && (
        <div
          style={{ position: 'absolute', right: 0, top: 40, zIndex: 30, minWidth: 180, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 6, boxShadow: '0 10px 28px rgba(15,23,42,0.12)', display: 'flex', flexDirection: 'column', gap: 2 }}
          onMouseLeave={() => setOpen(false)}
        >
          {[
            { id: 'csv', label: 'Export CSV (.csv)' },
            { id: 'xlsx', label: 'Export Excel (.xlsx)' },
            { id: 'pdf', label: 'Export PDF (.pdf)' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              style={{ textAlign: 'left', padding: '7px 10px', border: 0, borderRadius: 6, background: 'transparent', fontSize: 12.5, color: '#1e293b' }}
              onClick={() => { setOpen(false); onExport(opt.id) }}
            >
              {opt.label}
            </button>
          ))}
          {includePrint && (
            <button
              type="button"
              style={{ textAlign: 'left', padding: '7px 10px', border: 0, borderRadius: 6, background: 'transparent', fontSize: 12.5, color: '#1e293b', borderTop: '1px solid #f1f5f9' }}
              onClick={() => { setOpen(false); window.print() }}
            >
              Print View
            </button>
          )}
        </div>
      )}
    </div>
  )
}
