import { useEffect, useRef, useState } from 'react'
import {
  Activity, Bot, Check, ChevronRight, Eye, Flame, Layout, Mail,
  MessageCircle, RefreshCw, Send, Sparkles, User, Users, X, ArrowUpRight,
} from 'lucide-react'
import apiClient from '../../api/client'
import gitakshmiGIcon from '../../assets/gitakshmi-g-icon.png'
import './CompanyAdminCopilot.css'

export default function CompanyAdminCopilot({ notify }) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('templates') // 'templates' | 'chat'

  // Tab 1: Template Analytics Data
  const [templateData, setTemplateData] = useState({ templates: [], summary: { totalTemplates: 0, totalResponses: 0, totalPipelineGenerated: 0 } })
  const [loadingTemplates, setLoadingTemplates] = useState(false)

  // Tab 2: AI Copilot Chat Data
  const [chatMessages, setChatMessages] = useState([
    {
      id: 'init-1',
      sender: 'bot',
      text: `Hello! I am **Gyanvi AI Copilot** for your Gitakshmi workspace. 🚀\n\nYou can ask me anything about live platform data, such as:\n• **"What did Mayur reply?"**\n• **"Which template has the highest response rate?"**\n• **"Show all qualified leads"**\n• **"Draft a follow-up WhatsApp message"**`,
    },
  ])
  const [chatInput, setChatInput] = useState('')
  const [isAiTyping, setIsAiTyping] = useState(false)
  const chatEndRef = useRef(null)

  // Fetch Template Performance
  const loadPerformance = async () => {
    setLoadingTemplates(true)
    try {
      const res = await apiClient.get('/crm/template-performance')
      if (res.data?.data) {
        setTemplateData(res.data.data)
      }
    } catch (err) {
      console.warn('Could not load template performance:', err)
    } finally {
      setLoadingTemplates(false)
    }
  }

  useEffect(() => {
    if (isOpen) {
      loadPerformance()
    }
  }, [isOpen])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages, isAiTyping])

  // Handle Send AI Copilot Query
  const handleSendQuery = async (queryText = null) => {
    const text = (queryText !== null ? queryText : chatInput).trim()
    if (!text) return

    const userMsg = { id: `u_${Date.now()}`, sender: 'user', text }
    setChatMessages((prev) => [...prev, userMsg])
    setChatInput('')
    setIsAiTyping(true)

    try {
      const res = await apiClient.post('/crm/copilot-chat', { message: text })
      const reply = res.data?.data?.reply || 'Received your query.'
      setChatMessages((prev) => [
        ...prev,
        { id: `b_${Date.now()}`, sender: 'bot', text: reply },
      ])
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `b_${Date.now()}`,
          sender: 'bot',
          text: `⚠️ Copilot response error: ${err.response?.data?.message || err.message}`,
        },
      ])
    } finally {
      setIsAiTyping(false)
    }
  }

  return (
    <div className="admin-copilot-container">
      {/* 1. Compact Circular Floating Launcher Button with Official Gitakshmi G Icon */}
      {!isOpen && (
        <button
          type="button"
          className="admin-copilot-trigger"
          onClick={() => setIsOpen(true)}
          title="Open Gyanvi AI Copilot & Template Analytics"
          aria-label="Open Gyanvi AI Copilot"
        >
          <img
            src={gitakshmiGIcon}
            alt="Gitakshmi AI"
            width={22}
            height={28}
            className="copilot-g-logo-img"
          />
          {templateData.summary.totalResponses > 0 && (
            <span className="badge-pulse">{templateData.summary.totalResponses}</span>
          )}
        </button>
      )}

      {/* 2. Flyout Window */}
      {isOpen && (
        <div className="admin-copilot-window" role="dialog" aria-label="Company AI Copilot">
          {/* Header */}
          <div className="admin-copilot-header">
            <div className="admin-copilot-header-info">
              <div className="copilot-icon-box">
                <img
                  src={gitakshmiGIcon}
                  alt="Gitakshmi AI"
                  width={20}
                  height={26}
                  style={{ width: 20, height: 22, objectFit: 'contain', display: 'block' }}
                />
              </div>
              <div>
                <h4>Gyanvi Copilot & Analytics</h4>
                <p>AI Marketing Assistant • Live Template Intelligence</p>
              </div>
            </div>

            <button
              type="button"
              className="admin-copilot-close-btn"
              onClick={() => setIsOpen(false)}
              title="Close Copilot"
            >
              <X size={18} />
            </button>
          </div>

          {/* Sub-Tabs Switcher */}
          <div className="admin-copilot-tabs">
            <button
              type="button"
              className={`admin-copilot-tab ${activeTab === 'templates' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('templates')
                loadPerformance()
              }}
            >
              <Activity size={14} />
              <span>Template Responses ({templateData.templates.length})</span>
            </button>
            <button
              type="button"
              className={`admin-copilot-tab ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveTab('chat')}
            >
              <Sparkles size={14} />
              <span>Ask AI Copilot</span>
            </button>
          </div>

          {/* Tab 1: Template Analytics View */}
          {activeTab === 'templates' && (
            <div className="copilot-templates-panel">
              {/* Summary Stats Banner */}
              <div className="copilot-summary-banner">
                <div className="copilot-summary-metric">
                  <strong>{templateData.summary.totalTemplates}</strong>
                  <span>Templates</span>
                </div>
                <div className="copilot-summary-metric">
                  <strong style={{ color: '#16a34a' }}>{templateData.summary.totalResponses}</strong>
                  <span>Inbound Leads</span>
                </div>
                <div className="copilot-summary-metric">
                  <strong style={{ color: '#7c3aed' }}>
                    ₹{((templateData.summary.totalPipelineGenerated || 0) / 1000).toFixed(0)}k
                  </strong>
                  <span>Pipeline Value</span>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ padding: '6px 8px', height: 'auto' }}
                  onClick={loadPerformance}
                  title="Refresh counts"
                  disabled={loadingTemplates}
                >
                  <RefreshCw size={13} className={loadingTemplates ? 'spinning' : ''} />
                </button>
              </div>

              {/* Template Row Items */}
              {templateData.templates.map((tmpl) => (
                <div key={tmpl.id} className="copilot-template-row">
                  <div className="copilot-template-row-header">
                    <h5>{tmpl.name}</h5>
                    <span className={`copilot-response-badge ${tmpl.totalResponses > 0 ? '' : 'empty'}`}>
                      {tmpl.totalResponses > 0 ? (
                        <>
                          <Flame size={12} color="#dc2626" />
                          <span>{tmpl.totalResponses} Response{tmpl.totalResponses > 1 ? 's' : ''}</span>
                        </>
                      ) : (
                        <span>0 Responses</span>
                      )}
                    </span>
                  </div>

                  <div className="copilot-template-row-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {tmpl.channelScope === 'WHATSAPP' && <MessageCircle size={12} color="#16a34a" />}
                      {tmpl.channelScope === 'EMAIL' && <Mail size={12} color="#2563eb" />}
                      {tmpl.channelScope === 'BOTH' && <Sparkles size={12} color="#7c3aed" />}
                      <b>{tmpl.channelScope}</b> • {tmpl.category}
                    </span>

                    {tmpl.pipelineValue > 0 && (
                      <span style={{ color: '#16a34a', fontWeight: 700 }}>
                        ₹{tmpl.pipelineValue.toLocaleString('en-IN')} pipeline
                      </span>
                    )}
                  </div>

                  {/* Recent Inbound Leads Preview */}
                  {tmpl.recentLeads && tmpl.recentLeads.length > 0 && (
                    <div className="copilot-recent-leads">
                      <strong>Recent Inbound Responses:</strong>
                      {tmpl.recentLeads.map((lead) => (
                        <div key={lead.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '3px 0' }}>
                          <span>👤 <b>{lead.name}</b> ({lead.phone || lead.email})</span>
                          <span style={{ fontSize: 10, background: '#dcfce7', color: '#166534', padding: '1px 6px', borderRadius: 4, fontWeight: 700 }}>
                            {lead.stage}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Tab 2: AI Copilot Chat View */}
          {activeTab === 'chat' && (
            <div className="copilot-chat-panel">
              <div className="copilot-chat-messages">
                {chatMessages.map((msg) => (
                  <div key={msg.id} className={`copilot-msg ${msg.sender}`}>
                    <div className="copilot-msg-bubble">
                      <div style={{ whiteSpace: 'pre-wrap' }}>
                        {msg.text.split('**').map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part))}
                      </div>
                    </div>
                  </div>
                ))}

                {isAiTyping && (
                  <div className="copilot-msg bot">
                    <div className="copilot-msg-bubble" style={{ display: 'flex', gap: 4, alignItems: 'center', padding: '10px 14px' }}>
                      <Sparkles size={13} color="#2563eb" className="spinning" />
                      <span style={{ fontSize: 12, color: '#64748b' }}>Analyzing live workspace data…</span>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Quick Suggestion Prompts in English */}
              <div className="copilot-quick-prompts">
                <button
                  type="button"
                  className="quick-prompt-btn"
                  onClick={() => handleSendQuery("What did Mayur reply?")}
                >
                  👤 Mayur's Response
                </button>
                <button
                  type="button"
                  className="quick-prompt-btn"
                  onClick={() => handleSendQuery("Which template has the highest response rate?")}
                >
                  🏆 Top Template
                </button>
                <button
                  type="button"
                  className="quick-prompt-btn"
                  onClick={() => handleSendQuery("Show all qualified leads")}
                >
                  💼 Qualified Leads
                </button>
                <button
                  type="button"
                  className="quick-prompt-btn"
                  onClick={() => handleSendQuery("Draft a follow-up WhatsApp message for Mayur")}
                >
                  ✍️ Draft WhatsApp
                </button>
              </div>

              {/* Chat Input Bar */}
              <form
                className="copilot-input-bar"
                onSubmit={(e) => {
                  e.preventDefault()
                  handleSendQuery()
                }}
              >
                <input
                  type="text"
                  placeholder="Ask anything about leads, templates, or campaigns…"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="copilot-send-btn"
                  disabled={!chatInput.trim() || isAiTyping}
                  title="Send to Copilot"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
