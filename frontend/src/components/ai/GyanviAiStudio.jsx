import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Send, ShieldAlert, Sparkles } from 'lucide-react'
import apiClient from '../../api/client'
import { IntegrationStatus, PageHeader } from '../ui/EnterpriseUI.jsx'

export default function GyanviAiStudio({ notify }) {
  const navigate = useNavigate()
  const [aiStatus, setAiStatus] = useState(null)
  const [product, setProduct] = useState('SAP AMS')
  const [objective, setObjective] = useState('Enterprise Demo')
  const [suggestions, setSuggestions] = useState([])
  const [sendRec, setSendRec] = useState(null)
  const [replySample, setReplySample] = useState('')
  const [replyIntent, setReplyIntent] = useState(null)
  const [riskSubject, setRiskSubject] = useState('')
  const [riskHtml, setRiskHtml] = useState('')
  const [riskResult, setRiskResult] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiClient
      .get('/ai/status')
      .then((res) => setAiStatus(res.data?.data || null))
      .catch(() => {})
  }, [])

  const handleSuggest = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const [sRes, wRes] = await Promise.all([
        apiClient.post('/ai/subject-suggestions', { product, objective }),
        apiClient.get('/ai/send-time-recommendation'),
      ])
      setSuggestions(sRes.data?.data?.suggestions || [])
      setSendRec(wRes.data?.data || null)
    } catch {
      notify?.('Could not generate subject ideas.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleClassifyReply = async (e) => {
    e.preventDefault()
    try {
      const res = await apiClient.post('/ai/reply-intent', { text: replySample })
      setReplyIntent(res.data?.data || null)
    } catch {
      notify?.('Reply classification failed.', 'error')
    }
  }

  const handleCheckRisk = async (e) => {
    e.preventDefault()
    try {
      const res = await apiClient.post('/ai/content-risk', {
        subject: riskSubject,
        htmlContent: riskHtml || '<p>Sample</p>',
      })
      setRiskResult(res.data?.data || null)
    } catch {
      notify?.('Content risk check failed.', 'error')
    }
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        eyebrow="SELF-HOSTED MARKETING INTELLIGENCE"
        title="Gyanvi AI Studio"
        subtitle="All generated copy stays editable and requires authorized approval before dispatch. PII is redacted automatically."
        actions={
          <>
            <IntegrationStatus
              name="Gyanvi Engine"
              status={aiStatus?.coreConnected ? 'CONNECTED' : 'LOCAL_FALLBACK'}
              detail={aiStatus?.label || 'Local deterministic rules'}
            />
            <button type="button" className="button button-primary" onClick={() => navigate('/campaigns/create')}>
              <Send size={14} /> Use in Campaign
            </button>
          </>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div className="panel" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Subject &amp; Preheader Generator</h3>
          <form onSubmit={handleSuggest} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="ai-product" style={{ fontSize: 12, fontWeight: 600 }}>Product / Service</label>
            <input id="ai-product" placeholder="Product / Service" value={product} onChange={(e) => setProduct(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <label htmlFor="ai-objective" style={{ fontSize: 12, fontWeight: 600 }}>Campaign Objective</label>
            <input id="ai-objective" placeholder="Campaign Objective" value={objective} onChange={(e) => setObjective(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <button type="submit" className="button button-primary" disabled={busy}>
              <Sparkles size={14} /> {busy ? 'Generating…' : 'Generate Editable Ideas'}
            </button>
          </form>

          {suggestions.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {suggestions.map((s, i) => (
                <div key={i} style={{ padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12.5 }}>
                  <div><strong>Subject:</strong> {s.subject}</div>
                  <div style={{ color: '#475569', fontSize: 12 }}><strong>Preheader:</strong> {s.preheader}</div>
                </div>
              ))}
            </div>
          )}

          {sendRec && (
            <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: '#eff6ff', fontSize: 12, color: '#1e3a8a' }}>
              <strong>Optimal Send Window:</strong> {sendRec.recommendedWindow}
              <div style={{ fontSize: 11 }}>{sendRec.note}</div>
            </div>
          )}
        </div>

        <div className="panel" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Reply Intent Classifier</h3>
          <form onSubmit={handleClassifyReply} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="ai-reply" style={{ fontSize: 12, fontWeight: 600 }}>Inbound Message Sample</label>
            <textarea id="ai-reply" rows={4} placeholder="Paste customer reply copy (PII automatically redacted)..." value={replySample} onChange={(e) => setReplySample(e.target.value)} style={{ padding: 9, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <button type="submit" className="button button-secondary">Analyze Reply Intent</button>
          </form>
          {replyIntent && (
            <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 12.5 }}>
              <div><strong>Intent:</strong> {replyIntent.intent} ({replyIntent.confidence} confidence)</div>
              <div style={{ color: '#166534' }}><strong>Next Action:</strong> {replyIntent.recommendedAction}</div>
            </div>
          )}
        </div>

        <div className="panel" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Deliverability &amp; Spam Risk Check</h3>
          <form onSubmit={handleCheckRisk} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="ai-risk-subj" style={{ fontSize: 12, fontWeight: 600 }}>Draft Subject Line</label>
            <input id="ai-risk-subj" placeholder="e.g., URGENT FREE OFFER!!!" value={riskSubject} onChange={(e) => setRiskSubject(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
            <label htmlFor="ai-risk-html" style={{ fontSize: 12, fontWeight: 600 }}>Draft HTML Snippet</label>
            <textarea id="ai-risk-html" rows={3} placeholder="<p>Paste email body HTML...</p>" value={riskHtml} onChange={(e) => setRiskHtml(e.target.value)} style={{ padding: 9, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }} />
            <button type="submit" className="button button-secondary"><ShieldAlert size={14} /> Check Content Risk</button>
          </form>
          {riskResult && (
            <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: riskResult.riskLevel === 'HIGH' ? '#fef2f2' : '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 }}>
              <div><strong>Risk Level:</strong> {riskResult.riskLevel}</div>
              {riskResult.warnings?.length > 0 && <div>Warnings: {riskResult.warnings.join('; ')}</div>}
              {riskResult.errors?.length > 0 && <div style={{ color: '#b91c1c' }}>Errors: {riskResult.errors.join('; ')}</div>}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
