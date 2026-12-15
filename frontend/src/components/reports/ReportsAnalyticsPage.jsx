import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCheck,
  Eye,
  Mail,
  MessageSquare,
  MousePointerClick,
  Printer,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import apiClient from '../../api/client'
import {
  ChartContainer,
  ErrorState,
  ExportMenu,
  FilterBar,
  HelpTooltip,
  MetricCard,
  PageHeader,
  Pagination,
} from '../ui/EnterpriseUI.jsx'

const REPORT_OPTIONS = [
  { id: 'campaigns', label: 'Campaign Performance' },
  { id: 'contacts', label: 'Contact Engagement' },
  { id: 'hyperlinks', label: 'Hyperlink Performance' },
  { id: 'deliverability', label: 'Deliverability Health' },
  { id: 'bounces', label: 'Bounce Statistics' },
  { id: 'automation', label: 'Automation Performance' },
  { id: 'ab-tests', label: 'A/B Testing' },
  { id: 'lead-scoring', label: 'Lead Scoring' },
  { id: 'conversions', label: 'Conversion Analytics' },
]

const FUNNEL_COLORS = ['#64748b', '#16a34a', '#2563eb', '#7c3aed', '#d97706']

export default function ReportsAnalyticsPage({ notify }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [kpis, setKpis] = useState(null)
  const [charts, setCharts] = useState(null)
  const [reportType, setReportType] = useState('campaigns')
  const [dataset, setDataset] = useState(null)
  const [channel, setChannel] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [campaignId, setCampaignId] = useState(() => searchParams.get('campaignId') || '')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exportingFormat, setExportingFormat] = useState('')

  const buildParams = useCallback(
    (targetPage = page) => ({
      report: reportType,
      page: targetPage,
      limit: 25,
      ...(channel ? { channel } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(campaignId ? { campaignId } : {}),
    }),
    [reportType, page, channel, from, to, campaignId]
  )

  const loadReports = useCallback(
    async (targetPage = page) => {
      setLoading(true)
      setError('')
      try {
        const params = buildParams(targetPage)
        const [ovRes, chartRes, dataRes] = await Promise.all([
          apiClient.get('/reports/overview', { params }),
          apiClient.get('/reports/charts', { params }),
          apiClient.get('/reports/data', { params }),
        ])
        setKpis(ovRes.data?.data?.kpis || null)
        setCharts(chartRes.data?.data || null)
        setDataset(dataRes.data?.data || null)
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load marketing reports.')
      } finally {
        setLoading(false)
      }
    },
    [buildParams, page]
  )

  useEffect(() => {
    loadReports(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, campaignId])

  const handleExport = async (ext) => {
    setExportingFormat(ext)
    try {
      const params = {
        report: reportType,
        ...(channel ? { channel } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(campaignId ? { campaignId } : {}),
      }
      const res = await apiClient.get(`/reports/export.${ext}`, { params, responseType: 'blob' })
      const mime =
        ext === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : ext === 'pdf'
            ? 'application/pdf'
            : 'text/csv;charset=utf-8;'
      const url = window.URL.createObjectURL(new Blob([res.data], { type: mime }))
      const a = document.createElement('a')
      a.href = url
      a.download = `enterprise-${reportType}-report.${ext}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
      notify?.(`Downloaded ${ext.toUpperCase()} report.`)
    } catch (err) {
      notify?.(err.response?.data?.message || `Failed to export ${ext.toUpperCase()}.`, 'error')
    } finally {
      setExportingFormat('')
    }
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        eyebrow="ENTERPRISE BUSINESS INTELLIGENCE"
        title="Reports &amp; Marketing Intelligence"
        subtitle="Audit delivery handoffs, email engagement, hyperlink clicks, funnel progression, and CRM attribution."
        actions={
          <>
            <ExportMenu busyFormat={exportingFormat} onExport={handleExport} />
            <button type="button" className="button button-secondary" style={{ fontSize: 12.5 }} onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
            <button type="button" className="button button-secondary" style={{ fontSize: 12.5 }} onClick={() => loadReports(page)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
            </button>
          </>
        }
      />

      {campaignId && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: 12.5 }}>
          <span>Filtered to Campaign ID: <code>{campaignId}</code></span>
          <button
            type="button"
            className="button button-secondary"
            style={{ fontSize: 11.5, padding: '4px 10px' }}
            onClick={() => {
              setCampaignId('')
              searchParams.delete('campaignId')
              setSearchParams(searchParams)
            }}
          >
            Show All Campaigns
          </button>
        </div>
      )}

      <FilterBar
        left={
          <>
            <select
              aria-label="Report dataset selector"
              value={reportType}
              onChange={(e) => {
                setPage(1)
                setReportType(e.target.value)
              }}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #16a34a', fontSize: 12.5, fontWeight: 600 }}
            >
              {REPORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
            >
              <option value="">All Channels</option>
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="both">Omnichannel</option>
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#475569' }}>
              From
              <input type="date" aria-label="Start date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ padding: '6px 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#475569' }}>
              To
              <input type="date" aria-label="End date" value={to} onChange={(e) => setTo(e.target.value)} style={{ padding: '6px 9px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            </label>
            <button type="button" className="button button-primary" style={{ fontSize: 12.5 }} onClick={() => { setPage(1); loadReports(1) }}>
              Apply Filters
            </button>
          </>
        }
      />

      {error && <ErrorState title="Unable to load reports" message={error} onRetry={() => loadReports(page)} />}

      {/* Legacy Unknown State Reconciliation Disclosure */}
      {kpis?.legacyUnknownDeliveryState > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e' }}>
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>
            <strong>Historical Record Notice:</strong> {kpis.legacyUnknownDeliveryState} legacy log record(s) predating SMTP tracking lack a real server Message-ID and are intentionally excluded from verified SMTP Accepted totals instead of being estimated.
          </span>
        </div>
      )}

      {/* Executive KPI Strip */}
      {kpis && (
        <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))' }}>
          <MetricCard label="Total Contacts" value={kpis.totalContacts} detail={`${kpis.activeSubscribers} opted-in`} icon={Users} tone="blue" />
          <MetricCard label="Suppressed Contacts" value={kpis.suppressedCount} detail="Blocked at dispatch" icon={ShieldAlert} tone="slate" />
          <MetricCard
            label={<>SMTP Accepted <HelpTooltip text="Includes v2 SMTP_ACCEPTED logs plus verified pre-v2 logs with non-mock server Message-IDs." /></>}
            value={kpis.emailsAccepted}
            detail={`${kpis.totalCampaigns} campaigns · ${kpis.bounceRatePct}% bounce`}
            icon={CheckCheck}
            tone="green"
          />
          <MetricCard
            label={<>Confirmed Deliveries <HelpTooltip text="Requires webhook delivery receipts from your email transport provider. Shows N/A until connected." /></>}
            value={kpis.confirmedDeliveries ?? 'N/A'}
            detail={kpis.confirmedDeliveries == null ? 'Webhook receipt unavailable' : 'Transport confirmed'}
            icon={Mail}
            tone="slate"
          />
          <MetricCard label="Unique Opens" value={kpis.uniqueOpens} detail="Observed non-IMAP opens" icon={Eye} tone="blue" />
          <MetricCard label="Unique Clicks" value={kpis.uniqueClicks} detail={`${kpis.unsubscribeRatePct}% unsub rate`} icon={MousePointerClick} tone="violet" />
          <MetricCard label="Human Replies" value={kpis.repliesCount} detail={`${kpis.replyRatePct}% reply rate`} icon={MessageSquare} tone="amber" />
          <MetricCard label="Conversions &amp; Leads" value={`${kpis.conversions} / ${kpis.qualifiedLeads}`} detail={`${kpis.activeWorkflows} active workflows`} icon={Activity} tone="green" />
        </div>
      )}

      {/* Charts Row */}
      {charts && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
          <ChartContainer
            title="Daily Delivery &amp; Engagement Trend"
            subtitle="SMTP accepted volume alongside observed opens, clicks, and failures"
            isEmpty={!charts.dailySeries?.length}
            emptyText="No campaign events recorded inside the selected date window."
            height={240}
          >
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={charts.dailySeries || []} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <RechartsTooltip />
                <Area type="monotone" dataKey="sent" name="SMTP Accepted" stroke="#16a34a" fill="#dcfce7" strokeWidth={2} />
                <Area type="monotone" dataKey="opens" name="Opens" stroke="#2563eb" fill="#dbeafe" strokeWidth={2} />
                <Area type="monotone" dataKey="clicks" name="Clicks" stroke="#7c3aed" fill="#f3e8ff" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartContainer>

          <ChartContainer
            title="Campaign Conversion Funnel"
            subtitle="Stage progression across actual database delivery &amp; reply logs"
            isEmpty={!charts.funnelStages?.some((f) => f.count > 0)}
            emptyText="No funnel dispatches available yet."
            height={240}
          >
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={charts.funnelStages || []} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="stage" tick={{ fontSize: 10.5, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                <RechartsTooltip />
                <Bar dataKey="count" name="Recipients" radius={[6, 6, 0, 0]}>
                  {(charts.funnelStages || []).map((entry, idx) => (
                    <Cell key={idx} fill={FUNNEL_COLORS[idx % FUNNEL_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartContainer>
        </div>
      )}

      {/* Detailed Tabular Dataset */}
      {dataset && (
        <div className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <BarChart3 size={15} color="#0d9f6e" /> {dataset.reportTitle}
              </strong>
              <span style={{ fontSize: 12, color: '#64748b', marginLeft: 10 }}>
                {dataset.organizationName} • {dataset.dateRangeLabel}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(dataset.summary || []).map((s) => (
                <span key={s.label} style={{ fontSize: 11.5, background: '#f1f5f9', padding: '3px 9px', borderRadius: 999 }}>
                  <b>{s.label}:</b> {s.value}
                </span>
              ))}
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {(dataset.columns || []).map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(dataset.rows || []).length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, dataset.columns?.length || 1)} style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                      No matching database records for the selected report &amp; filters.
                    </td>
                  </tr>
                ) : (
                  (dataset.rows || []).map((row, idx) => (
                    <tr key={idx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{cIdx === 0 ? <strong>{String(cell ?? '')}</strong> : String(cell ?? '')}</td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={Math.max(1, Math.ceil((dataset?.pagination?.total || 0) / (dataset?.pagination?.limit || 25)))}
            onPageChange={(nextPage) => {
              setPage(nextPage)
              loadReports(nextPage)
            }}
          />
        </div>
      )}
    </section>
  )
}
