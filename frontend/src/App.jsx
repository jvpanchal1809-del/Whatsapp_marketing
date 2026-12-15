import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  Activity, ArrowRight, BarChart3, Bot, Calendar, Check,
  CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, CloudUpload,
  Command, CreditCard, Download, Edit2, Ellipsis, Eye, EyeOff, FileSpreadsheet, FileText, FolderPlus, Globe, Inbox, Info, LayoutDashboard,
  Link2, ListFilter, LockKeyhole, LogOut, Mail, MapPin, Menu, MessageCircle, MessageSquare, MousePointerClick, Plus, RefreshCw, RotateCcw, Search, Tag,
  Send, Settings, ShieldCheck, ShoppingBag, Sparkles, Target, Trash2, TrendingUp, UserPlus, Users, X, Zap,
} from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext.jsx'
import apiClient from './api/client'
import { canAccessPath, getRoleHomePath, roleLabels } from './auth/roleAccess'
import { useAuth } from './auth/useAuth'
import { ApiCampaigns, CampaignCreate, CampaignManagement } from './components/CampaignManagement.jsx'
import TemplatesPage from './components/templates/TemplatesPage.jsx'
import WhatsAppSettings from './components/WhatsAppSettings.jsx'
import SmtpSettings from './components/SmtpSettings.jsx'
import SendingPoliciesSettings from './components/SendingPoliciesSettings.jsx'
import CsvImportModal from './components/contacts/CsvImportModal.jsx'
import CustomFieldsTab from './components/contacts/CustomFieldsTab.jsx'
import GroupsTab from './components/contacts/GroupsTab.jsx'
import TagsTab from './components/contacts/TagsTab.jsx'
import ImportContactsTab from './components/contacts/ImportContactsTab.jsx'
import SegmentsTab from './components/contacts/SegmentsTab.jsx'
import DeliverabilityCenter from './components/deliverability/DeliverabilityCenter.jsx'
import AutomationBuilderPage from './components/automation/AutomationBuilderPage.jsx'
import AbTestingPage from './components/campaigns/AbTestingPage.jsx'
import UnifiedReplyInboxPage from './components/inbox/UnifiedReplyInboxPage.jsx'
import FormsPagesStudio from './components/forms/FormsPagesStudio.jsx'
import ReportsAnalyticsPage from './components/reports/ReportsAnalyticsPage.jsx'
import GyanviAiStudio from './components/ai/GyanviAiStudio.jsx'
import AdminOpsPage from './components/ops/AdminOpsPage.jsx'
import SecuritySettingsPage from './components/SecuritySettingsPage.jsx'
import { LoginPage, SignupPage } from './components/AuthPages.jsx'
import LoadingSkeleton from './components/LoadingSkeleton.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import { SuperAdminWorkspacePage } from './components/RoleWorkspacePages.jsx'
import ClientChatbotWidget from './components/chat/ClientChatbotWidget.jsx'
import CompanyAdminCopilot from './components/chat/CompanyAdminCopilot.jsx'
import ContactEngagementModal from './components/ContactEngagementModal.jsx'
import { ChartContainer, MetricCard, PageHeader, StatusBadge } from './components/ui/EnterpriseUI.jsx'
import ConversationsPage from './pages/ConversationsPage.jsx'
import brandLogo from './assets/PNG (1).png'
import './App.css'

const navItem = (label, path, icon, children = []) => [label, path, icon, children]
const moduleNavigation = [
  { label: 'OVERVIEW', items: [
    navItem('Dashboard', '/dashboard', LayoutDashboard),
  ] },
  { label: 'AUDIENCE', items: [
    navItem('Contacts', '/contacts', Users, ['All Contacts', 'Custom Fields', 'Groups', 'Segments & Suppression', 'Import Contacts', 'Trash']),
  ] },
  { label: 'CAMPAIGNS', items: [
    navItem('Campaigns', '/campaigns', Send, [
      { label: 'All Campaigns', to: '/campaigns' },
      { label: 'New Campaign', to: '/campaigns/create' },
      { label: 'Campaign Calendar', to: '/campaigns?view=calendar' },
    ]),
    navItem('A/B Testing', '/ab-tests', Target),
  ] },
  { label: 'CONTENT STUDIO', items: [
    navItem('Templates', '/templates', FileText, ['All Templates', 'WhatsApp Broadcast', 'Create template']),
    navItem('Forms & Pages', '/forms', Globe),
  ] },
  { label: 'ENGAGEMENT', items: [
    navItem('Automation', '/automation', Zap),
    navItem('Reply Inbox', '/email-inbox', Mail),
    navItem('Conversations', '/conversations', MessageSquare),
    navItem('CRM & Leads', '/crm', Target),
  ] },
  { label: 'INTELLIGENCE', items: [
    navItem('Reports', '/reports', BarChart3),
    navItem('Gyanvi AI', '/ai', Sparkles),
  ] },
  { label: 'ADMINISTRATION', items: [
    navItem('Deliverability', '/deliverability', ShieldCheck),
    navItem('Ops & Integrations', '/ops', Activity),
    navItem('Account Security', '/security', LockKeyhole),
    navItem('Settings', '/settings', Settings, ['WhatsApp Connection', 'SMTP Config', 'Sending Policies', 'Integrations', 'Security & 2FA', 'Agents']),
  ] },
]

const agentNavigation = [
  { label: 'MY WORK', items: [navItem('Inbox', '/inbox', Inbox), navItem('Assigned Contacts', '/contacts', Users, ['All Contacts']), navItem('My Leads & Tasks', '/crm', Target, ['My day', 'Leads', 'Pipeline', 'Tasks']), navItem('My Conversations', '/conversations', MessageSquare), navItem('Account Security', '/security', LockKeyhole)] },
]

const platformNavigation = [
  { label: 'PLATFORM', items: [['Overview', '/super-admin', LayoutDashboard], ['Companies', '/super-admin/companies', Users], ['Conversations', '/super-admin/conversations', MessageSquare], ['Plans & Credits', '/super-admin/plans', CreditCard], ['Apps Catalog', '/super-admin/apps', ShoppingBag], ['Platform Settings', '/super-admin/settings', Settings], ['Account Security', '/security', LockKeyhole], ['Support', '/super-admin/support', CircleHelp]] },
]

const navigationByRole = {
  COMPANY_OWNER: moduleNavigation,
  COMPANY_ADMIN: moduleNavigation,
  AGENT: agentNavigation,
  SUPER_ADMIN: platformNavigation,
}

const navChildIcons = {
  Welcome: LayoutDashboard, 'Daily focus': Clock3, 'Customer pulse': Users,
  'Messaging performance': Activity, 'Plan health': CreditCard,
  All: Inbox, Mine: Users, Unread: MessageCircle,
  'All Contacts': Users, 'Custom Fields': Settings, Groups: Users, Tags: Target, 'Import Contacts': Download,
  'All Campaigns': Send, 'New Campaign': Plus, 'API Campaigns': Command,
  'All Templates': FileText, 'WhatsApp Broadcast': MessageCircle, 'Template Library': FileText, 'Create template': Plus,
  Categories: ListFilter, Products: ShoppingBag, 'Catalog Insights': TrendingUp,
  'Abandoned Carts': ShoppingBag, Orders: CreditCard, Integrations: Link2, 'Webhook Logs': Activity,
  Settings, Razorpay: CreditCard, Stripe: CreditCard,
  'My day': Clock3, Leads: Target, Pipeline: Activity, 'Funnel and growth': TrendingUp,
  'Workflows and team': Users, 'Campaign audiences': Send, 'Inbound capture': Inbox, Tasks: Clock3,
  Reservations: Clock3, Reminders: Clock3, Sources: Link2,
  'Journey list': Activity, 'Create journey': Plus,
  'Auto-Replies': MessageCircle, 'WhatsApp Flows': Bot, 'QR Codes': Command,
  'Flow list': Bot, 'Create flow': Plus, 'Import New Flow': Download,
  'AI Settings': Settings, 'AI Logs': Activity, 'Knowledge Training': FileText, Segments: Users,
  'Marketing Performance': TrendingUp, 'Commerce & Sales': ShoppingBag,
  'Support and Agents': Users, Automations: Zap, 'WhatsApp Analytics': Activity,
  'All Links': Link2, 'Abandoned Cart Links': Link2, 'Catalog Links': Link2, 'Order Links': Link2,
  'Credit Usage Log': Activity, 'Credit Additions and Packages': CreditCard,
  'Message Transactions': MessageCircle, 'Subscription and Plan History': FileText,
  'WhatsApp API': Command, 'API Logs': Activity, 'Getting Started': Info,
  'Cloud API Setup': Settings, 'WhatsApp Connection': Link2, 'SMTP Config': Mail, Agents: Users,
}

const platformAdminPages = [
  { path: '/super-admin', title: 'Platform overview' },
  { path: '/super-admin/companies', title: 'Companies' },
  { path: '/super-admin/conversations', title: 'Completed Conversations' },
  { path: '/super-admin/plans', title: 'Plans & Credits' },
  { path: '/super-admin/apps', title: 'Apps Catalog' },
  { path: '/super-admin/settings', title: 'Platform Settings' },
  { path: '/super-admin/support', title: 'Support' },
]

function canManageRole(role) {
  return role === 'COMPANY_OWNER' || role === 'COMPANY_ADMIN'
}

function parseCsvRows(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"' && quoted && text[index + 1] === '"') {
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

function Avatar({ initials, color = 'green', small = false }) {
  return <span className={`avatar avatar-${color}${small ? ' avatar-small' : ''}`}>{initials}</span>
}

function Badge({ children, tone = 'neutral' }) {
  return <span className={`badge badge-${tone}`}><span className="badge-dot" />{children}</span>
}

function App() {
  return <BrowserRouter><AuthProvider><Workspace /></AuthProvider></BrowserRouter>
}

function Workspace() {
  const [sidebarOpenPath, setSidebarOpenPath] = useState(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('gaxis_sidebar_collapsed') === 'true' } catch { return false }
  })
  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try { window.localStorage.setItem('gaxis_sidebar_collapsed', String(next)) } catch {}
      return next
    })
  }
  const [toast, setToast] = useState('')
  const [contacts, setContacts] = useState([])
  const [campaignRecords, setCampaigns] = useState([])
  const [demoCampaignRecords, setDemoCampaignRecords] = useState([])
  const [campaignOwnerId, setCampaignOwnerId] = useState(null)
  const [campaignLoading, setCampaignLoading] = useState(true)
  const [campaignError, setCampaignError] = useState('')
  const [wacmConnected, setWacmConnected] = useState(false)
  const [wacmOwnerId, setWacmOwnerId] = useState(null)
  const { user, company, loading, signOut } = useAuth()
  const campaignRequestId = useRef(0)
  const location = useLocation()
  const navigate = useNavigate()
  const sidebarOpen = sidebarOpenPath === location.pathname

  const refreshCampaigns = useCallback(async () => {
    if (!['COMPANY_OWNER', 'COMPANY_ADMIN'].includes(user?.role)) return
    const requestId = campaignRequestId.current + 1
    campaignRequestId.current = requestId
    const companyId = user.companyId
    setCampaignLoading(true)
    setCampaignError('')
    try {
      const statusResponse = await apiClient.get('/whatsapp/status')
      if (campaignRequestId.current !== requestId) return
      const isConnected = statusResponse.data.data.connected
      setWacmOwnerId(companyId)
      setWacmConnected(isConnected)
      if (!isConnected) {
        setCampaigns([])
        setCampaignOwnerId(null)
        return
      }
      const response = await apiClient.get('/whatsapp/campaigns')
      if (campaignRequestId.current !== requestId) return
      setCampaigns(response.data.data.campaigns)
      setCampaignOwnerId(companyId)
    } catch (error) {
      if (campaignRequestId.current !== requestId) return
      if (error.response?.status === 409) {
        setWacmOwnerId(companyId)
        setWacmConnected(false)
        setCampaigns([])
        setCampaignOwnerId(null)
      } else {
        setCampaignError(error.response?.data?.message || 'Could not load campaigns from WACM.')
      }
      throw error
    } finally {
      if (campaignRequestId.current === requestId) setCampaignLoading(false)
    }
  }, [user])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (!active) return
      if (['COMPANY_OWNER', 'COMPANY_ADMIN'].includes(user?.role) && ['/campaigns', '/campaigns/api'].includes(location.pathname)) {
        refreshCampaigns().catch((error) => console.error('Could not refresh company campaigns:', error))
      } else if (user?.role !== 'COMPANY_OWNER') {
        campaignRequestId.current += 1
        setCampaigns([])
        setCampaignOwnerId(null)
        setWacmOwnerId(null)
        setWacmConnected(false)
        setCampaignLoading(false)
      }
    })
    return () => { active = false }
  }, [location.pathname, refreshCampaigns, user?.role])

  if (loading) return <div className="auth-loading"><LoadingSkeleton variant="page" label="Loading your workspace" /></div>

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/chat" element={<ClientChatbotWidget isStandalone={true} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  const notify = (message) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2800)
  }
  const logout = async () => {
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      notify(error.response?.data?.message || 'You were signed out locally, but the server could not revoke the session.')
      navigate('/login', { replace: true })
    }
  }
  if (location.pathname === '/login' || location.pathname === '/signup') {
    return <Navigate to={getRoleHomePath(user.role)} replace />
  }

  const role = user.role
  const roleNavigation = navigationByRole[role] || []
  const allowed = (path) => canAccessPath(role, path)
  const canManage = canManageRole(role)
  const currentItem = roleNavigation.flatMap((group) => group.items).find((item) => location.pathname === item[1] || location.pathname.startsWith(`${item[1]}/`))
  const currentTab = new URLSearchParams(location.search).get('tab')
  const currentLabel = (location.pathname === '/settings' || location.pathname === '/contacts' || location.pathname === '/templates') && currentTab
    ? currentTab
    : location.pathname === '/campaigns/settings'
      ? 'WhatsApp Connection'
      : location.pathname === '/campaigns/demo'
      ? 'Campaign demo'
    : location.pathname === '/campaigns/api'
    ? 'API Campaigns'
    : location.pathname === '/campaigns/create'
      ? 'New Campaign'
      : currentItem?.[0] || roleLabels[role] || 'Workspace'
  const protect = (path, element) => allowed(path)
    ? <ProtectedRoute allowedRoles={[role]}>{element}</ProtectedRoute>
    : <AccessDenied homePath={getRoleHomePath(role)} />

  return (
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <Sidebar role={role} user={user} company={company} navigation={roleNavigation} allowed={allowed} open={sidebarOpen} collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebarCollapse} close={() => setSidebarOpenPath(null)} />
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpenPath(null)} />}
      <div className="workspace">
        <Topbar role={role} user={user} company={company} title={currentLabel} navigation={roleNavigation} sidebarOpen={sidebarOpen} onMenu={() => setSidebarOpenPath(sidebarOpen ? null : location.pathname)} allowed={allowed} onLogout={logout} />
        <main className={`page-content${location.pathname === '/inbox' ? ' page-content-inbox' : ''}`}>
          <Routes>
            <Route path="/" element={<Navigate to={getRoleHomePath(role)} replace />} />
            <Route path="/dashboard" element={protect('/dashboard', <Dashboard notify={notify} />)} />
            <Route path="/inbox" element={protect('/inbox', <InboxPage notify={notify} />)} />
            <Route path="/contacts" element={protect('/contacts', <ContactsPage notify={notify} canManage={canManage} contacts={contacts} setContacts={setContacts} />)} />
            <Route path="/campaigns" element={protect('/campaigns', <CampaignManagement notify={notify} canManage={canManage} campaigns={campaignOwnerId === company?.id ? campaignRecords : []} loading={campaignLoading} error={campaignError} connected={wacmOwnerId === company?.id && wacmConnected} />)} />
            <Route path="/campaigns/demo" element={protect('/campaigns', <CampaignManagement notify={notify} canManage={canManage} demoMode demoCampaigns={demoCampaignRecords} />)} />
            <Route path="/campaigns/create" element={protect('/campaigns', <CampaignCreate notify={notify} canManage={canManage} onRefresh={refreshCampaigns} onDemoCampaign={(campaign) => setDemoCampaignRecords((previous) => [campaign, ...previous])} />)} />
            <Route path="/campaigns/api" element={protect('/campaigns', <ApiCampaigns notify={notify} canManage={canManage} loading={campaignLoading} campaigns={campaignOwnerId === company?.id ? campaignRecords : []} />)} />
            <Route path="/campaigns/settings" element={protect('/campaigns', <Navigate to="/settings?tab=WhatsApp%20Connection" replace />)} />
            <Route path="/templates" element={protect('/templates', <TemplatesPage notify={notify} />)} />
            <Route path="/crm" element={protect('/crm', <CrmPage notify={notify} canManage={canManage} />)} />
            <Route path="/conversations" element={protect('/conversations', <ConversationsPage notify={notify} />)} />
            <Route path="/deliverability" element={protect('/deliverability', <DeliverabilityCenter notify={notify} />)} />
            <Route path="/automation" element={protect('/automation', <AutomationBuilderPage notify={notify} />)} />
            <Route path="/ab-tests" element={protect('/ab-tests', <AbTestingPage notify={notify} />)} />
            <Route path="/email-inbox" element={protect('/email-inbox', <UnifiedReplyInboxPage notify={notify} />)} />
            <Route path="/forms" element={protect('/forms', <FormsPagesStudio notify={notify} />)} />
            <Route path="/reports" element={protect('/reports', <ReportsAnalyticsPage />)} />
            <Route path="/ai" element={protect('/ai', <GyanviAiStudio />)} />
            <Route path="/ops" element={protect('/ops', <AdminOpsPage notify={notify} />)} />
            <Route path="/security" element={protect('/security', <SecuritySettingsPage notify={notify} />)} />
            <Route path="/chat" element={<ClientChatbotWidget isStandalone={true} />} />
            {platformAdminPages.map((page) => <Route key={page.path} path={page.path} element={protect(page.path, page.path === '/super-admin/conversations' ? <ConversationsPage notify={notify} isSuperAdmin={true} /> : ['/super-admin', '/super-admin/companies'].includes(page.path) ? <PlatformAdminPage path={page.path} /> : <SuperAdminWorkspacePage path={page.path} />)} />)}
            <Route path="*" element={currentItem ? protect(location.pathname, <ModulePage key={location.pathname + location.search} title={currentItem[0]} canManage={canManage} notify={notify} onConnectionChanged={refreshCampaigns} />) : <Navigate to={getRoleHomePath(role)} replace />} />
          </Routes>
        </main>
      </div>
      {['COMPANY_OWNER', 'COMPANY_ADMIN', 'SUPER_ADMIN'].includes(role) && (
        <CompanyAdminCopilot notify={notify} />
      )}
      {toast && <div className="toast"><Check size={16} />{toast}</div>}
    </div>
  )
}

function Sidebar({ role, user, company, navigation, allowed, open, collapsed, onToggleCollapse, close }) {
  const location = useLocation()
  const activeModulePath = navigation.flatMap((group) => group.items).find(([, path, , children]) =>
    children?.length && (location.pathname === path || location.pathname.startsWith(`${path}/`)))?.[1]
  const [expandedPath, setExpandedPath] = useState(activeModulePath || '')
  useEffect(() => {
    if (activeModulePath) setExpandedPath(activeModulePath)
  }, [activeModulePath])
  const userInitials = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const workspaceName = role === 'SUPER_ADMIN' ? 'Platform workspace' : company?.name || 'Company workspace'
  return (
    <aside id="primary-navigation" className={`sidebar${open ? ' sidebar-open' : ''}`}>
      <div className="brand-row" style={{ height: 'auto', minHeight: 48, padding: '8px 6px 10px', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        {!collapsed && (
          <img
            src={brandLogo}
            alt="Gitakshmi G-AXIS"
            style={{ maxHeight: 36, maxWidth: '165px', width: 'auto', objectFit: 'contain', display: 'block' }}
          />
        )}
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <button className="icon-button mobile-close" onClick={close} aria-label="Close menu"><X size={18} /></button>
      </div>
      {!collapsed && (
        <div style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', border: '1px solid #e9eeeb', borderRadius: 7, padding: '6px 9px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ color: '#0f172a', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{workspaceName}</strong>
          <span style={{ fontSize: 10, color: '#0d9f6e', fontWeight: 700 }}>G-AXIS</span>
        </div>
      )}
      <nav className="sidebar-nav">
        {navigation.map((group) => {
          const visible = group.items.filter((item) => allowed(item[1]))
          if (!visible.length) return null
          return <div className="nav-group" key={group.label}>
            <p className="nav-heading">{group.label}</p>
            {visible.map(([label, path, Icon, children = []]) => {
              const childItems = children
                .filter((child) => !(typeof child === 'object' && child.ownerOnly && role !== 'COMPANY_OWNER'))
                .map((child) => typeof child === 'string' ? { label: child } : child)
              const hasChildren = childItems.length > 0
              const expanded = expandedPath === path
              const isPathActive = location.pathname === path || location.pathname.startsWith(`${path}/`)
              return <div className={`nav-module${expanded ? ' nav-module-expanded' : ''}`} key={path}>
                <div className={`nav-module-row${isPathActive ? ' nav-module-active' : ''}`}>
                  <NavLink to={path} end onClick={() => { if (hasChildren) setExpandedPath(path); close() }} className="nav-link">
                    <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
                  </NavLink>
                  {hasChildren && <button type="button" className="nav-expand-button" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label}`} aria-expanded={expanded} onClick={() => setExpandedPath(expanded ? '' : path)}><ChevronDown size={14} /></button>}
                </div>
                {expanded && hasChildren && <div className="nav-submenu">
                  {childItems.map((child, childIdx) => {
                    const target = child.to || `${path}?tab=${encodeURIComponent(child.label)}`
                    const ChildIcon = navChildIcons[child.label] || ChevronRight
                    const currentTabParam = new URLSearchParams(location.search).get('tab')
                    const isTabActive = currentTabParam
                      ? currentTabParam === child.label
                      : childIdx === 0 && location.pathname === path
                    const isExplicitToActive = child.to
                      ? (child.to.includes('?')
                          ? `${location.pathname}${location.search}` === child.to
                          : location.pathname === child.to)
                      : false
                    const isSublinkActive = child.to ? isExplicitToActive : (location.pathname === path && isTabActive)
                    return <NavLink key={`${path}-${child.label}`} to={target} end onClick={close} className={`nav-sublink${isSublinkActive ? ' nav-sublink-active' : ''}`}>
                      <ChildIcon size={14} strokeWidth={1.8} /><span>{child.label}</span>
                    </NavLink>
                  })}
                </div>}
              </div>
            })}
          </div>
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-profile">
          <Avatar initials={userInitials} color="purple" />
          <div className="profile-copy"><strong>{user.name}</strong><small>{roleLabels[role] || 'User'}</small></div>
        </div>
      </div>
    </aside>
  )
}

function AccessDenied({ homePath }) {
  return <section className="panel module-content"><div className="module-content-icon"><ShieldCheck size={21} /></div><h2>Access restricted</h2><p>Your current role does not have permission to view this area. Contact your workspace administrator if you need access.</p><NavLink className="button button-secondary" to={homePath}>Back to your workspace</NavLink></section>
}

function Topbar({ role, user, company, title, navigation, sidebarOpen, onMenu, allowed, onLogout }) {
  const [profileOpen, setProfileOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [navQuery, setNavQuery] = useState('')
  const navigate = useNavigate()

  const flatItems = navigation.flatMap((g) => g.items).filter((item) => allowed(item[1]))
  const matchedNav = navQuery.trim()
    ? flatItems.filter(([lbl]) => lbl.toLowerCase().includes(navQuery.trim().toLowerCase())).slice(0, 6)
    : []

  const canQuickCreate = ['COMPANY_OWNER', 'COMPANY_ADMIN', 'MARKETING_MANAGER'].includes(role)

  return (
    <header className="topbar">
      <div className="topbar-leading">
        <button className="icon-button mobile-menu" onClick={onMenu} aria-label="Open navigation" aria-controls="primary-navigation" aria-expanded={sidebarOpen}><Menu size={20} /></button>
        <div className="breadcrumb">
          <span>{company?.name || 'G-AXIS'}</span>
          <ChevronRight size={14} />
          <strong>{title}</strong>
        </div>
      </div>
      <div className="topbar-actions">
        <div className="global-search-wrap">
          <div className="global-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              placeholder="Jump to module..."
              aria-label="Jump to module"
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
            />
          </div>
          {matchedNav.length > 0 && (
            <div className="search-results">
              {matchedNav.map(([lbl, path]) => (
                <button key={path} type="button" onClick={() => { setNavQuery(''); navigate(path) }}>
                  <span>{lbl}</span>
                  <ChevronRight size={12} />
                </button>
              ))}
            </div>
          )}
        </div>

        {canQuickCreate && (
          <div className="quick-create-wrap">
            <button type="button" className="button button-primary" style={{ height: 32, fontSize: 12.5, padding: '0 10px' }} onClick={() => setQuickOpen((v) => !v)}>
              <Plus size={14} /> Quick Create
            </button>
            {quickOpen && (
              <div className="quick-create-menu" onMouseLeave={() => setQuickOpen(false)}>
                <button type="button" onClick={() => { setQuickOpen(false); navigate('/campaigns/create') }}><Send size={13} /> New Campaign</button>
                <button type="button" onClick={() => { setQuickOpen(false); navigate('/contacts?tab=Import%20Contacts') }}><CloudUpload size={13} /> Import Contacts</button>
                <button type="button" onClick={() => { setQuickOpen(false); navigate('/ab-tests') }}><Target size={13} /> New A/B Test</button>
                <button type="button" onClick={() => { setQuickOpen(false); navigate('/automation') }}><Zap size={13} /> New Automation</button>
              </div>
            )}
          </div>
        )}

        <button className="top-profile" onClick={() => setProfileOpen(!profileOpen)}>
          <Avatar initials={user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()} color="purple" small /><span>{user.name}</span><ChevronDown size={14} />
        </button>
        {profileOpen && (
          <div className="profile-menu" onMouseLeave={() => setProfileOpen(false)}>
            <strong>{user.name}</strong>
            <span>{roleLabels[role] || 'User'}</span>
            <button type="button" onClick={() => { setProfileOpen(false); navigate('/security') }}><LockKeyhole size={14} /> Account Security (2FA)</button>
            <button type="button" onClick={onLogout}><LogOut size={14} /> Sign out</button>
          </div>
        )}
      </div>
    </header>
  )
}

function PageHeading({ eyebrow, title, description, children, className = '', actionsClassName = '' }) {
  return <div className={`page-heading ${className}`}>
    <div>{eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}<h1>{title}</h1>{description ? <p className="page-description">{description}</p> : null}</div>
    {children && <div className={`heading-actions ${actionsClassName}`}>{children}</div>}
  </div>
}

function Button({ children, icon: Icon, variant = 'primary', onClick, type = 'button', className = '', disabled = false }) {
  return <button type={type} className={`button button-${variant} ${className}`} onClick={onClick} disabled={disabled}>{Icon && <Icon size={16} strokeWidth={2} />}{children}</button>
}

function SelectMenu({ value, options, onChange, ariaLabel, icon: Icon, className = '' }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const listId = `select-menu-${useId().replaceAll(':', '')}`
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value))

  useEffect(() => {
    if (!open) return undefined
    const closeOnOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      } else if (event.key === 'Tab') {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    rootRef.current?.querySelector('[role="option"][aria-selected="true"]')?.focus()
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  function moveFocus(event, index) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const nextIndex = event.key === 'Home' ? 0
      : event.key === 'End' ? options.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
    rootRef.current?.querySelectorAll('[role="option"]')[nextIndex]?.focus()
  }

  const selectedOption = options.find((option) => option.value === value) || options[0]
  return <div ref={rootRef} className={`select-menu${className ? ` ${className}` : ''}`}>
    <button ref={triggerRef} className="select-menu-trigger" type="button" role="combobox" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((shown) => !shown)} onKeyDown={(event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        setOpen(true)
      }
    }}>
      {Icon && <Icon className="select-menu-leading-icon" size={16} aria-hidden="true" />}
      <span className="select-menu-value">{selectedOption?.label || ''}</span>
      <ChevronDown className="select-menu-chevron" size={16} aria-hidden="true" />
    </button>
    {open && <div id={listId} className="select-menu-options" role="listbox" aria-label={ariaLabel}>
      {options.map((option, index) => <button key={option.value} className={`select-menu-option${option.value === value ? ' selected' : ''}`} type="button" role="option" aria-selected={option.value === value} tabIndex={index === selectedIndex ? 0 : -1} onKeyDown={(event) => moveFocus(event, index)} onClick={() => {
        onChange(option.value)
        setOpen(false)
        triggerRef.current?.focus()
      }}>{option.label}{option.value === value && <Check size={15} aria-hidden="true" />}</button>)}
    </div>}
  </div>
}

function DemoPreviewNotice() {
  return <div className="wizard-info" role="status"><Info size={15} />This screen is a preview; live data and actions are not connected.</div>
}

function CreateCompanyModal({ isOpen, onClose, onSuccess }) {
  const [companyName, setCompanyName] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (!isOpen) return null

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (!companyName.trim() || !ownerName.trim() || !email.trim() || !phone.trim() || !password) {
      setError('Please fill in all required fields.')
      return
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.')
      return
    }

    setSubmitting(true)
    try {
      const response = await apiClient.post('/platform/companies', {
        companyName: companyName.trim(),
        ownerName: ownerName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      })
      onSuccess?.(response.data.data.company)
      onClose()
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create company workspace.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(100%, 480px)' }}>
        <header>
          <div>
            <h2>Create New Company</h2>
            <p>Set up a new company workspace and owner account.</p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={18} />
          </button>
        </header>

        {error && <p className="campaign-form-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}

        <form onSubmit={handleSubmit} className="contact-form">
          <label>
            Company Name *
            <input
              type="text"
              required
              placeholder="e.g. Acme Corporation"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label>
            Owner Full Name *
            <input
              type="text"
              required
              placeholder="e.g. Rahul Patel"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              disabled={submitting}
            />
          </label>

          <div className="form-two-col">
            <label>
              Owner Email *
              <input
                type="email"
                required
                placeholder="owner@acme.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </label>

            <label>
              Owner Phone *
              <input
                type="tel"
                required
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={submitting}
              />
            </label>
          </div>

          <label>
            Account Password *
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                style={{ paddingRight: 40 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                style={{
                  position: 'absolute',
                  right: 10,
                  border: 0,
                  background: 'none',
                  cursor: 'pointer',
                  color: '#85948b',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          <div style={{ background: '#f4fbf7', border: '1px solid #d1fae5', borderRadius: 6, padding: '10px 12px', fontSize: 12, color: '#065f46', marginTop: 4 }}>
            💡 The company owner can immediately sign in at <strong>/login</strong> using this email and password.
          </div>

          <div className="modal-actions" style={{ marginTop: 12 }}>
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting ? 'Creating Company…' : 'Create Company'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function PlatformAdminPage({ path }) {
  const isCompanies = path === '/super-admin/companies'
  const [overview, setOverview] = useState(null)
  const [companies, setCompanies] = useState([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [loadingPlatform, setLoadingPlatform] = useState(true)
  const [busyCompanyId, setBusyCompanyId] = useState('')
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)

  const loadPlatform = useCallback(async () => {
    setLoadingPlatform(true)
    setError('')
    try {
      if (isCompanies) {
        const response = await apiClient.get('/platform/companies', { params: { search: query, limit: 100 } })
        setCompanies(response.data.data.companies)
      } else {
        const response = await apiClient.get('/platform/overview')
        setOverview(response.data.data)
      }
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Could not load live platform data.')
    } finally {
      setLoadingPlatform(false)
    }
  }, [isCompanies, query])

  useEffect(() => { queueMicrotask(() => { loadPlatform() }) }, [loadPlatform])

  async function setCompanyStatus(company, status) {
    setBusyCompanyId(company.id)
    setError('')
    try {
      const response = await apiClient.patch(`/platform/companies/${company.id}/status`, { status })
      setCompanies((previous) => previous.map((item) => item.id === company.id
        ? { ...item, status: response.data.data.company.status }
        : item))
    } catch (updateError) {
      setError(updateError.response?.data?.message || 'Could not update company status.')
    } finally {
      setBusyCompanyId('')
    }
  }

  const title = isCompanies ? 'Companies' : 'Platform overview'
  return <>
    <PageHeading eyebrow="PLATFORM ADMINISTRATION" title={title} description={isCompanies
      ? 'Live company directory. Blocking a company prevents its members from accessing protected workspace APIs.'
      : 'Live counts across registered company workspaces.'}>
    </PageHeading>
    {error && <p className="campaign-form-error" role="alert">{error}</p>}
    {successMessage && <div className="wizard-info" style={{ background: '#f0fdf4', borderColor: '#bbf7d0', color: '#166534', marginBottom: 15 }} role="status"><Check size={16} />{successMessage}</div>}
    {isCompanies
      ? <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h2>Company workspaces</h2>
            <p>Owner, active users, and contact counts from the platform database.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <label className="table-search">
              <Search size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search companies" />
            </label>
            <Button variant="primary" onClick={() => setIsCreateModalOpen(true)}>
              <Plus size={16} /> Create Company
            </Button>
          </div>
        </div>
        {loadingPlatform ? <LoadingSkeleton variant="table" label="Loading companies" />
          : <div className="table-scroll"><table className="company-directory-table"><thead><tr><th>Company</th><th>Owner</th><th>Members</th><th>Contacts</th><th>Status</th><th>Action</th></tr></thead><tbody>
            {companies.map((company) => <tr key={company.id}><td><strong>{company.name}</strong><small className="subtle-small">{new Date(company.createdAt).toLocaleDateString()}</small></td><td><strong className="company-owner-name">{company.owner?.name || 'Owner not found'}</strong><small className="subtle-small">{company.owner?.email || 'Email not available'}</small></td><td>{company.users}</td><td>{company.contacts}</td><td><Badge tone={company.status === 'ACTIVE' ? 'green' : 'amber'}>{company.status}</Badge></td><td><Button variant="secondary" disabled={busyCompanyId === company.id} onClick={() => setCompanyStatus(company, company.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE')}>{busyCompanyId === company.id ? 'Saving…' : company.status === 'ACTIVE' ? 'Block' : 'Activate'}</Button></td></tr>)}
            {!companies.length && <tr><td colSpan="6"><div className="empty-state">No company workspaces found.</div></td></tr>}
          </tbody></table></div>}
      </section>
      : loadingPlatform ? <LoadingSkeleton variant="metrics" count={9} label="Loading platform metrics" />
        : overview && <section className="metric-grid">
          {[
            ['Companies', overview.companies],
            ['Active companies', overview.activeCompanies],
            ['Blocked companies', overview.blockedCompanies],
            ['Company owners', overview.owners],
            ['Company admins', overview.admins],
            ['Agents', overview.agents],
            ['Contacts', overview.contacts],
            ['Outbound message records', overview.outboundMessages],
            ['Open CRM tasks', overview.openTasks],
          ].map(([label, value]) => <article className="metric-card" key={label}><p className="metric-label">{label}</p><div className="metric-value">{value.toLocaleString()}</div></article>)}
        </section>}
    <CreateCompanyModal
      isOpen={isCreateModalOpen}
      onClose={() => setIsCreateModalOpen(false)}
      onSuccess={(newCompany) => {
        setSuccessMessage(`Company "${newCompany.name}" and owner account created successfully!`)
        setTimeout(() => setSuccessMessage(''), 5000)
        loadPlatform()
      }}
    />
  </>
}

function Dashboard({ notify }) {
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState('')
  const [loadingDashboard, setLoadingDashboard] = useState(true)
  const { user, company } = useAuth()
  const navigate = useNavigate()

  const todayIso = new Date().toISOString().slice(0, 10)
  const sevenDaysAgoIso = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const [dateMode, setDateMode] = useState('7')
  const [draftStart, setDraftStart] = useState(sevenDaysAgoIso)
  const [draftEnd, setDraftEnd] = useState(todayIso)
  const [appliedRange, setAppliedRange] = useState({ startDate: sevenDaysAgoIso, endDate: todayIso })

  const loadDashboard = useCallback(async () => {
    setLoadingDashboard(true)
    setError('')
    try {
      const params = dateMode === 'custom'
        ? { startDate: appliedRange.startDate, endDate: appliedRange.endDate }
        : { days: Number(dateMode) }
      const response = await apiClient.get('/company/dashboard', { params })
      setDashboard(response.data.data)
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Could not load live company metrics.')
    } finally {
      setLoadingDashboard(false)
    }
  }, [dateMode, appliedRange.startDate, appliedRange.endDate])

  useEffect(() => { queueMicrotask(() => { loadDashboard() }) }, [loadDashboard])

  const applyCustomRange = (event) => {
    event?.preventDefault()
    if (!draftStart || !draftEnd) return
    const [s, e] = draftStart <= draftEnd ? [draftStart, draftEnd] : [draftEnd, draftStart]
    setDraftStart(s)
    setDraftEnd(e)
    setAppliedRange({ startDate: s, endDate: e })
  }

  const periodLabel = dateMode === 'custom'
    ? `${appliedRange.startDate} to ${appliedRange.endDate}`
    : dateMode === '1' ? 'today' : dateMode === '30' ? 'this month' : `last ${dateMode}d`
  const m = dashboard?.metrics || {}
  const cc = dashboard?.commandCenter || {}

  const emailsSentCount = m.smtpAccepted ?? 0
  const emailsOpenedCount = m.uniqueOpens ?? 0
  const openRatePct = emailsSentCount > 0 ? ((emailsOpenedCount / emailsSentCount) * 100).toFixed(1) : '0.0'

  const formatShortDateTime = (value) => {
    if (!value) return 'Just now'
    const dt = new Date(value)
    if (Number.isNaN(dt.getTime())) return '—'
    return dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  }

  function exportDashboard() {
    if (!dashboard) return
    const csv = [
      ['Metric', 'Value'],
      ['Total Audience', m.contacts ?? 0],
      ['Active Subscribers', m.optedIn ?? 0],
      [`Emails Sent (${periodLabel})`, emailsSentCount],
      [`Emails Opened (${periodLabel})`, `${emailsOpenedCount} (${openRatePct}%)`],
      [`Link Clicks (${periodLabel})`, m.uniqueClicks ?? 0],
      [`Customer Replies (${periodLabel})`, m.humanReplies ?? 0],
      ['New Leads (CRM)', m.leads ?? 0],
      ['Active CRM Leads', m.openLeads ?? 0],
      ['Won CRM Leads', m.wonLeads ?? 0],
      ['Open Follow-up Tasks', m.openTasks ?? 0],
    ].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `company-dashboard-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
    notify('Dashboard report exported cleanly.')
  }

  const metrics = dashboard ? [
    { label: 'Total Audience', value: m.contacts ?? 0, detail: `${m.optedIn ?? 0} active contacts`, icon: Users, tone: 'green', onClick: () => navigate('/contacts'), actionLabel: 'View Contacts' },
    { label: 'Emails Sent', value: emailsSentCount, detail: `Delivered (${periodLabel})`, icon: Send, tone: 'blue', onClick: () => navigate('/campaigns'), actionLabel: 'View Campaigns' },
    { label: 'Emails Opened', value: `${emailsOpenedCount} (${openRatePct}%)`, detail: `Open rate (${periodLabel})`, icon: Eye, tone: 'green', onClick: () => navigate('/reports'), actionLabel: 'Open Reports' },
    { label: 'Link Clicks', value: m.uniqueClicks ?? 0, detail: `Clicked links (${periodLabel})`, icon: MousePointerClick, tone: 'violet', onClick: () => navigate('/reports'), actionLabel: 'Click Analytics' },
    { label: 'Customer Replies', value: m.humanReplies ?? 0, detail: `${m.unreadReplies ?? 0} unread in Reply Inbox`, icon: MessageSquare, tone: 'amber', onClick: () => navigate('/email-inbox'), actionLabel: 'Open Inbox' },
    { label: 'New Leads (CRM)', value: m.leads ?? 0, detail: `${m.openLeads ?? 0} open · ${m.wonLeads ?? 0} won`, icon: TrendingUp, tone: 'green', onClick: () => navigate('/crm'), actionLabel: 'View CRM' },
  ] : []

  const rawStatusMap = Object.fromEntries((cc.statusDistribution || []).map((s) => [String(s.status || '').toUpperCase(), s.count || 0]))
  const campaignSummaryData = [
    { status: 'Completed', count: rawStatusMap.COMPLETED || 0, color: '#10b981' },
    { status: 'Scheduled', count: (rawStatusMap.SCHEDULED || 0) + (rawStatusMap.PENDING_APPROVAL || 0), color: '#f59e0b' },
    { status: 'Draft', count: rawStatusMap.DRAFT || 0, color: '#64748b' },
    ...((rawStatusMap.PROCESSING || 0) + (rawStatusMap.QUEUED || 0) + (rawStatusMap.PENDING || 0) > 0
      ? [{ status: 'Running', count: (rawStatusMap.PROCESSING || 0) + (rawStatusMap.QUEUED || 0) + (rawStatusMap.PENDING || 0), color: '#3b82f6' }]
      : []),
  ]
  const hasCampaignSummary = campaignSummaryData.some((d) => d.count > 0)

  const visibleRecentCampaigns = (cc.recentCampaigns || cc.topCampaigns || [])
    .filter((c) => !/\btest\b/i.test(String(c.campaignName || '')))
    .slice(0, 5)

  const recentLeadsList = (cc.recentLeads || []).slice(0, 3)
  const recentRepliesList = (cc.recentReplies || []).slice(0, 3)
  const upcomingTasksList = (dashboard?.upcomingTasks || []).slice(0, 3)

  return <>
    <PageHeader
      eyebrow={company?.name || 'WORKSPACE OVERVIEW'}
      title={`Welcome, ${user.name}`}
      subtitle="Clear daily overview of your audience, campaign performance, and customer follow-ups."
      actions={<>
        <select
          className="filter-select"
          aria-label="Dashboard date range"
          value={dateMode}
          onChange={(e) => setDateMode(e.target.value)}
          style={{
            backgroundColor: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 8,
            padding: '0 12px',
            height: 38,
            fontSize: 13,
            fontWeight: 600,
            color: '#1e293b',
            cursor: 'pointer',
          }}
        >
          <option value="1">Today</option>
          <option value="3">Last 3 days</option>
          <option value="7">Last 7 days</option>
          <option value="30">This Month</option>
          <option value="90">Last 90 days</option>
          <option value="custom">Custom Range…</option>
        </select>
        <Button icon={Plus} variant="primary" onClick={() => navigate('/campaigns/create')}>New Campaign</Button>
        <Button icon={UserPlus} variant="secondary" onClick={() => navigate('/contacts?tab=Import%20Contacts')}>Import Contacts</Button>
        <Button icon={Download} variant="secondary" onClick={exportDashboard} disabled={!dashboard}>Export Report</Button>
      </>}
    />

    {dateMode === 'custom' && (
      <form className="gaxis-custom-date-bar" onSubmit={applyCustomRange}>
        <Calendar size={15} color="#0d9f6e" />
        <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>Custom Range:</span>
        <label>
          From
          <input type="date" aria-label="Custom start date" value={draftStart} max={todayIso} onChange={(e) => setDraftStart(e.target.value)} required />
        </label>
        <label>
          To
          <input type="date" aria-label="Custom end date" value={draftEnd} max={todayIso} onChange={(e) => setDraftEnd(e.target.value)} required />
        </label>
        <Button type="submit" variant="primary">Apply</Button>
        <Button type="button" variant="secondary" onClick={() => setDateMode('7')}>Reset (7d)</Button>
      </form>
    )}

    {error && <p className="campaign-form-error" role="alert">{error}</p>}

    {/* 6 Clickable Executive KPI Cards (2 rows of 3 on desktop) */}
    <section className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))' }}>
      {loadingDashboard ? (
        <LoadingSkeleton variant="metrics" label="Loading company metrics" />
      ) : (
        metrics.map((item) => (
          <MetricCard
            key={item.label}
            label={item.label}
            value={item.value}
            detail={item.detail}
            icon={item.icon}
            tone={item.tone}
            onClick={item.onClick}
            actionLabel={item.actionLabel}
          />
        ))
      )}
    </section>

    {/* Middle Analytics Charts Row */}
    {dashboard && (
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, marginTop: 18 }}>
        <ChartContainer
          title={`Email Performance (${periodLabel})`}
          subtitle="Daily emails sent and opened across your campaigns"
          isEmpty={!cc.activityTrend?.length}
          emptyText="No email campaign activity recorded in this period."
          height={240}
          actions={
            <div style={{ display: 'flex', gap: 10, fontSize: 11.5, fontWeight: 600, color: '#475569' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981' }} /> Sent</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: '#3b82f6' }} /> Opened</span>
            </div>
          }
        >
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={cc.activityTrend || []} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="gaxisSentFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gaxisOpenFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
              <RechartsTooltip />
              <Area type="monotone" dataKey="sent" name="Emails Sent" stroke="#10b981" fill="url(#gaxisSentFill)" strokeWidth={2.5} />
              <Area type="monotone" dataKey="opens" name="Emails Opened" stroke="#3b82f6" fill="url(#gaxisOpenFill)" strokeWidth={2.5} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartContainer>

        <ChartContainer
          title="Campaign Summary"
          subtitle="Completed, Scheduled, and Draft campaigns"
          isEmpty={!hasCampaignSummary}
          emptyText="Create your first campaign to see campaign summary."
          height={240}
          actions={<NavLink to="/campaigns" className="text-link">All campaigns <ArrowRight size={13} /></NavLink>}
        >
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={campaignSummaryData} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
              <RechartsTooltip />
              <Bar dataKey="count" name="Campaigns" radius={[8, 8, 0, 0]} maxBarSize={54}>
                {campaignSummaryData.map((entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartContainer>
      </section>
    )}

    {/* Bottom Daily Action Section */}
    {dashboard && (
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16, marginTop: 18 }}>
        <div className="panel activity-panel">
          <div className="panel-heading">
            <div><h2>Recent Campaigns</h2><p>Latest broadcasts with date &amp; time</p></div>
            <NavLink to="/campaigns" className="text-link">View All <ArrowRight size={14} /></NavLink>
          </div>
          <div className="activity-list">
            {visibleRecentCampaigns.length ? visibleRecentCampaigns.map((c) => (
              <div className="activity-row gaxis-dash-row" key={c._id} onClick={() => navigate('/campaigns')}>
                <div className="activity-name">
                  <strong>{c.campaignName} • {formatShortDateTime(c.completedAt || c.scheduledAt || c.createdAt)}</strong>
                  <span>{c.metrics?.successCount ?? c.sent ?? 0} sent · {c.metrics?.openCount ?? c.opens ?? 0} opened · {c.metrics?.clickCount ?? c.clicks ?? 0} clicked</span>
                </div>
                <StatusBadge status={c.status} />
              </div>
            )) : <div className="empty-state">No customer campaigns sent yet.</div>}
          </div>
        </div>

        <div className="panel activity-panel">
          <div className="panel-heading">
            <div><h2>Upcoming &amp; Scheduled</h2><p>Next scheduled campaigns</p></div>
            <NavLink to="/campaigns?view=calendar" className="text-link">Calendar <ArrowRight size={14} /></NavLink>
          </div>
          <div className="activity-list">
            {(cc.upcomingCampaigns || []).length ? cc.upcomingCampaigns.map((c) => (
              <div className="activity-row gaxis-dash-row" key={c._id} onClick={() => navigate('/campaigns')}>
                <span className="focus-icon focus-amber"><Calendar size={15} /></span>
                <div className="activity-name">
                  <strong>{c.campaignName}</strong>
                  <span>{c.scheduledAt ? formatShortDateTime(c.scheduledAt) : 'Recurring schedule'}</span>
                </div>
                <StatusBadge status={c.status} />
              </div>
            )) : (
              <div className="empty-state" style={{ gap: 10 }}>
                <Calendar size={20} color="#64748b" />
                <span>No campaigns scheduled right now.</span>
                <Button icon={Plus} variant="primary" onClick={() => navigate('/campaigns/create')}>Schedule Campaign</Button>
              </div>
            )}
          </div>
        </div>

        <div className="panel activity-panel">
          <div className="panel-heading">
            <div><h2>Follow-up Tasks &amp; Replies</h2><p>Chatbot leads, customer replies &amp; CRM tasks</p></div>
            <Button variant="secondary" onClick={() => navigate('/crm')}>View in CRM</Button>
          </div>
          <div className="activity-list">
            {recentRepliesList.map((r) => (
              <div className="activity-row gaxis-dash-row" key={`reply-${r._id}`} onClick={() => navigate('/email-inbox')}>
                <Avatar initials={(r.contactId?.name || r.fromEmail || '?').slice(0, 2).toUpperCase()} />
                <div className="activity-name">
                  <strong>{r.contactId?.name || r.fromEmail || 'Customer Reply'}</strong>
                  <span>Email Reply · {r.subject || r.snippet || 'Reply thread'}</span>
                </div>
                <StatusBadge status={r.status || 'OPEN'} />
              </div>
            ))}
            {recentLeadsList.map((lead) => (
              <div className="activity-row gaxis-dash-row" key={`lead-${lead._id}`} onClick={() => navigate('/crm')}>
                <Avatar initials={(lead.contactId?.name || lead.title || 'L').slice(0, 2).toUpperCase()} />
                <div className="activity-name">
                  <strong>{lead.contactId?.name || lead.title}</strong>
                  <span>CRM Lead ({lead.source || 'Inbound'}) · {formatShortDateTime(lead.createdAt)}</span>
                </div>
                <StatusBadge status={lead.stage || 'NEW'} />
              </div>
            ))}
            {upcomingTasksList.map((task) => (
              <div className="activity-row gaxis-dash-row" key={`task-${task._id}`} onClick={() => navigate('/crm')}>
                <span className="focus-icon focus-amber"><Clock3 size={15} /></span>
                <div className="activity-name">
                  <strong>{task.title}</strong>
                  <span>{task.leadId?.title || 'Follow-up task'}{task.assignedAgentId?.name ? ` · ${task.assignedAgentId.name}` : ''}</span>
                </div>
                <span className="activity-time">{task.dueAt ? new Date(task.dueAt).toLocaleDateString() : 'Open'}</span>
              </div>
            ))}
            {!recentRepliesList.length && !recentLeadsList.length && !upcomingTasksList.length && (
              <div className="empty-state" style={{ gap: 10 }}>
                <span>No pending replies, chatbot leads, or follow-up tasks.</span>
                <Button variant="secondary" onClick={() => navigate('/crm')}>View in CRM</Button>
              </div>
            )}
          </div>
        </div>
      </section>
    )}
    {loadingDashboard && <div className="dashboard-bottom"><section className="panel activity-panel"><LoadingSkeleton variant="list" count={3} label="Loading recent campaigns" /></section><section className="panel campaign-activity"><LoadingSkeleton variant="list" count={3} label="Loading follow-ups" /></section></div>}
  </>
}

function InboxPage({ notify }) {
  const { user } = useAuth()
  const [contacts, setContacts] = useState([])
  const [activeId, setActiveId] = useState('')
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [activeContact, setActiveContact] = useState(null)
  const [messages, setMessages] = useState([])
  const [loadingConversation, setLoadingConversation] = useState(false)
  const [templates, setTemplates] = useState([])
  const [templateId, setTemplateId] = useState('')
  const [language, setLanguage] = useState('en')
  const [variables, setVariables] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [historyWarning, setHistoryWarning] = useState('')
  const [sending, setSending] = useState(false)
  const [query, setQuery] = useState('')
  const [inboxTab, setInboxTab] = useState('all')
  const [tagFilter, setTagFilter] = useState('')
  const [showContactDetails, setShowContactDetails] = useState(false)

  const loadContacts = useCallback(async () => {
    try {
      const response = await apiClient.get('/contacts', { params: { limit: 100 } })
      const loadedContacts = response.data.data.contacts
      setContacts(loadedContacts)
      setActiveId((previous) => previous || loadedContacts[0]?.id || '')
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Could not load contacts for the messaging workspace.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    queueMicrotask(() => { loadContacts() })
  }, [loadContacts])

  useEffect(() => {
    let active = true
    async function loadConversation(silent = false) {
      if (!silent) {
        setMessages([])
        setActiveContact(null)
        setError('')
        setHistoryWarning('')
        setLoadingConversation(Boolean(activeId))
      }
      if (!activeId) return
      try {
        const [messageResponse, templateResponse] = await Promise.all([
          apiClient.get(`/contacts/${activeId}/messages`),
          apiClient.get('/contacts/templates'),
        ])
        if (!active) return
        const availableTemplates = templateResponse.data.data.templates || []
        const approvedTemplates = availableTemplates.filter((template) =>
          ['approved', 'active'].includes(String(template.status || template.approval_status || template.state || '').toLowerCase()))
        setActiveContact(messageResponse.data.data.contact)
        setMessages(messageResponse.data.data.messages || [])
        setHistoryWarning(messageResponse.data.data.historyWarning || '')
        setTemplates(availableTemplates)
        if (!silent && !templateId) {
          const defaultTemplate = approvedTemplates[0]
          const defaultTemplateLanguage = defaultTemplate?.language_code || defaultTemplate?.language || 'en'
          setTemplateId(String(defaultTemplate?.id || defaultTemplate?.template_id || defaultTemplate?.name || ''))
          setLanguage(/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(defaultTemplateLanguage) ? defaultTemplateLanguage : 'en')
        }
      } catch (loadError) {
        if (active && !silent) setError(loadError.response?.data?.message || 'Could not load the message history or approved templates.')
      } finally {
        if (active && !silent) setLoadingConversation(false)
      }
    }
    loadConversation(false)
    const interval = setInterval(() => {
      loadConversation(true)
    }, 4000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [activeId, templateId])

  async function verifyNumber() {
    try {
      const response = await apiClient.post(`/contacts/${activeId}/verify`)
      setActiveContact(response.data.data.contact)
      setContacts((previous) => previous.map((contact) => contact.id === activeId ? response.data.data.contact : contact))
      notify(response.data.data.verificationPending
        ? 'WACM is checking this number. Check status again later.'
        : response.data.data.contact.whatsappValid
          ? 'WACM verified this WhatsApp number.'
          : 'WACM reports that this number is not WhatsApp-reachable.')
    } catch (verifyError) {
      setError(verifyError.response?.data?.message || 'Could not verify this phone number.')
    }
  }

  async function sendTemplate(event) {
    event.preventDefault()
    if (!activeId || !templateId) return
    setSending(true)
    setError('')
    try {
      const response = await apiClient.post(`/contacts/${activeId}/messages/templates`, {
        templateId,
        language,
        variables: variables.split('\n').map((value) => value.trim()).filter(Boolean),
      })
      setMessages((previous) => [...previous, response.data.data.message])
      setVariables('')
      notify('WACM accepted the approved-template message.')
    } catch (sendError) {
      setError(sendError.response?.data?.message || 'Could not send this template message.')
    } finally {
      setSending(false)
    }
  }

  const selectedTemplate = templates.find((template) => String(template.id || template.template_id || template.name) === templateId)
  const getUnreadCount = (contact) => {
    const value = contact.unreadCount ?? contact.unread_count ?? contact.unreadMessages ?? contact.unread_messages
    return Number.isFinite(Number(value)) ? Number(value) : (contact.isUnread === true || contact.is_unread === true ? 1 : 0)
  }
  const hasUnreadData = contacts.some((contact) => ['unreadCount', 'unread_count', 'unreadMessages', 'unread_messages', 'isUnread', 'is_unread'].some((key) => key in contact))
  const mineContacts = contacts.filter((contact) => String(contact.assignedAgentId || '') === String(user?.id || ''))
  const allTags = [...new Set(contacts.flatMap((contact) => (Array.isArray(contact.tags) ? contact.tags : []).map((tag) => String(tag).trim()).filter(Boolean)))].sort()
  const visibleContacts = contacts.filter((contact) => {
    const matchesQuery = `${contact.name || ''} ${contact.phone || ''}`.toLowerCase().includes(query.trim().toLowerCase())
    const matchesTab = inboxTab === 'all'
      || (inboxTab === 'mine' && String(contact.assignedAgentId || '') === String(user?.id || ''))
      || (inboxTab === 'unread' && getUnreadCount(contact) > 0)
    const matchesTag = !tagFilter || (Array.isArray(contact.tags) && contact.tags.includes(tagFilter))
    return matchesQuery && matchesTab && matchesTag
  })
  const selectedContact = activeContact || contacts.find((contact) => contact.id === activeId)
  const validInboundTimes = messages.filter((message) => message.direction === 'INBOUND' && Number.isFinite(new Date(message.createdAt).getTime()))
  const lastInbound = validInboundTimes.length ? validInboundTimes.reduce((latest, message) => new Date(message.createdAt) > new Date(latest.createdAt) ? message : latest) : null
  const replyWindowOpen = lastInbound && Date.now() - new Date(lastInbound.createdAt).getTime() < 24 * 60 * 60 * 1000

  return <div className={`inbox-layout${mobileChatOpen ? ' mobile-chat-open' : ''}${showContactDetails ? ' show-contact-details' : ''}`}>
    <aside className="inbox-list-panel">
      <label className="inbox-search"><Search size={15} /><input placeholder="Search name or phone" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <div className="inbox-filter-tabs" role="tablist" aria-label="Inbox views">
        {[['all', 'All', contacts.length, true], ['mine', 'Mine', mineContacts.length, true], ['unread', 'Unread', hasUnreadData ? contacts.reduce((total, contact) => total + getUnreadCount(contact), 0) : null, hasUnreadData]].map(([key, label, count, enabled]) => <button type="button" role="tab" aria-selected={inboxTab === key} title={!enabled ? 'Unread state is not provided by the connected inbox API' : undefined} disabled={!enabled} key={key} className={inboxTab === key ? 'active' : ''} onClick={() => setInboxTab(key)}>{label}{count !== null && <span>{count}</span>}</button>)}
      </div>
      <div className="inbox-tag-filter"><SelectMenu className="inbox-tag-select" ariaLabel="Filter contacts by tag" icon={Tag} value={tagFilter} onChange={setTagFilter} options={[{ value: '', label: 'All tags' }, ...allTags.map((tag) => ({ value: tag, label: tag }))]} /></div>
      {loading ? <LoadingSkeleton variant="list" label="Loading contacts" />
        : <div className="conversation-list">{visibleContacts.map((contact) => <button key={contact.id} onClick={() => { setActiveId(contact.id); setMobileChatOpen(true); setShowContactDetails(false) }} className={`conversation-item${activeId === contact.id ? ' conversation-selected' : ''}`}><div className="conversation-avatar"><Avatar initials={(contact.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2)} color="blue" /></div><div className="conversation-copy"><div><strong>{contact.name}</strong>{getUnreadCount(contact) > 0 && <b className="unread-indicator" aria-label={`${getUnreadCount(contact)} unread`}>{getUnreadCount(contact)}</b>}</div><p>{contact.phone}</p><div className="conversation-meta"><span>{contact.consentStatus === 'OPTED_IN' ? 'Opted in' : 'Consent required'}</span></div></div></button>)}{!visibleContacts.length && <div className="inbox-filter-empty">No contacts match these filters.</div>}</div>}
      {!loading && !contacts.length && <div className="empty-state"><Users size={20} /><strong>No workspace contacts</strong><span>Add or import opted-in contacts before messaging.</span></div>}
    </aside>
    <section className="chat-panel">
      <header className="chat-header"><button className="mobile-chat-back icon-button" type="button" onClick={() => setMobileChatOpen(false)} aria-label="Back to contacts"><ChevronLeft size={19} /></button><div className="chat-person"><Avatar initials={activeContact?.name?.split(' ').map((part) => part[0]).join('').slice(0, 2) || '?'} color="blue" /><div><strong>{activeContact?.name || 'Select a contact'}</strong><span>{activeContact?.phone || 'Choose a contact to view messages'}</span></div></div><div className="chat-actions">{activeContact && <span className="chat-channel-label">WhatsApp</span>}<button className={`icon-button${showContactDetails ? ' active' : ''}`} type="button" onClick={() => setShowContactDetails((shown) => !shown)} aria-label="Toggle contact details" aria-expanded={showContactDetails}><Info size={17} /></button></div></header>
      <div className="chat-thread">
        {error && <p className="campaign-form-error" role="alert">{error}</p>}
        {loadingConversation && <LoadingSkeleton variant="messages" count={4} label="Loading conversation" />}
        {historyWarning && <p className="wizard-info" role="status"><Info size={15} />{historyWarning}</p>}
        {activeContact && activeContact.whatsappValid !== true && <div className="wizard-info"><Info size={15} />{activeContact.whatsappCheckStatus === 'PENDING' ? 'WACM is checking this number. Wait a little, then check the status again.' : 'Verify this number with WACM before sending. Number verification does not send a WhatsApp message.'}<button className="button button-secondary" type="button" onClick={verifyNumber}>{activeContact.whatsappCheckStatus === 'PENDING' ? 'Check status' : 'Verify number'}</button></div>}
        {activeContact && activeContact.consentStatus !== 'OPTED_IN' && <div className="campaign-form-error" role="alert">This contact does not have recorded WhatsApp opt-in; sending is disabled.</div>}
        {!loadingConversation && messages.map((message) => {
          // WhatsApp-style tick logic
          const isRead = message.status === 'READ'
          const isDelivered = message.status === 'DELIVERED'
          const isSent = message.status === 'SENT' || message.status === 'QUEUED'
          const isFailed = message.status === 'FAILED'

          let tickMark = null
          if (message.direction === 'OUTBOUND') {
            if (isFailed) {
              tickMark = <span style={{ marginLeft: 4, color: '#e53e3e', fontSize: 12 }}>✗</span>
            } else if (isRead) {
              // Green double tick — recipient has SEEN the message (like WhatsApp blue ticks but app green)
              tickMark = (
                <span style={{ marginLeft: 4, fontSize: 12, letterSpacing: '-2px', color: '#25D366', fontWeight: 'bold' }}>
                  ✓✓
                </span>
              )
            } else if (isDelivered) {
              // Grey double tick — delivered to phone but not yet read
              tickMark = (
                <span style={{ marginLeft: 4, fontSize: 12, letterSpacing: '-2px', color: '#a0a0a0' }}>
                  ✓✓
                </span>
              )
            } else {
              // Single grey tick — sent to server
              tickMark = <span style={{ marginLeft: 4, color: '#a0a0a0', fontSize: 12 }}>✓</span>
            }
          }

          const timeStr = Number.isNaN(new Date(message.createdAt).getTime())
            ? ''
            : new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

          return (
            <div key={message._id || message.id} className={`message-row ${message.direction === 'INBOUND' ? 'incoming' : 'outgoing'}`}>
              <div className="message-content">
                <div className="bubble">
                  <span className="message-text">{message.content || 'Message content unavailable'}</span>
                  <span className="message-time">
                    {timeStr}
                    {tickMark}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
        {!loadingConversation && activeContact && !messages.length && <div className="chat-empty"><MessageCircle size={30} /><h2>No recorded messages</h2><p>No WACM conversation history or app-sent messages were found for this contact.</p></div>}
      </div>
      {activeContact && <div className="chat-compose-area">
        <div className="reply-window"><Info size={13} />{replyWindowOpen ? 'Customer replied within the last 24 hours. This inbox currently supports approved-template sends only.' : '24-hour reply window is closed or cannot be confirmed. Use an approved template to message this contact.'}</div>
        <form className="contact-form" onSubmit={sendTemplate}>
          <label>Approved WhatsApp template<select value={templateId} onChange={(event) => {
            const selected = templates.find((template) => String(template.id || template.template_id || template.name) === event.target.value)
            setTemplateId(event.target.value)
            const candidateLanguage = selected?.language_code || selected?.language || 'en'
            setLanguage(/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(candidateLanguage) ? candidateLanguage : 'en')
          }} required><option value="">Select template</option>{templates.filter((template) => ['approved', 'active'].includes(String(template.status || template.approval_status || template.state || '').toLowerCase())).map((template) => <option key={template.id || template.template_id || template.name} value={template.id || template.template_id || template.name}>{template.name} · {template.language_code || template.language || 'en'}</option>)}</select></label>
          <label>Template variables<textarea rows="2" value={variables} onChange={(event) => setVariables(event.target.value)} placeholder="One value per line, in template order" /></label>
          <Button type="submit" disabled={!selectedTemplate || !activeContact.whatsappValid || activeContact.consentStatus !== 'OPTED_IN' || sending}>{sending ? 'Sending…' : 'Send approved template'}</Button>
        </form>
      </div>}
    </section>
    <aside className="contact-details-panel" aria-label="Contact details">
      <div className="details-heading"><h3>Contact details</h3><button className="icon-button details-close" type="button" onClick={() => setShowContactDetails(false)} aria-label="Close contact details"><X size={16} /></button></div>
      {selectedContact ? <><div className="details-person"><Avatar initials={(selectedContact.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2)} color="blue" /><strong>{selectedContact.name}</strong><span>{selectedContact.phone}</span></div>
        <div className="details-section"><p className="details-label">CONTACT</p><div className="detail-field"><span>Email</span><strong>{selectedContact.email || 'Not provided'}</strong></div><div className="detail-field"><span>WhatsApp status</span><strong>{selectedContact.whatsappValid === true ? 'Verified' : selectedContact.whatsappCheckStatus === 'PENDING' ? 'Checking' : 'Not verified'}</strong></div><div className="detail-field"><span>Consent</span><strong>{selectedContact.consentStatus === 'OPTED_IN' ? 'Opted in' : selectedContact.consentStatus === 'OPTED_OUT' ? 'Opted out' : 'Not recorded'}</strong></div></div>
        {!!selectedContact.groups?.length && <div className="details-section"><p className="details-label">GROUPS</p><div className="tag-list">{selectedContact.groups.map((group) => <span className="contact-tag tag-blue" key={group}>{group}</span>)}</div></div>}
        {!!selectedContact.tags?.length && <div className="details-section"><p className="details-label">TAGS</p><div className="tag-list">{selectedContact.tags.map((tag) => <span className="contact-tag tag-vip" key={tag}>{tag}</span>)}</div></div>}
        {!!selectedContact.consentSource && <div className="details-section"><p className="details-label">OPT-IN SOURCE</p><div className="detail-field"><strong>{selectedContact.consentSource}</strong></div></div>}
        {selectedContact.customFields && Object.keys(selectedContact.customFields).length > 0 && <div className="details-section"><p className="details-label">CUSTOM FIELDS</p>{Object.entries(selectedContact.customFields).map(([key, value]) => <div className="detail-field" key={key}><span>{key}</span><strong>{String(value ?? '—')}</strong></div>)}</div>}
      </> : <div className="inbox-filter-empty">Select a contact to see their details.</div>}
    </aside>
  </div>
}

function Modal({ title, description, close, children }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header><div><h2 id="modal-title">{title}</h2>{description && <p>{description}</p>}</div><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={18} /></button></header>{children}</section></div>
}

function ContactsPage({ notify, canManage, contacts, setContacts }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') || 'All Contacts'
  const isTrashView = activeTab === 'Trash'
  const addToGroup = searchParams.get('addToGroup') || ''
  const [query, setQuery] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [status, setStatus] = useState('All contacts')
  const [groupFilter, setGroupFilter] = useState('All groups')
  const [lifecycleFilter, setLifecycleFilter] = useState('ALL')
  const [engagementFilter, setEngagementFilter] = useState('ALL')
  const [tagModalOpen, setTagModalOpen] = useState(false)
  const [bulkTagInput, setBulkTagInput] = useState('')
  const [bulkTagMode, setBulkTagMode] = useState('ADD')
  const [bulkAttachModal, setBulkAttachModal] = useState(false)
  const [allCampaignChoices, setAllCampaignChoices] = useState([])
  const [bulkAttachCampaignId, setBulkAttachCampaignId] = useState('')
  const [bulkAttachAction, setBulkAttachAction] = useState('SCHEDULE')
  const [bulkAttachTime, setBulkAttachTime] = useState('')
  const [bulkAttachBusy, setBulkAttachBusy] = useState(false)
  const [contact360Id, setContact360Id] = useState(null)
  const [page, setPage] = useState(1)
  const [modal, setModal] = useState(false)
  const [csvModalOpen, setCsvModalOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkModal, setBulkModal] = useState(false)
  const [bulkAction, setBulkAction] = useState('EXISTING')
  const [bulkGroupId, setBulkGroupId] = useState('')
  const [bulkNewName, setBulkNewName] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [groupModal, setGroupModal] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupDesc, setNewGroupDesc] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [editing, setEditing] = useState(null)
  const [phoneCountry, setPhoneCountry] = useState('+91')
  const [form, setForm] = useState({ name: '', phone: '', email: '', groupId: '', consentSource: '', consentConfirmed: false, consentStatus: 'OPTED_IN', customFields: {} })
  const [modalError, setModalError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({ name: '', phone: '', email: '' })
  const [savingContact, setSavingContact] = useState(false)
  const [groupCampaigns, setGroupCampaigns] = useState([])
  const [loadingGroupCampaigns, setLoadingGroupCampaigns] = useState(false)
  const [campaignSelections, setCampaignSelections] = useState({})
  const contactModalFormRef = useRef(null)
  const [groups, setGroups] = useState([])
  const [customFieldKeys, setCustomFieldKeys] = useState([])
  const [agents, setAgents] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [total, setTotal] = useState(0)
  const [trashedCount, setTrashedCount] = useState(0)
  const [deletingBusy, setDeletingBusy] = useState(false)
  const [reachabilityCount, setReachabilityCount] = useState(0)
  const pageSize = 25
  const visible = contacts.filter((c) => {
    if (!addToGroup) return true
    const target = addToGroup.trim().toLowerCase()
    return !(c.groups || []).some((g) => {
      const gName = groups.find((grp) => String(grp.id || grp.group_id) === String(g))?.name || g
      return String(gName).toLowerCase() === target || String(g).toLowerCase() === target
    })
  })
  const rows = visible

  // Debounce search input so typing does not flash/refresh the page
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchTerm)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Clear row selection whenever switching tabs, pages, or filters (no page reload)
  useEffect(() => {
    setSelectedIds([])
  }, [activeTab, addToGroup, page, groupFilter, status, query])

  const toggleSelectAll = () => {
    if (selectedIds.length === rows.length && rows.length > 0) {
      setSelectedIds([])
    } else {
      setSelectedIds(rows.map((r) => r.id))
    }
  }

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleBulkGroupSubmit = async (e) => {
    e.preventDefault()
    if (!selectedIds.length) return
    setBulkBusy(true)
    try {
      const res = await apiClient.post('/contacts/bulk-group', {
        contactIds: selectedIds,
        groupAction: bulkAction,
        existingGroupId: bulkAction === 'EXISTING' ? (bulkGroupId || groups[0]?.id || groups[0]?.group_id || groups[0]?.name) : undefined,
        newGroupName: bulkAction === 'NEW' ? bulkNewName.trim() : undefined,
      })
      notify(res.data.data.message || 'Contacts updated')
      await loadGroups()
      await refreshContacts()
      setBulkModal(false)
      setSelectedIds([])
      setBulkNewName('')
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Failed to update contacts.')
    } finally {
      setBulkBusy(false)
    }
  }

  const refreshContacts = useCallback(async () => {
    setSearching(true)
    setLoadError('')
    try {
      const response = await apiClient.get('/contacts', {
        params: {
          page,
          limit: pageSize,
          ...(isTrashView ? { trashed: 'true' } : {}),
          ...(query.trim() ? { search: query.trim() } : {}),
          ...(status !== 'All contacts' ? { consentStatus: status } : {}),
          ...(groupFilter !== 'All groups' ? { groupId: groupFilter } : {}),
          ...(lifecycleFilter !== 'ALL' ? { lifecycleStage: lifecycleFilter } : {}),
          ...(engagementFilter !== 'ALL' ? { engagement: engagementFilter } : {}),
          ...(addToGroup ? { excludeGroup: addToGroup } : {}),
        },
      })
      setContacts(response.data.data.contacts)
      setTotal(response.data.data.total)
      setTrashedCount(response.data.data.trashedCount || 0)
      setReachabilityCount(response.data.data.contacts.filter((contact) => contact.whatsappValid === true).length)
    } catch (error) {
      setLoadError(error.response?.data?.message || 'Could not load contacts from this company workspace.')
    } finally {
      setLoading(false)
      setInitialLoading(false)
      setSearching(false)
    }
  }, [addToGroup, engagementFilter, groupFilter, isTrashView, lifecycleFilter, page, pageSize, query, setContacts, status])

  const loadGroups = useCallback(async () => {
    try {
      const response = await apiClient.get('/contacts/groups')
      setGroups(response.data.data.groups || [])
    } catch {
      setGroups([])
    }
  }, [])

  const loadCustomFieldKeys = useCallback(async () => {
    try {
      const response = await apiClient.get('/contacts/custom-field-keys')
      setCustomFieldKeys(response.data?.data?.keys || [])
    } catch {
      setCustomFieldKeys([])
    }
  }, [])

  useEffect(() => {
    loadGroups()
    loadCustomFieldKeys()
    if (canManage) {
      apiClient.get('/contacts/agents').then((response) => setAgents(response.data.data.agents))
        .catch((error) => setLoadError(error.response?.data?.message || 'Could not load company agents.'))
    }
  }, [canManage, loadGroups, loadCustomFieldKeys])

  useEffect(() => {
    if (activeTab === 'All Contacts') loadCustomFieldKeys()
  }, [activeTab, loadCustomFieldKeys])

  useEffect(() => {
    refreshContacts()
  }, [refreshContacts])

  const handleSeedDemo = async () => {
    try {
      const res = await apiClient.post('/contacts/seed-demo')
      notify(res.data.message || 'Demo contacts including +919998543416 added successfully!')
      await loadGroups()
      if (page === 1) await refreshContacts()
      else setPage(1)
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not seed demo contacts.')
    }
  }

  const handleCreateGroup = async (e) => {
    e.preventDefault()
    if (!newGroupName.trim()) return
    setCreatingGroup(true)
    try {
      const res = await apiClient.post('/contacts/groups', {
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
      })
      notify(res.data.message || 'Group created successfully')
      await loadGroups()
      setGroupModal(false)
      setNewGroupName('')
      setNewGroupDesc('')
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Failed to create group.')
    } finally {
      setCreatingGroup(false)
    }
  }

  const CONTACT_DIAL_CODES = [
    { code: '+91', label: '🇮🇳 +91 (India)' },
    { code: '+1', label: '🇺🇸 +1 (US / Canada)' },
    { code: '+44', label: '🇬🇧 +44 (UK)' },
    { code: '+971', label: '🇦🇪 +971 (UAE)' },
    { code: '+65', label: '🇸🇬 +65 (Singapore)' },
    { code: '+61', label: '🇦🇺 +61 (Australia)' },
    { code: '+49', label: '🇩🇪 +49 (Germany)' },
    { code: '+81', label: '🇯🇵 +81 (Japan)' },
    { code: 'OTHER', label: '🌍 Other (+Code)' },
  ]

  function splitContactPhone(storedPhone) {
    const clean = (storedPhone || '').trim().replace(/[().\-\s]/g, '')
    if (!clean) return { country: '+91', local: '' }
    const sorted = CONTACT_DIAL_CODES
      .filter((c) => c.code !== 'OTHER')
      .sort((a, b) => b.code.length - a.code.length)
    const matched = sorted.find((c) => clean.startsWith(c.code))
    if (matched) {
      return { country: matched.code, local: clean.slice(matched.code.length).replace(/\D/g, '') }
    }
    return { country: 'OTHER', local: clean.startsWith('+') ? clean : `+${clean.replace(/\D/g, '')}` }
  }

  function hasValidEnteredPhone() {
    const digits = (form.phone || '').replace(/\D/g, '')
    if (!digits) return false
    if (phoneCountry === '+91') return digits.length === 10
    if (phoneCountry === 'OTHER') {
      return digits.length >= 7 && digits.length <= 15 && (!digits.startsWith('91') || digits.length === 12)
    }
    const totalLen = phoneCountry.slice(1).length + digits.length
    return totalLen >= 7 && totalLen <= 15
  }

  function handleCountryCodeChange(nextCountry) {
    if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }))
    if (modalError) setModalError('')
    const current = phoneCountry
    if (nextCountry === current) return
    setPhoneCountry(nextCountry)
    if (nextCountry === 'OTHER') {
      const existingDigits = (form.phone || '').replace(/\D/g, '')
      const prefixDigits = current !== 'OTHER' ? current.slice(1) : ''
      const combined = current === 'OTHER' ? existingDigits : (existingDigits ? `${prefixDigits}${existingDigits}` : '')
      setForm((prev) => ({ ...prev, phone: combined ? `+${combined.slice(0, 15)}` : '+' }))
      return
    }
    if (current === 'OTHER') {
      const rawDigits = (form.phone || '').replace(/\D/g, '')
      const codeDigits = nextCountry.slice(1)
      const stripped = rawDigits.startsWith(codeDigits) ? rawDigits.slice(codeDigits.length) : rawDigits
      const maxLen = nextCountry === '+91' ? 10 : Math.max(1, 15 - codeDigits.length)
      setForm((prev) => ({ ...prev, phone: stripped.slice(0, maxLen) }))
      return
    }
    const maxLen = nextCountry === '+91' ? 10 : Math.max(1, 15 - nextCountry.slice(1).length)
    setForm((prev) => ({ ...prev, phone: (prev.phone || '').replace(/\D/g, '').slice(0, maxLen) }))
  }

  function handlePhoneChange(e) {
    const raw = e.target.value || ''
    const compact = raw.replace(/[().\-\s]/g, '')
    if (compact.startsWith('+') && phoneCountry !== 'OTHER' && compact.length >= 4) {
      const sorted = CONTACT_DIAL_CODES
        .filter((c) => c.code !== 'OTHER')
        .sort((a, b) => b.code.length - a.code.length)
      const matched = sorted.find((c) => compact.startsWith(c.code))
      if (matched) {
        const restDigits = compact.slice(matched.code.length).replace(/\D/g, '')
        const maxLen = matched.code === '+91' ? 10 : Math.max(1, 15 - matched.code.slice(1).length)
        setPhoneCountry(matched.code)
        setForm((prev) => ({ ...prev, phone: restDigits.slice(0, maxLen) }))
        return
      }
      const allDigits = compact.replace(/\D/g, '').slice(0, 15)
      setPhoneCountry('OTHER')
      setForm((prev) => ({ ...prev, phone: allDigits ? `+${allDigits}` : '+' }))
      return
    }
    if (phoneCountry === 'OTHER') {
      const digits = raw.replace(/\D/g, '').slice(0, 15)
      setForm((prev) => ({ ...prev, phone: digits ? `+${digits}` : (raw.includes('+') ? '+' : '') }))
      return
    }
    let digits = raw.replace(/\D/g, '')
    if (phoneCountry === '+91') {
      if (digits.startsWith('91') && digits.length > 10) {
        digits = digits.slice(2)
      }
      digits = digits.slice(0, 10)
    } else {
      const maxLen = Math.max(1, 15 - phoneCountry.slice(1).length)
      digits = digits.slice(0, maxLen)
    }
    setForm((prev) => ({ ...prev, phone: digits }))
  }

  function openCreate(contact) {
    loadCustomFieldKeys()
    setModalError('')
    setFieldErrors({ name: '', phone: '', email: '' })
    setGroupCampaigns([])
    setCampaignSelections({})
    setEditing(contact || null)
    const activeGroupTarget = addToGroup || (groupFilter !== 'All groups' ? groupFilter : '')
    const matchedGroup = activeGroupTarget
      ? groups.find((g) => g.name === activeGroupTarget || String(g.id || g.group_id) === String(activeGroupTarget))
      : null
    const defaultGroupId = matchedGroup ? (matchedGroup.id || matchedGroup.group_id || matchedGroup.name) : activeGroupTarget
    const parsedPhone = splitContactPhone(contact?.phone)
    setPhoneCountry(parsedPhone.country)
    setForm(contact
      ? {
        name: contact.name,
        phone: parsedPhone.local,
        email: contact.email || '',
        groupId: contact.groups?.[0] || '',
        consentSource: contact.consentSource || '',
        consentConfirmed: false,
        consentStatus: contact.consentStatus,
        customFields: { ...(contact.customFields || {}) },
      }
      : { name: '', phone: '', email: '', groupId: defaultGroupId || '', consentSource: '', consentConfirmed: false, consentStatus: 'OPTED_IN', customFields: {} })
    setModal(true)
  }

  useEffect(() => {
    if (!modal || !form.groupId) {
      queueMicrotask(() => {
        setGroupCampaigns([])
        setCampaignSelections({})
      })
      return
    }
    let active = true
    queueMicrotask(() => {
      if (active) setLoadingGroupCampaigns(true)
    })
    apiClient
      .get('/contacts/group-campaigns', {
        params: {
          group: form.groupId,
          ...(editing?.id ? { contactId: editing.id } : {}),
        },
      })
      .then((res) => {
        if (!active) return
        const list = res.data?.data?.campaigns || []
        setGroupCampaigns(list)
        const defaultFuture = new Date(Date.now() + 30 * 60 * 1000)
        const defaultLocalIso = new Date(defaultFuture.getTime() - defaultFuture.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16)
        const nextSel = {}
        for (const camp of list) {
          const isScheduledOrActive = ['SCHEDULED', 'PENDING', 'QUEUED', 'PROCESSING'].includes(camp.status)
          const isDraftOrPaused = ['DRAFT', 'PENDING_APPROVAL'].includes(camp.status)
          nextSel[camp._id] = {
            selected: false,
            action: isScheduledOrActive ? 'JOIN_SCHEDULE' : isDraftOrPaused ? 'INCLUDE_IN_AUDIENCE' : 'SEND_NOW',
            scheduledAt: defaultLocalIso,
          }
        }
        setCampaignSelections(nextSel)
      })
      .catch(() => {
        if (active) setGroupCampaigns([])
      })
      .finally(() => {
        if (active) setLoadingGroupCampaigns(false)
      })
    return () => {
      active = false
    }
  }, [modal, form.groupId, editing?.id])

  async function saveContact(event) {
    event.preventDefault()
    setModalError('')
    const nextFieldErrors = { name: '', phone: '', email: '' }

    const cleanName = (form.name || '').trim()
    if (!cleanName) {
      nextFieldErrors.name = 'Full name is required.'
    }

    let cleanPhone = ''
    if (phoneCountry === 'OTHER') {
      const rawDigits = (form.phone || '').replace(/\D/g, '')
      if (rawDigits) {
        if (rawDigits.length < 7 || rawDigits.length > 15) {
          nextFieldErrors.phone = 'Enter a valid international number with country code (7–15 digits total, e.g. +33612345678).'
        } else if (rawDigits.startsWith('91') && rawDigits.length !== 12) {
          nextFieldErrors.phone = 'Indian mobile numbers (+91) must have exactly 10 digits after +91.'
        } else {
          cleanPhone = `+${rawDigits}`
        }
      }
    } else {
      const digits = (form.phone || '').replace(/\D/g, '')
      if (digits) {
        if (phoneCountry === '+91') {
          if (digits.length !== 10) {
            nextFieldErrors.phone = 'Enter all 10 digits after +91, or leave empty if using Email only.'
          } else {
            cleanPhone = `+91${digits}`
          }
        } else {
          const fullDigits = `${phoneCountry.slice(1)}${digits}`
          if (fullDigits.length < 7 || fullDigits.length > 15) {
            nextFieldErrors.phone = `Enter a valid ${phoneCountry} phone number (7–15 digits total including country code).`
          } else {
            cleanPhone = `+${fullDigits}`
          }
        }
      }
    }

    const cleanEmail = (form.email || '').trim().toLowerCase()
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextFieldErrors.email = 'Enter a valid email address (e.g. name@company.com).'
    }

    if (!nextFieldErrors.phone && !nextFieldErrors.email && !cleanPhone && !cleanEmail) {
      nextFieldErrors.phone = 'Provide a Phone number or Email address.'
      nextFieldErrors.email = 'Provide an Email address or Phone number.'
    }

    if (nextFieldErrors.name || nextFieldErrors.phone || nextFieldErrors.email) {
      setFieldErrors(nextFieldErrors)
      setModalError(nextFieldErrors.phone || nextFieldErrors.email || nextFieldErrors.name)
      contactModalFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    const selectedAttachments = []
    for (const camp of groupCampaigns) {
      const sel = campaignSelections[camp._id]
      if (!sel?.selected) continue
      if (camp.channel === 'email' && !cleanEmail) {
        setModalError(`"${camp.campaignName}" is an Email campaign. Enter an email address or uncheck it.`)
        contactModalFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      if (camp.channel === 'whatsapp' && !cleanPhone) {
        setModalError(`"${camp.campaignName}" is a WhatsApp campaign. Enter a phone number or uncheck it.`)
        contactModalFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      if (sel.action === 'SCHEDULE') {
        const dt = new Date(sel.scheduledAt)
        if (!sel.scheduledAt || Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
          setModalError(`Choose a future schedule date & time for "${camp.campaignName}".`)
          contactModalFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
          return
        }
      }
      selectedAttachments.push({
        campaignId: camp._id,
        action: sel.action,
        ...(sel.action === 'SCHEDULE' ? { scheduledAt: new Date(sel.scheduledAt).toISOString() } : {}),
      })
    }

    setFieldErrors({ name: '', phone: '', email: '' })
    setSavingContact(true)
    const cleanCustomFields = Object.fromEntries(
      Object.entries(form.customFields || {}).filter(([, v]) => String(v ?? '').trim() !== '')
    )
    try {
      let attachedResults = []
      if (editing) {
        const response = await apiClient.put(`/contacts/${editing.id}`, {
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          ...(form.groupId ? { groupId: form.groupId } : {}),
          customFields: cleanCustomFields,
          consentStatus: form.consentStatus,
          ...(form.consentStatus === 'OPTED_IN' && editing.consentStatus !== 'OPTED_IN'
            ? { consentConfirmed: true, consentSource: form.consentSource || 'Manual entry' }
            : {}),
          ...(selectedAttachments.length ? { campaignAttachments: selectedAttachments } : {}),
        })
        setContacts((previous) => previous.map((contact) => contact.id === editing.id ? response.data.data.contact : contact))
        attachedResults = response.data?.data?.attachedCampaignResults || []
      } else {
        const response = await apiClient.post('/contacts', {
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          ...(form.groupId ? { groupId: form.groupId } : {}),
          customFields: cleanCustomFields,
          consentConfirmed: true,
          consentSource: form.consentSource || 'Manual entry',
          ...(selectedAttachments.length ? { campaignAttachments: selectedAttachments } : {}),
        })
        attachedResults = response.data?.data?.attachedCampaignResults || []
        if (page === 1) await refreshContacts()
        else setPage(1)
      }
      setModal(false)
      const attachedOkCount = attachedResults.filter((r) => ['QUEUED_NOW', 'SCHEDULED', 'JOINED_SCHEDULE', 'INCLUDED'].includes(r.status)).length
      const attachedMsg = attachedOkCount > 0 ? ` • Attached to ${attachedOkCount} campaign(s)` : ''
      notify((editing ? 'Contact updated' : 'Contact added successfully') + attachedMsg)
    } catch (error) {
      setModalError(error.response?.data?.message || 'Could not save this contact.')
      contactModalFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSavingContact(false)
    }
  }
  const handleDeleteContact = async (contact, permanent = false) => {
    if (!contact?.id || deletingBusy) return
    if (permanent && !window.confirm(`Permanently delete "${contact.name}"? This cannot be undone.`)) {
      return
    }
    setDeletingBusy(true)
    setLoadError('')
    try {
      await apiClient.delete(`/contacts/${contact.id}${permanent ? '?permanent=true' : ''}`)
      setSelectedIds((prev) => prev.filter((id) => id !== contact.id))
      await loadGroups()
      await refreshContacts()
      notify(permanent ? `Permanently deleted "${contact.name}".` : `"${contact.name}" moved to Trash.`)
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not delete contact.')
    } finally {
      setDeletingBusy(false)
    }
  }

  const handleRestoreContact = async (contact) => {
    if (!contact?.id || deletingBusy) return
    setDeletingBusy(true)
    setLoadError('')
    try {
      await apiClient.put(`/contacts/${contact.id}/restore`)
      setSelectedIds((prev) => prev.filter((id) => id !== contact.id))
      await loadGroups()
      await refreshContacts()
      notify(`"${contact.name}" restored to All Contacts.`)
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not restore contact.')
    } finally {
      setDeletingBusy(false)
    }
  }

  const handleBulkTrashAction = async (actionType) => {
    if (!selectedIds.length || deletingBusy) return
    if (actionType === 'PERMANENT' && !window.confirm(`Permanently delete ${selectedIds.length} selected contact(s)? This cannot be undone.`)) {
      return
    }
    setDeletingBusy(true)
    setLoadError('')
    try {
      if (actionType === 'RESTORE') {
        const res = await apiClient.post('/contacts/bulk-restore', { contactIds: selectedIds })
        const { restoredCount = 0, skippedCount = 0 } = res.data?.data || {}
        notify(`Restored ${restoredCount} contact(s).${skippedCount ? ` (${skippedCount} skipped due to active duplicate phone)` : ''}`)
      } else {
        const permanent = actionType === 'PERMANENT'
        const res = await apiClient.post('/contacts/bulk-delete', { contactIds: selectedIds, permanent })
        const count = res.data?.data?.deletedCount ?? selectedIds.length
        notify(permanent ? `Permanently deleted ${count} contact(s).` : `Moved ${count} contact(s) to Trash.`)
      }
      setSelectedIds([])
      await loadGroups()
      await refreshContacts()
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Bulk action failed.')
    } finally {
      setDeletingBusy(false)
    }
  }

  function exportContacts() {
    const escapeCsv = (value) => {
      const text = String(value)
      const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
      return `"${safeText.replace(/"/g, '""')}"`
    }
    const csv = ['Name,Phone,Email,Consent status,Consent source', ...visible.map((row) => [row.name, row.phone, row.email, row.consentStatus, row.consentSource].map(escapeCsv).join(','))].join('\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = 'contacts.csv'
    link.click()
    URL.revokeObjectURL(link.href)
    notify('Contacts exported')
  }
  async function importContacts(event) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    try {
      const [header, ...records] = parseCsvRows(await file.text())
      if (!header || !header.length) {
        notify('The selected CSV file is empty.')
        return
      }
      const columns = header.map((value) => value.trim().toLowerCase().replace(/[\s_-]+/g, ''))
      const nameIndex = columns.findIndex((col) => ['name', 'fullname', 'contactname', 'customer', 'customername', 'client', 'user'].includes(col))
      const phoneIndex = columns.findIndex((col) => ['phone', 'phonenumber', 'contactnumber', 'mobile', 'mobilenumber', 'whatsapp', 'whatsappnumber', 'tel', 'cell', 'phone1'].includes(col))
      const groupIdIndex = columns.findIndex((col) => ['group', 'groupname', 'groupid', 'wacmgroup', 'wacmgroupid', 'segment', 'category', 'list'].includes(col))
      const emailIndex = columns.findIndex((col) => ['email', 'emailaddress', 'mail', 'email1'].includes(col))
      const consentSourceIndex = columns.findIndex((col) => ['consentsource', 'source', 'consent', 'optin', 'optinsource'].includes(col))

      if (nameIndex < 0 || phoneIndex < 0) {
        notify('CSV must include "Name" and "Phone" columns. Extra columns like Email and Group are supported dynamically.')
        return
      }

      const standardColumns = new Set([nameIndex, phoneIndex, emailIndex, groupIdIndex, consentSourceIndex].filter((idx) => idx >= 0))
      const imported = records.map((record) => {
        const rawName = record[nameIndex]?.trim() || ''
        const rawPhone = (record[phoneIndex] || '').trim().replace(/[().\-\s]/g, '')
        if (!rawName || !rawPhone) return null

        let normalizedPhone = rawPhone
        if (!normalizedPhone.startsWith('+') && !normalizedPhone.startsWith('00')) {
          const digits = normalizedPhone.replace(/\D/g, '')
          if (digits.length === 10) normalizedPhone = `+91${digits}`
          else if (digits.length === 12 && digits.startsWith('91')) normalizedPhone = `+${digits}`
          else normalizedPhone = `+${digits}`
        } else if (normalizedPhone.startsWith('00')) {
          normalizedPhone = `+${normalizedPhone.slice(2).replace(/\D/g, '')}`
        }

        const itemConsent = consentSourceIndex >= 0 && record[consentSourceIndex]?.trim()
          ? record[consentSourceIndex].trim()
          : 'CSV Import'

        const groupVal = groupIdIndex >= 0 && record[groupIdIndex]?.trim() ? record[groupIdIndex].trim() : ''

        return {
          name: rawName,
          phone: normalizedPhone,
          email: emailIndex >= 0 && record[emailIndex]?.trim() ? record[emailIndex].trim() : '',
          ...(groupVal ? { groupId: groupVal } : {}),
          consentConfirmed: true,
          consentSource: itemConsent,
          customFields: Object.fromEntries(columns.flatMap((column, index) => {
            const value = record[index]?.trim()
            return !standardColumns.has(index) && value ? [[column || `column_${index + 1}`, value]] : []
          })),
        }
      }).filter(Boolean)

      if (!imported.length) {
        notify('No valid contacts with Name and Phone found in the CSV.')
        return
      }

      const response = await apiClient.post('/contacts/import', {
        contacts: imported,
        consentConfirmed: true,
        consentSource: 'CSV Import',
      })

      await loadGroups()
      if (page === 1) await refreshContacts()
      else setPage(1)

      notify(`${response.data.data.imported} contacts imported dynamically!${response.data.data.skipped ? ` (${response.data.data.skipped} duplicates skipped)` : ''}`)
    } catch (error) {
      setLoadError(error.response?.data?.message || `Could not import CSV: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      input.value = ''
    }
  }
  return <>
    {activeTab === 'Custom Fields' && (
      <CustomFieldsTab
        notify={notify}
        onNavigateToContacts={(fieldKey) => {
          setSearchParams({ tab: 'All Contacts' })
          setSearchTerm(fieldKey)
          setQuery(fieldKey)
        }}
      />
    )}

    {activeTab === 'Groups' && (
      <GroupsTab
        notify={notify}
        onSelectGroup={(groupName) => {
          setGroupFilter(groupName)
          setSearchParams({ tab: 'All Contacts' })
        }}
        onAddContactsToGroup={(groupName) => {
          setSelectedIds([])
          setGroupFilter('All groups')
          setPage(1)
          setSearchParams({ tab: 'All Contacts', addToGroup: groupName })
        }}
      />
    )}

    {activeTab === 'Tags' && (
      <TagsTab
        notify={notify}
        onSelectTag={(tagName) => {
          setSearchTerm(tagName)
          setQuery(tagName)
          setSearchParams({ tab: 'All Contacts' })
        }}
      />
    )}

    {activeTab === 'Import Contacts' && (
      <ImportContactsTab
        notify={notify}
        existingGroups={groups}
        onImportSuccess={async () => {
          setGroupFilter('All groups')
          setStatus('All contacts')
          setSearchTerm('')
          setPage(1)
          await loadGroups()
          await refreshContacts()
          setSearchParams({ tab: 'All Contacts' })
        }}
      />
    )}

    {activeTab === 'Segments & Suppression' && (
      <SegmentsTab notify={notify} />
    )}

    {(activeTab === 'All Contacts' || activeTab === 'Trash' || !['Custom Fields', 'Groups', 'Tags', 'Import Contacts', 'Segments & Suppression'].includes(activeTab)) && (
      <>
        <PageHeading title={isTrashView ? 'Contacts • Trash' : 'Contacts'} className="contacts-page-heading" actionsClassName="contacts-heading-actions">
          <Button
            icon={RefreshCw}
            variant="secondary"
            onClick={async () => {
              await refreshContacts()
              if (notify) notify('Contacts list refreshed.')
            }}
            disabled={searching}
            iconClassName={searching ? 'spinning' : ''}
          >
            {searching ? 'Refreshing…' : 'Refresh'}
          </Button>
          {canManage && (
            <Button
              icon={isTrashView ? Users : Trash2}
              variant="secondary"
              onClick={() => {
                setPage(1)
                setSearchParams({ tab: isTrashView ? 'All Contacts' : 'Trash' })
              }}
            >
              {isTrashView ? 'Back to Contacts' : `Trash (${trashedCount})`}
            </Button>
          )}
          {!isTrashView && <Button icon={Download} variant="secondary" onClick={exportContacts}>Export current page</Button>}
          {canManage && !isTrashView && (
            <>
              <Button icon={Plus} onClick={() => openCreate()}>Add contact</Button>
            </>
          )}
        </PageHeading>
        {loadError && <p className="campaign-form-error" role="alert">{loadError}</p>}
        {initialLoading ? <LoadingSkeleton variant="metrics" count={3} label="Loading contact metrics" /> : <div className="contact-stat-row"><div className="contact-stat"><Users size={17} /><span>Total contacts</span><strong>{total.toLocaleString()}</strong><small className="subtle-small">Company workspace</small></div><div className="contact-stat"><MessageCircle size={17} /><span>WhatsApp verified</span><strong>{reachabilityCount}</strong><small className="subtle-small">in the loaded contact page</small></div><div className="contact-stat"><CheckCheck size={17} /><span>Opted in</span><strong>{contacts.filter((contact) => contact.consentStatus === 'OPTED_IN').length}</strong><small className="subtle-small">in the loaded contact page</small></div></div>}
        {addToGroup && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 18px',
              background: '#f0fdf4',
              border: '1px solid #86efac',
              borderRadius: 8,
              marginBottom: 16,
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 6,
                  background: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <UserPlus size={18} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#166534' }}>
                  Adding Contacts to Group: <span style={{ background: '#dcfce7', padding: '2px 8px', borderRadius: 4 }}>{addToGroup}</span>
                </div>
                <div style={{ fontSize: 12, color: '#15803d', marginTop: 2 }}>
                  Select contacts below to add them to this group. Contacts already in "{addToGroup}" are hidden.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="button button-secondary"
                style={{ fontSize: 13, padding: '7px 14px' }}
                onClick={() => {
                  setSelectedIds([])
                  setSearchParams({ tab: 'Groups' })
                }}
                disabled={bulkBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-primary"
                style={{ fontSize: 13, padding: '7px 16px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                disabled={selectedIds.length === 0 || bulkBusy}
                onClick={async () => {
                  if (!selectedIds.length) return
                  setBulkBusy(true)
                  try {
                    const res = await apiClient.post('/contacts/bulk-group', {
                      contactIds: selectedIds,
                      groupAction: 'EXISTING',
                      existingGroupId: addToGroup,
                    })
                    notify(res.data?.data?.message || `Successfully added ${selectedIds.length} contact(s) to "${addToGroup}"!`)
                    setSelectedIds([])
                    await loadGroups()
                    setSearchParams({ tab: 'Groups' })
                  } catch (err) {
                    setLoadError(err.response?.data?.message || 'Failed to add contacts to group.')
                  } finally {
                    setBulkBusy(false)
                  }
                }}
              >
                <UserPlus size={15} />
                {bulkBusy ? 'Adding…' : `Add Selected (${selectedIds.length}) to "${addToGroup}"`}
              </button>
            </div>
          </div>
        )}
        <section className="panel table-panel">
          {selectedIds.length > 0 && !addToGroup && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 18px', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, margin: '14px 18px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 600, fontSize: 13 }}>
                <CheckCheck size={16} />
                <span>{selectedIds.length} of {rows.length} contact{selectedIds.length > 1 ? 's' : ''} selected</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {isTrashView ? (
                  canManage && (
                    <>
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        disabled={deletingBusy}
                        onClick={() => handleBulkTrashAction('RESTORE')}
                      >
                        <RotateCcw size={14} /> Restore Selected
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6, color: '#dc2626', borderColor: '#fca5a5' }}
                        disabled={deletingBusy}
                        onClick={() => handleBulkTrashAction('PERMANENT')}
                      >
                        <Trash2 size={14} /> Delete Permanently
                      </button>
                    </>
                  )
                ) : (
                  <>
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      onClick={() => navigate(`/campaigns/create?contactIds=${encodeURIComponent(selectedIds.join(','))}`)}
                    >
                      <Send size={14} /> Run Campaign ({selectedIds.length})
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      onClick={() => {
                        if (!bulkGroupId && groups.length > 0) setBulkGroupId(groups[0].id || groups[0].group_id || groups[0].name)
                        setBulkModal(true)
                      }}
                    >
                      <FolderPlus size={14} /> Assign to Group
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        onClick={async () => {
                          const defaultFuture = new Date(Date.now() + 30 * 60 * 1000)
                          const localIso = new Date(defaultFuture.getTime() - defaultFuture.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                          setBulkAttachTime(localIso)
                          setBulkAttachAction('SCHEDULE')
                          setBulkAttachModal(true)
                          try {
                            const res = await apiClient.get('/campaigns')
                            const list = (res.data?.data?.campaigns || []).filter((c) => c.status !== 'CANCELLED')
                            setAllCampaignChoices(list)
                            if (list.length && !bulkAttachCampaignId) setBulkAttachCampaignId(list[0]._id)
                          } catch {
                            setAllCampaignChoices([])
                          }
                        }}
                      >
                        <Calendar size={14} /> Schedule / Attach Campaign ({selectedIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      onClick={() => setTagModalOpen(true)}
                    >
                      <Tag size={14} /> Bulk Tag
                    </button>
                    {canManage && selectedIds.length >= 2 && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        disabled={bulkBusy}
                        onClick={async () => {
                          const [primaryId, ...duplicateIds] = selectedIds
                          if (!window.confirm(`Merge ${duplicateIds.length} selected contact(s) into the first selected contact? Suppressed opt-out rules will be strictly preserved.`)) return
                          setBulkBusy(true)
                          try {
                            await apiClient.post('/contacts/merge', { primaryId, duplicateIds })
                            notify(`Merged ${duplicateIds.length} duplicate contact(s) cleanly.`)
                            setSelectedIds([])
                            await refreshContacts()
                          } catch (err) {
                            setLoadError(err.response?.data?.message || 'Failed to merge selected contacts.')
                          } finally {
                            setBulkBusy(false)
                          }
                        }}
                      >
                        Merge ({selectedIds.length})
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 6, color: '#dc2626', borderColor: '#fca5a5' }}
                        disabled={deletingBusy}
                        onClick={() => handleBulkTrashAction('TRASH')}
                      >
                        <Trash2 size={14} /> Move to Trash
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ fontSize: 12, padding: '5px 12px' }}
                  onClick={() => setSelectedIds([])}
                >
                  Deselect All
                </button>
              </div>
            </div>
          )}
          <div className="table-toolbar">
            <div>
              <h2>{isTrashView ? 'Deleted Contacts (Trash)' : 'Workspace contacts'}</h2>
              <p>{isTrashView ? 'Restore deleted contacts back to your workspace or remove them permanently.' : 'Contacts and consent are stored per company.'}</p>
            </div>
            <div className="table-controls">
              {groupFilter !== 'All groups' && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: '#e0f2fe',
                    color: '#0369a1',
                    padding: '4px 10px',
                    borderRadius: 16,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                  onClick={() => { setGroupFilter('All groups'); setPage(1) }}
                  title="Click to remove group filter and show all contacts"
                >
                  Group: {groups.find((g) => (g.id || g.group_id || g.name) === groupFilter)?.name || groupFilter} ✕
                </span>
              )}
              <label className="table-search">
                {searching ? <RefreshCw size={15} className="spinning" /> : <Search size={15} />}
                <input
                  type="text"
                  placeholder="Search contacts..."
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
                />
              </label>
              <select
                className="select-control filter-select"
                value={groupFilter}
                onChange={(event) => { setGroupFilter(event.target.value); setPage(1) }}
              >
                <option value="All groups">All groups</option>
                {groups.map((group) => (
                  <option key={group.id || group.group_id || group.name} value={group.name || group.id || group.group_id}>
                    {group.name}
                  </option>
                ))}
              </select>
              <select
                className="select-control filter-select"
                value={status}
                onChange={(event) => { setStatus(event.target.value); setPage(1) }}
              >
                <option value="All contacts">All contacts</option>
                <option value="OPTED_IN">Opted in</option>
                <option value="OPTED_OUT">Opted out</option>
                <option value="UNKNOWN">Unknown consent</option>
              </select>
              {!isTrashView && (
                <select
                  className="select-control filter-select"
                  value={lifecycleFilter}
                  onChange={(event) => { setLifecycleFilter(event.target.value); setPage(1) }}
                >
                  <option value="ALL">All stages</option>
                  <option value="SUBSCRIBER">Subscriber</option>
                  <option value="LEAD">Lead</option>
                  <option value="MQL">MQL</option>
                  <option value="SQL">SQL</option>
                  <option value="CUSTOMER">Customer</option>
                  <option value="EVANGELIST">Evangelist</option>
                </select>
              )}
              {!isTrashView && (
                <select
                  className="select-control filter-select"
                  value={engagementFilter}
                  onChange={(event) => { setEngagementFilter(event.target.value); setPage(1) }}
                >
                  <option value="ALL">All engagement</option>
                  <option value="INTERESTED_CLICKED">Clicked / Interested</option>
                  <option value="OPENED">Opened Campaigns</option>
                  <option value="MULTI_CAMPAIGN">Multi-Campaign Engaged</option>
                  <option value="UNENGAGED">Sent, Never Opened</option>
                </select>
              )}
            </div>
          </div>
          <div className="table-scroll"><table><thead><tr><th style={{ width: 40 }}><input type="checkbox" checked={rows.length > 0 && selectedIds.length === rows.length} onChange={toggleSelectAll} aria-label="Select all contacts" /></th><th>Contact</th><th>Phone number</th><th>group</th><th>{isTrashView ? 'Deleted' : 'Consent'}</th>{!isTrashView && <th>Campaigns &amp; Interest</th>}<th>Actions</th></tr></thead><tbody>{rows.map((contact) => <tr key={contact.id}><td><input type="checkbox" checked={selectedIds.includes(contact.id)} onChange={() => toggleSelectOne(contact.id)} aria-label={`Select ${contact.name}`} /></td><td><div className="table-person" onClick={() => setContact360Id(contact.id)} style={{ cursor: 'pointer' }} title="View full campaign & hyperlink record"><Avatar initials={contact.name.split(' ').map((part) => part[0]).join('').slice(0, 2)} color={contact.name.length % 2 ? 'rose' : 'blue'} small /><div><strong>{contact.name}</strong><span>{contact.email || 'No email'}</span></div></div></td><td className="phone-cell">{contact.phone || '—'}</td><td><span className="group-pill">{(contact.groups || []).map((groupId) => groups.find((group) => String(group.id || group.group_id) === groupId)?.name || groupId).join(', ') || 'No group'}</span></td><td>{isTrashView ? <span style={{ fontSize: 12, color: '#b91c1c' }}>{contact.deletedAt ? new Date(contact.deletedAt).toLocaleString() : 'In Trash'}</span> : <Badge tone={contact.consentStatus === 'OPTED_IN' ? 'green' : contact.consentStatus === 'OPTED_OUT' ? 'amber' : 'neutral'}>{contact.consentStatus.replace('_', ' ')}</Badge>}</td>{!isTrashView && (<td>{contact.engagementSummary?.campaignsCount ? (<button type="button" onClick={() => setContact360Id(contact.id)} style={{ border: '1px solid #e2e8f0', background: contact.engagementSummary.clickedCount > 0 ? '#faf5ff' : '#f8fafc', borderRadius: 999, padding: '3px 9px', fontSize: 11.5, cursor: 'pointer', color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 5 }} title="Click to open Contact 360° campaign history"><span><strong>{contact.engagementSummary.campaignsCount}</strong> camp</span><span>•</span><strong style={{ color: contact.engagementSummary.interestRatioPct >= 50 ? '#16a34a' : '#7e22ce' }}>{contact.engagementSummary.interestRatioPct}%</strong><span>({contact.engagementSummary.totalClicks} clicks)</span></button>) : <span style={{ fontSize: 11.5, color: '#94a3b8' }}>No campaigns</span>}</td>)}<td><div className="row-actions" style={{ display: 'flex', gap: 6 }}>{isTrashView ? (canManage && (<><button type="button" className="icon-button" disabled={deletingBusy} onClick={() => handleRestoreContact(contact)} aria-label={`Restore ${contact.name}`} title="Restore Contact" style={{ color: '#16a34a' }}><RotateCcw size={15} /></button><button type="button" className="icon-button" disabled={deletingBusy} onClick={() => handleDeleteContact(contact, true)} aria-label={`Delete ${contact.name} permanently`} title="Delete Permanently" style={{ color: '#dc2626' }}><Trash2 size={15} /></button></>)) : (<><button type="button" className="icon-button" onClick={() => setContact360Id(contact.id)} aria-label={`View 360 analytics for ${contact.name}`} title="Contact 360° Campaign Analytics" style={{ color: '#2563eb' }}><BarChart3 size={15} /></button><button type="button" className="icon-button" onClick={() => openCreate(contact)} aria-label={`Edit ${contact.name}`} title="Edit Contact"><Edit2 size={15} /></button>{canManage && <button type="button" className="icon-button" disabled={deletingBusy} onClick={() => handleDeleteContact(contact, false)} aria-label={`Move ${contact.name} to Trash`} title="Move to Trash" style={{ color: '#dc2626' }}><Trash2 size={15} /></button>}</>)}</div></td></tr>)}</tbody></table></div>
          {initialLoading && <LoadingSkeleton variant="table" label="Loading contacts" />}
          {!initialLoading && !searching && !rows.length && (
            <div className="empty-state table-empty">
              {isTrashView ? <Trash2 size={22} /> : <Users size={22} />}
              <strong>{isTrashView ? 'Trash is empty' : 'No contacts match your filters'}</strong>
              <span style={{ maxWidth: 450, margin: '6px auto 0' }}>
                {isTrashView ? (
                  'Deleted contacts appear here so you can restore important data anytime.'
                ) : groupFilter !== 'All groups' || status !== 'All contacts' || searchTerm ? (
                  <span>
                    Active filters: {groupFilter !== 'All groups' ? `[Group: "${groups.find((g) => (g.id || g.group_id || g.name) === groupFilter)?.name || groupFilter}"] ` : ''}
                    {status !== 'All contacts' ? `[Status: "${status}"] ` : ''}
                    {searchTerm ? `[Search: "${searchTerm}"]` : ''}
                  </span>
                ) : (
                  'Import contacts and record their WhatsApp consent to get started.'
                )}
              </span>
              {(groupFilter !== 'All groups' || status !== 'All contacts' || searchTerm) && (
                <button
                  type="button"
                  className="button button-primary"
                  style={{ marginTop: 14, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  onClick={() => {
                    setGroupFilter('All groups')
                    setStatus('All contacts')
                    setSearchTerm('')
                    setPage(1)
                  }}
                >
                  <RefreshCw size={14} /> Clear all filters and show all contacts
                </button>
              )}
            </div>
          )}
          <div className="table-pagination"><span>Showing <strong>{total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)}</strong> of <strong>{total}</strong> contacts</span><div><button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}><ChevronLeft size={15} />Previous</button><button onClick={() => setPage(page + 1)} disabled={page * pageSize >= total}>Next<ChevronRight size={15} /></button></div></div>
        </section>
      </>
    )}
    {contact360Id && (
      <ContactEngagementModal
        contactId={contact360Id}
        onClose={() => setContact360Id(null)}
      />
    )}
    {groupModal && (
      <Modal title="Create Contact Group" description="Group your audience for targeted campaigns and segmentation." close={() => setGroupModal(false)}>
        <form className="contact-form" onSubmit={handleCreateGroup}>
          <label>
            Group Name *
            <input
              required
              maxLength={80}
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="e.g. VIP Customers, Exhibition Leads"
            />
          </label>
          <label>
            Description (Optional)
            <input
              maxLength={200}
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              placeholder="e.g. Customers who purchased high-value products"
            />
          </label>
          <div className="modal-actions">
            <Button type="button" variant="secondary" onClick={() => setGroupModal(false)}>Cancel</Button>
            <Button type="submit" disabled={creatingGroup}>{creatingGroup ? 'Creating...' : 'Create Group'}</Button>
          </div>
        </form>
      </Modal>
    )}
    <CsvImportModal
      isOpen={csvModalOpen}
      onClose={() => setCsvModalOpen(false)}
      existingGroups={groups}
      onSuccess={async (data) => {
        notify(`${data.data?.imported || 'Contacts'} imported successfully!`)
        await loadGroups()
        if (page === 1) await refreshContacts()
        else setPage(1)
      }}
    />
    {bulkModal && (
      <Modal title={`Assign ${selectedIds.length} Contacts to Group`} description="Choose how to organize the selected contacts." close={() => setBulkModal(false)}>
        <form className="contact-form" onSubmit={handleBulkGroupSubmit}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 6 }}>
            <input type="radio" name="bulkAction" checked={bulkAction === 'EXISTING'} onChange={() => setBulkAction('EXISTING')} />
            <strong>Add to Existing Group</strong>
          </label>
          {bulkAction === 'EXISTING' && (
            <select
              value={bulkGroupId}
              onChange={(e) => setBulkGroupId(e.target.value)}
              style={{ marginBottom: 12 }}
            >
              {groups.map((g) => (
                <option key={g.id || g.group_id || g.name} value={g.id || g.group_id || g.name}>
                  {g.name}
                </option>
              ))}
            </select>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 12, marginBottom: 6 }}>
            <input type="radio" name="bulkAction" checked={bulkAction === 'NEW'} onChange={() => setBulkAction('NEW')} />
            <strong>Create New Group</strong>
          </label>
          {bulkAction === 'NEW' && (
            <input
              placeholder="e.g. Retail Clients, Exhibition Leads"
              value={bulkNewName}
              onChange={(e) => setBulkNewName(e.target.value)}
              required={bulkAction === 'NEW'}
              style={{ marginBottom: 12 }}
            />
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 12, marginBottom: 6 }}>
            <input type="radio" name="bulkAction" checked={bulkAction === 'REMOVE'} onChange={() => setBulkAction('REMOVE')} />
            <strong>Remove from all groups (Make individual)</strong>
          </label>

          <div className="modal-actions" style={{ marginTop: 20 }}>
            <Button type="button" variant="secondary" onClick={() => setBulkModal(false)}>Cancel</Button>
            <Button type="submit" disabled={bulkBusy}>{bulkBusy ? 'Updating…' : 'Apply Changes'}</Button>
          </div>
        </form>
      </Modal>
    )}
    {tagModalOpen && (
      <Modal title={`Bulk ${bulkTagMode === 'ADD' ? 'Add' : 'Remove'} Tags (${selectedIds.length} Contacts)`} description="Enter comma-separated tag names to apply to selected contacts." close={() => setTagModalOpen(false)}>
        <form
          className="contact-form"
          onSubmit={async (e) => {
            e.preventDefault()
            const tags = bulkTagInput.split(',').map((t) => t.trim()).filter(Boolean)
            if (!tags.length) return
            setBulkBusy(true)
            try {
              const res = await apiClient.post('/contacts/bulk-tag', { contactIds: selectedIds, tags, action: bulkTagMode })
              notify(res.data?.data?.message || 'Tags updated.')
              setTagModalOpen(false)
              setBulkTagInput('')
              setSelectedIds([])
              await refreshContacts()
            } catch (err) {
              setLoadError(err.response?.data?.message || 'Failed to update tags.')
            } finally {
              setBulkBusy(false)
            }
          }}
        >
          <div style={{ display: 'flex', gap: 16, marginBottom: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="radio" name="bulkTagMode" checked={bulkTagMode === 'ADD'} onChange={() => setBulkTagMode('ADD')} />
              <span>Add Tags</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="radio" name="bulkTagMode" checked={bulkTagMode === 'REMOVE'} onChange={() => setBulkTagMode('REMOVE')} />
              <span>Remove Tags</span>
            </label>
          </div>
          <label>
            <span>Tags (comma-separated)</span>
            <input
              placeholder="e.g. vip, webinar-2026, enterprise"
              value={bulkTagInput}
              onChange={(e) => setBulkTagInput(e.target.value)}
              required
            />
          </label>
          <div className="modal-actions" style={{ marginTop: 16 }}>
            <Button type="button" variant="secondary" onClick={() => setTagModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={bulkBusy}>{bulkBusy ? 'Saving…' : 'Apply Tags'}</Button>
          </div>
        </form>
      </Modal>
    )}
    {bulkAttachModal && (
      <Modal
        title={`Schedule / Attach ${selectedIds.length} Selected Contact(s)`}
        description="Group all selected contacts into a single traceable Schedule Run on an existing campaign."
        close={() => setBulkAttachModal(false)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!bulkAttachCampaignId || bulkAttachBusy) return
            if (bulkAttachAction === 'SCHEDULE') {
              const dt = new Date(bulkAttachTime)
              if (!bulkAttachTime || Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
                setLoadError('Choose a future schedule date & time.')
                return
              }
            }
            setBulkAttachBusy(true)
            setLoadError('')
            try {
              const res = await apiClient.post('/contacts/bulk-attach-campaigns', {
                contactIds: selectedIds,
                campaignAttachments: [
                  {
                    campaignId: bulkAttachCampaignId,
                    action: bulkAttachAction,
                    ...(bulkAttachAction === 'SCHEDULE' ? { scheduledAt: new Date(bulkAttachTime).toISOString() } : {}),
                  },
                ],
              })
              const firstRes = res.data?.data?.attachedCampaignResults?.[0]
              notify(firstRes?.message || `Attached ${selectedIds.length} contact(s) cleanly.`)
              setBulkAttachModal(false)
              setSelectedIds([])
            } catch (err) {
              setLoadError(err.response?.data?.message || 'Failed to schedule selected contacts.')
            } finally {
              setBulkAttachBusy(false)
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <label>
            Target Campaign
            <select
              value={bulkAttachCampaignId}
              onChange={(e) => setBulkAttachCampaignId(e.target.value)}
              required
            >
              <option value="">Select campaign...</option>
              {allCampaignChoices.map((camp) => (
                <option key={camp._id} value={camp._id}>
                  {camp.campaignName} ({String(camp.channel || '').toUpperCase()} • {camp.status})
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>Delivery Timing</span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
              <input
                type="radio"
                name="bulkAttachAction"
                checked={bulkAttachAction === 'SCHEDULE'}
                onChange={() => setBulkAttachAction('SCHEDULE')}
              />
              Schedule for custom future date &amp; time
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
              <input
                type="radio"
                name="bulkAttachAction"
                checked={bulkAttachAction === 'SEND_NOW'}
                onChange={() => setBulkAttachAction('SEND_NOW')}
              />
              Send immediately to selected contacts
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
              <input
                type="radio"
                name="bulkAttachAction"
                checked={bulkAttachAction === 'JOIN_SCHEDULE'}
                onChange={() => setBulkAttachAction('JOIN_SCHEDULE')}
              />
              Join existing active/scheduled run
            </label>
          </div>
          {bulkAttachAction === 'SCHEDULE' && (
            <label>
              Scheduled Date &amp; Time
              <input
                type="datetime-local"
                value={bulkAttachTime}
                onChange={(e) => setBulkAttachTime(e.target.value)}
                required
              />
            </label>
          )}
          <div className="modal-actions" style={{ marginTop: 8 }}>
            <Button type="button" variant="secondary" onClick={() => setBulkAttachModal(false)}>Cancel</Button>
            <Button type="submit" disabled={bulkAttachBusy || !bulkAttachCampaignId}>
              {bulkAttachBusy ? 'Attaching…' : `Confirm (${selectedIds.length} Contacts)`}
            </Button>
          </div>
        </form>
      </Modal>
    )}
    {modal && <Modal title={editing ? 'Edit contact' : 'Add a contact'} description="Provide at least a Phone number or Email address." close={() => { setModal(false); setModalError(''); setFieldErrors({ name: '', phone: '', email: '' }) }}>
      <form
        ref={contactModalFormRef}
        className="contact-form"
        noValidate
        onSubmit={saveContact}
        style={{ maxHeight: '72vh', overflowY: 'auto', paddingRight: 4 }}
      >
        {modalError && (
          <div className="campaign-form-error" role="alert" style={{ margin: 0, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>
            {modalError}
          </div>
        )}
        <label>
          <span>Full name <span style={{ color: '#ef4444' }}>*</span></span>
          <input
            maxLength={120}
            value={form.name}
            onChange={(event) => {
              setForm({ ...form, name: event.target.value })
              if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }))
              if (modalError) setModalError('')
            }}
            placeholder="e.g. Alex Morgan"
            style={fieldErrors.name ? { borderColor: '#ef4444' } : undefined}
          />
          {fieldErrors.name && <span style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600, marginTop: 3, display: 'block' }}>{fieldErrors.name}</span>}
        </label>

        <label>
          <span>Phone number with country code <span style={{ fontSize: 11, color: '#64748b', fontWeight: 400 }}>(Optional if Email entered)</span></span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', flexWrap: 'wrap' }}>
            <select
              aria-label="Country dial code"
              disabled={Boolean(editing && editing.phone)}
              value={phoneCountry}
              onChange={(event) => handleCountryCodeChange(event.target.value)}
              style={{
                flex: '0 0 auto',
                minWidth: 155,
                maxWidth: '100%',
                ...(fieldErrors.phone ? { borderColor: '#ef4444' } : {}),
              }}
            >
              {CONTACT_DIAL_CODES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
            <input
              type="tel"
              disabled={Boolean(editing && editing.phone)}
              value={form.phone}
              onChange={(event) => {
                handlePhoneChange(event)
                if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }))
                if (modalError) setModalError('')
              }}
              maxLength={phoneCountry === 'OTHER' ? 16 : phoneCountry === '+91' ? 10 : Math.max(1, 15 - phoneCountry.slice(1).length)}
              placeholder={phoneCountry === '+91' ? '9876543210' : phoneCountry === 'OTHER' ? '+33612345678' : 'Enter local number (or paste +code...)'}
              style={{
                flex: '1 1 160px',
                minWidth: 0,
                ...(fieldErrors.phone ? { borderColor: '#ef4444' } : {}),
              }}
            />
          </div>
          {!(editing && editing.phone) && (
            <span style={{ fontSize: 11, color: '#64748b', marginTop: 3, display: 'block' }}>
              {phoneCountry === '+91'
                ? `India (+91) • ${(form.phone || '').length}/10 digits (leave empty for Email-only, or switch country)`
                : phoneCountry === 'OTHER'
                  ? 'International E.164 • Start with +countrycode (7–15 digits total, or leave empty for Email-only)'
                  : `${phoneCountry} selected • ${(form.phone || '').length} local digits (${phoneCountry.slice(1).length + (form.phone || '').length}/15 max total digits)`}
            </span>
          )}
          {fieldErrors.phone && <span style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600, marginTop: 3, display: 'block' }}>{fieldErrors.phone}</span>}
        </label>

        <label>
          <span>Email address <span style={{ fontSize: 11, color: '#64748b', fontWeight: 400 }}>(Optional if Phone entered)</span></span>
          <input
            type="email"
            value={form.email}
            onChange={(event) => {
              setForm({ ...form, email: event.target.value })
              if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }))
              if (modalError) setModalError('')
            }}
            placeholder="alex@example.com"
            style={fieldErrors.email ? { borderColor: '#ef4444' } : undefined}
          />
          {fieldErrors.email && <span style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 600, marginTop: 3, display: 'block' }}>{fieldErrors.email}</span>}
        </label>

        <label>
          <span>Group <span style={{ fontSize: 11, color: '#64748b', fontWeight: 400 }}>(Optional)</span></span>
          <select value={form.groupId} onChange={(event) => setForm({ ...form, groupId: event.target.value })}>
            <option value="">No group</option>
            {groups.map((group) => <option key={group.id || group.group_id} value={group.id || group.group_id}>{group.name}</option>)}
          </select>
        </label>

        {form.groupId && (
          <div style={{ padding: 12, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ fontSize: 12.5, color: '#0f172a', display: 'block' }}>
                  Existing Campaigns in this Group ({groupCampaigns.length})
                </strong>
                <span style={{ fontSize: 11.5, color: '#64748b' }}>
                  Select which campaigns to add this contact to and choose when to send.
                </span>
              </div>
              {groupCampaigns.length > 0 && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11, padding: '3px 8px' }}
                    onClick={() => {
                      const hasEmail = Boolean((form.email || '').trim())
                      const hasPhone = hasValidEnteredPhone()
                      setCampaignSelections((prev) => {
                        const next = { ...prev }
                        for (const c of groupCampaigns) {
                          const canCh = (c.channel === 'email' ? hasEmail : c.channel === 'whatsapp' ? hasPhone : (hasEmail || hasPhone)) && !c.alreadyDelivered
                          if (canCh) next[c._id] = { ...(next[c._id] || {}), selected: true }
                        }
                        return next
                      })
                    }}
                  >
                    Select Eligible
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 11, padding: '3px 8px' }}
                    onClick={() => setCampaignSelections((prev) => {
                      const next = { ...prev }
                      for (const k of Object.keys(next)) next[k] = { ...next[k], selected: false }
                      return next
                    })}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {loadingGroupCampaigns ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>Checking campaigns in this group…</div>
            ) : groupCampaigns.length === 0 ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>No existing campaigns target this group yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {groupCampaigns.map((camp) => {
                  const sel = campaignSelections[camp._id] || { selected: false, action: 'JOIN_SCHEDULE', scheduledAt: '' }
                  const hasEmail = Boolean((form.email || '').trim())
                  const hasPhone = hasValidEnteredPhone()
                  const missingReason = camp.alreadyDelivered
                    ? `Already ${camp.existingLogStatus}`
                    : camp.channel === 'email' && !hasEmail
                      ? 'Requires Email'
                      : camp.channel === 'whatsapp' && !hasPhone
                        ? 'Requires Phone'
                        : ''
                  const isScheduledOrActive = ['SCHEDULED', 'PENDING', 'QUEUED', 'PROCESSING'].includes(camp.status)
                  const isDraftOrPending = ['DRAFT', 'PENDING_APPROVAL'].includes(camp.status)

                  return (
                    <div
                      key={camp._id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        border: '1px solid',
                        borderColor: sel.selected ? '#10b981' : '#e2e8f0',
                        background: sel.selected ? '#ecfdf5' : '#ffffff',
                        opacity: missingReason ? 0.68 : 1,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, margin: 0, cursor: missingReason ? 'not-allowed' : 'pointer', flexDirection: 'row' }}>
                        <input
                          type="checkbox"
                          disabled={Boolean(missingReason)}
                          checked={Boolean(sel.selected)}
                          onChange={(e) => setCampaignSelections((prev) => ({
                            ...prev,
                            [camp._id]: { ...sel, selected: e.target.checked },
                          }))}
                          style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{camp.campaignName}</strong>
                            <StatusBadge status={camp.status} size="xs" />
                            <span style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 999, background: '#f1f5f9', color: '#475569', fontWeight: 600 }}>
                              {String(camp.channel || '').toUpperCase()}
                            </span>
                            {camp.templateName && (
                              <span style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 999, background: '#eff6ff', color: '#1d4ed8' }}>
                                {camp.templateName}
                              </span>
                            )}
                            {missingReason && (
                              <span style={{ fontSize: 10.5, color: '#b45309', fontWeight: 700 }}>
                                ({missingReason})
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {camp.scheduledAt ? `Scheduled: ${new Date(camp.scheduledAt).toLocaleString()}` : camp.completedAt ? `Completed: ${new Date(camp.completedAt).toLocaleString()}` : `Recipients: ${camp.totalRecipients}`}
                          </div>
                        </div>
                      </label>

                      {sel.selected && !missingReason && (
                        <div style={{ paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                          {isScheduledOrActive ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
                                <input
                                  type="radio"
                                  name={`camp-act-${camp._id}`}
                                  checked={sel.action === 'JOIN_SCHEDULE'}
                                  onChange={() => setCampaignSelections((p) => ({ ...p, [camp._id]: { ...sel, action: 'JOIN_SCHEDULE' } }))}
                                />
                                Join existing schedule
                              </label>
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
                                <input
                                  type="radio"
                                  name={`camp-act-${camp._id}`}
                                  checked={sel.action === 'SEND_NOW'}
                                  onChange={() => setCampaignSelections((p) => ({ ...p, [camp._id]: { ...sel, action: 'SEND_NOW' } }))}
                                />
                                Send immediately
                              </label>
                            </div>
                          ) : isDraftOrPending ? (
                            <span style={{ fontSize: 11.5, color: '#047857', fontWeight: 600 }}>
                              Will auto-include in this Draft campaign&apos;s audience on launch.
                            </span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
                                  <input
                                    type="radio"
                                    name={`camp-act-${camp._id}`}
                                    checked={sel.action === 'SEND_NOW'}
                                    onChange={() => setCampaignSelections((p) => ({ ...p, [camp._id]: { ...sel, action: 'SEND_NOW' } }))}
                                  />
                                  Send immediately
                                </label>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexDirection: 'row', margin: 0, cursor: 'pointer', fontWeight: 500 }}>
                                  <input
                                    type="radio"
                                    name={`camp-act-${camp._id}`}
                                    checked={sel.action === 'SCHEDULE'}
                                    onChange={() => setCampaignSelections((p) => ({ ...p, [camp._id]: { ...sel, action: 'SCHEDULE' } }))}
                                  />
                                  Schedule date &amp; time
                                </label>
                              </div>
                              {sel.action === 'SCHEDULE' && (
                                <input
                                  type="datetime-local"
                                  aria-label={`Schedule time for ${camp.campaignName}`}
                                  value={sel.scheduledAt}
                                  onChange={(e) => setCampaignSelections((p) => ({ ...p, [camp._id]: { ...sel, scheduledAt: e.target.value } }))}
                                  style={{ maxWidth: 240, padding: '5px 8px', fontSize: 12 }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {editing && canManage && (
          <label>
            Consent status
            <select value={form.consentStatus} onChange={(event) => setForm({ ...form, consentStatus: event.target.value, consentConfirmed: false })}>
              <option value="OPTED_IN">Opted in</option>
              <option value="OPTED_OUT">Opted out</option>
              <option value="UNKNOWN">Unknown</option>
            </select>
          </label>
        )}
        {(!editing || (canManage && form.consentStatus === 'OPTED_IN' && editing.consentStatus !== 'OPTED_IN')) && (
          <label>
            <span>Consent source <span style={{ fontSize: 11, color: '#64748b', fontWeight: 400 }}>(Optional)</span></span>
            <select value={form.consentSource} onChange={(event) => setForm({ ...form, consentSource: event.target.value })}>
              <option value="">Select consent source</option>
              <option value="Website">Website</option>
              <option value="LinkedIn">LinkedIn</option>
              <option value="Instagram">Instagram</option>
              <option value="Facebook">Facebook</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Referral">Referral</option>
              <option value="Walk-in / Offline">Walk-in / Offline</option>
              <option value="Other">Other</option>
              {form.consentSource && !['Website', 'LinkedIn', 'Instagram', 'Facebook', 'WhatsApp', 'Referral', 'Walk-in / Offline', 'Other'].includes(form.consentSource) && (
                <option value={form.consentSource}>{form.consentSource}</option>
              )}
            </select>
          </label>
        )}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
          <Button type="submit" disabled={savingContact}>{savingContact ? 'Saving…' : editing ? 'Save changes' : 'Add contact'}</Button>
        </div>
      </form>
    </Modal>}
  </>
}

function CrmPage({ notify, canManage }) {
  const [tab, setTab] = useState('Leads')
  const [leads, setLeads] = useState([])
  const [tasks, setTasks] = useState([])
  const [contacts, setContacts] = useState([])
  const [agents, setAgents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState('')
  const [selectedTranscriptLead, setSelectedTranscriptLead] = useState(null)
  const [leadForm, setLeadForm] = useState({ title: '', contactId: '', notes: '', stage: 'NEW', value: '0', assignedAgentId: '' })
  const [taskForm, setTaskForm] = useState({ title: '', leadId: '', notes: '', dueAt: '', assignedAgentId: '' })

  const loadCrm = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const requests = [
        apiClient.get('/crm/leads'),
        apiClient.get('/crm/tasks'),
        apiClient.get('/contacts', { params: { limit: 100 } }),
      ]
      if (canManage) requests.push(apiClient.get('/crm/agents'))
      const [leadResponse, taskResponse, contactResponse, agentResponse] = await Promise.all(requests)
      setLeads(leadResponse.data.data.leads)
      setTasks(taskResponse.data.data.tasks)
      setContacts(contactResponse.data.data.contacts)
      setAgents(agentResponse?.data.data.agents || [])
    } catch (loadError) {
      setError(loadError.response?.data?.message || 'Could not load CRM leads and tasks.')
    } finally {
      setLoading(false)
    }
  }, [canManage])

  useEffect(() => { queueMicrotask(() => { loadCrm() }) }, [loadCrm])

  async function saveLead(event) {
    event.preventDefault()
    setError('')
    try {
      await apiClient.post('/crm/leads', { ...leadForm, value: Number(leadForm.value) })
      setModal('')
      setLeadForm({ title: '', contactId: '', notes: '', stage: 'NEW', value: '0', assignedAgentId: '' })
      await loadCrm()
      notify('Lead saved to this company CRM.')
    } catch (saveError) {
      setError(saveError.response?.data?.message || 'Could not save this lead.')
    }
  }

  async function saveTask(event) {
    event.preventDefault()
    setError('')
    try {
      await apiClient.post('/crm/tasks', { ...taskForm, dueAt: taskForm.dueAt || null })
      setModal('')
      setTaskForm({ title: '', leadId: '', notes: '', dueAt: '', assignedAgentId: '' })
      await loadCrm()
      notify('Task saved to this company CRM.')
    } catch (saveError) {
      setError(saveError.response?.data?.message || 'Could not save this task.')
    }
  }

  async function updateLead(lead, update) {
    setError('')
    try {
      await apiClient.put(`/crm/leads/${lead._id}`, update)
      await loadCrm()
    } catch (updateError) {
      setError(updateError.response?.data?.message || 'Could not update this lead.')
    }
  }

  async function updateTask(task, update) {
    setError('')
    try {
      await apiClient.put(`/crm/tasks/${task._id}`, update)
      await loadCrm()
    } catch (updateError) {
      setError(updateError.response?.data?.message || 'Could not update this task.')
    }
  }

  const openLeads = leads.filter((lead) => !['WON', 'LOST'].includes(lead.stage))
  const openTasks = tasks.filter((task) => task.status === 'OPEN')
  return <>
    <PageHeading eyebrow={canManage ? 'CUSTOMER RELATIONSHIP' : 'AGENT WORKSPACE'} title={canManage ? 'CRM' : 'My leads & tasks'} description="Track real company leads and follow-up tasks. Agents only see records assigned to them.">
      <Button
        icon={RefreshCw}
        variant="secondary"
        onClick={async () => {
          await loadCrm()
          if (notify) notify('CRM data refreshed.')
        }}
        disabled={loading}
        iconClassName={loading ? 'spinning' : ''}
      >
        {loading ? 'Refreshing…' : 'Refresh'}
      </Button>
      <Button icon={Plus} onClick={() => { setError(''); setModal('task') }}>Add task</Button>
      <Button icon={Plus} onClick={() => { setError(''); setModal('lead') }}>Add lead</Button>
    </PageHeading>
    {error && <p className="campaign-form-error" role="alert">{error}</p>}
    {loading ? <LoadingSkeleton variant="metrics" count={3} label="Loading CRM metrics" /> : <div className="contact-stat-row">
      <div className="contact-stat"><Target size={17} /><span>Open leads</span><strong>{openLeads.length}</strong><small className="subtle-small">Assigned company records</small></div>
      <div className="contact-stat"><Clock3 size={17} /><span>Open tasks</span><strong>{openTasks.length}</strong><small className="subtle-small">Need follow-up</small></div>
      <div className="contact-stat"><CheckCheck size={17} /><span>Won leads</span><strong>{leads.filter((lead) => lead.stage === 'WON').length}</strong><small className="subtle-small">Recorded in CRM</small></div>
    </div>}
    <div className="crm-toolbar"><div className="crm-tabs"><button className={tab === 'Leads' ? 'selected' : ''} onClick={() => setTab('Leads')}>Leads{!loading && ` (${leads.length})`}</button><button className={tab === 'Tasks' ? 'selected' : ''} onClick={() => setTab('Tasks')}>Tasks{!loading && ` (${tasks.length})`}</button></div></div>
    <section className="panel table-panel">
      <div className="table-toolbar"><div><h2>{tab}</h2><p>{canManage ? 'Company-wide CRM records' : 'Records assigned to your agent account'}</p></div></div>
      {loading ? <LoadingSkeleton variant="table" label="Loading CRM records" />
        : tab === 'Leads' ? <div className="table-scroll"><table className="crm-leads-table"><thead><tr><th>Lead</th><th>Contact</th><th>Source, Group & Location</th><th>Stage</th><th>Value</th><th>Assigned agent</th><th>Updated</th><th>Actions</th></tr></thead><tbody>{leads.map((lead) => {
          const displayGroup = lead.sourceGroup || (Array.isArray(lead.contactGroups) && lead.contactGroups[0]) || (Array.isArray(lead.contactId?.groups) && lead.contactId.groups[0]) || ''
          const isGroupInvalid = lead.groupValidationStatus === 'INVALID_GROUP' || lead.groupValidationStatus === 'INVALID_CAMPAIGN_GROUP'
          return <tr key={lead._id}><td><div className="table-person"><div><strong>{lead.title}</strong><span>{lead.notes || 'No notes'}</span></div></div></td><td>{lead.contactId?.name || 'Contact'}<small className="subtle-small">{lead.contactId?.phone || lead.contactId?.email || ''}</small></td><td><div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{lead.templateName && <span className="badge badge-neutral" style={{ alignSelf: 'flex-start', fontSize: 11 }}>{lead.templateName}</span>}{displayGroup && <span className={`badge ${isGroupInvalid ? 'badge-danger' : lead.groupValidated ? 'badge-success' : 'badge-neutral'}`} style={{ alignSelf: 'flex-start', fontSize: 11 }} title={lead.groupValidationStatus || 'Contact Group'}><Users size={11} /> {displayGroup} {isGroupInvalid ? '⚠ Unverified' : lead.groupValidated ? '✓' : ''}</span>}<span style={{ fontSize: 12, color: '#475569', display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={11} color="#16a34a" /> {lead.location || 'India (Browser)'}</span></div></td><td><select aria-label={`Stage for ${lead.title}`} value={lead.stage} onChange={(event) => updateLead(lead, { stage: event.target.value })}><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="QUALIFIED">Qualified</option><option value="WON">Won</option><option value="LOST">Lost</option></select></td><td>{Number(lead.value || 0).toLocaleString()}</td><td>{canManage ? <select aria-label={`Assign ${lead.title}`} value={lead.assignedAgentId?._id || ''} onChange={(event) => updateLead(lead, { assignedAgentId: event.target.value || null })}><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select> : lead.assignedAgentId?.name || 'Assigned to me'}</td><td>{new Date(lead.updatedAt).toLocaleDateString()}</td><td><Button variant="secondary" size="small" style={{ fontSize: 11, padding: '3px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => setSelectedTranscriptLead(lead)} title="View inbound chat transcript & details"><MessageSquare size={13} /> Chat</Button></td></tr>
        })}</tbody></table>{!leads.length && <div className="empty-state"><Target size={20} /><strong>No leads yet</strong><span>Add a lead and assign an agent to start tracking follow-ups.</span></div>}</div>
          : <div className="table-scroll"><table className="crm-tasks-table"><thead><tr><th>Task</th><th>Lead</th><th>Due</th><th>Status</th><th>Assigned agent</th><th></th></tr></thead><tbody>{tasks.map((task) => <tr key={task._id}><td><div className="table-person"><div><strong>{task.title}</strong><span>{task.notes || 'No notes'}</span></div></div></td><td>{task.leadId?.title || '—'}{task.leadId?.contactId?.name ? <small className="subtle-small">{task.leadId.contactId.name}</small> : null}</td><td>{task.dueAt ? new Date(task.dueAt).toLocaleString() : 'No due date'}</td><td><select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => updateTask(task, { status: event.target.value })}><option value="OPEN">Open</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option></select></td><td>{canManage ? <select aria-label={`Assign ${task.title}`} value={task.assignedAgentId?._id || ''} onChange={(event) => updateTask(task, { assignedAgentId: event.target.value || null })}><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select> : task.assignedAgentId?.name || 'Assigned to me'}</td><td>{task.status === 'OPEN' && <Button variant="secondary" onClick={() => updateTask(task, { status: 'COMPLETED' })}>Complete</Button>}</td></tr>)}</tbody></table>{!tasks.length && <div className="empty-state"><Clock3 size={20} /><strong>No tasks yet</strong><span>Add a follow-up task and link it to a lead if needed.</span></div>}</div>}
    </section>
    {modal === 'lead' && <Modal title="Add CRM lead" description="Lead is linked to an active contact in this company." close={() => setModal('')}><form className="contact-form" onSubmit={saveLead}>
      {error && <p className="campaign-form-error" role="alert">{error}</p>}
      <label>Lead title<input required maxLength={160} value={leadForm.title} onChange={(event) => setLeadForm({ ...leadForm, title: event.target.value })} /></label>
      <label>Contact<select required value={leadForm.contactId} onChange={(event) => setLeadForm({ ...leadForm, contactId: event.target.value })}><option value="">Select contact</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} · {contact.phone}</option>)}</select></label>
      <label>Notes<textarea rows="3" maxLength={2000} value={leadForm.notes} onChange={(event) => setLeadForm({ ...leadForm, notes: event.target.value })} /></label>
      <div className="form-two-col"><label>Stage<select value={leadForm.stage} onChange={(event) => setLeadForm({ ...leadForm, stage: event.target.value })}><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="QUALIFIED">Qualified</option><option value="WON">Won</option><option value="LOST">Lost</option></select></label><label>Value<input type="number" min="0" max="1000000000" value={leadForm.value} onChange={(event) => setLeadForm({ ...leadForm, value: event.target.value })} /></label></div>
      {canManage && <label>Assign agent<select value={leadForm.assignedAgentId} onChange={(event) => setLeadForm({ ...leadForm, assignedAgentId: event.target.value })}><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
      {!contacts.length && <p className="campaign-form-error">Add/assign an active contact before creating a lead.</p>}<Button type="submit" disabled={!contacts.length}>Create lead</Button>
    </form></Modal>}
    {modal === 'task' && <Modal title="Add follow-up task" description="Tasks are scoped to this company and visible to their assignee." close={() => setModal('')}><form className="contact-form" onSubmit={saveTask}>
      {error && <p className="campaign-form-error" role="alert">{error}</p>}
      <label>Task title<input required maxLength={160} value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} /></label>
      <label>Related lead<select value={taskForm.leadId} onChange={(event) => setTaskForm({ ...taskForm, leadId: event.target.value })}><option value="">No linked lead</option>{leads.map((lead) => <option key={lead._id} value={lead._id}>{lead.title} · {lead.contactId?.name || 'Contact'}</option>)}</select></label>
      <label>Notes<textarea rows="3" maxLength={2000} value={taskForm.notes} onChange={(event) => setTaskForm({ ...taskForm, notes: event.target.value })} /></label>
      <label>Due date<input type="datetime-local" value={taskForm.dueAt} onChange={(event) => setTaskForm({ ...taskForm, dueAt: event.target.value })} /></label>
      {canManage && <label>Assign agent<select value={taskForm.assignedAgentId} onChange={(event) => setTaskForm({ ...taskForm, assignedAgentId: event.target.value })}><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
      <Button type="submit">Create task</Button>
    </form></Modal>}
    {selectedTranscriptLead && (
      <Modal
        title={`Inbound Lead: ${selectedTranscriptLead.contactId?.name || selectedTranscriptLead.title}`}
        description="Recorded chatbot interaction transcript, browser geolocation & verified contact profile"
        close={() => setSelectedTranscriptLead(null)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 13 }}>
            <div>
              <span style={{ color: '#64748b', fontSize: 11, display: 'block', fontWeight: 600 }}>CONTACT</span>
              <strong>{selectedTranscriptLead.contactId?.name || 'Lead'}</strong>
              <div style={{ color: '#475569', fontSize: 12 }}>{selectedTranscriptLead.contactId?.phone || 'No phone'} &bull; {selectedTranscriptLead.contactId?.email || 'No email'}</div>
            </div>
            <div>
              <span style={{ color: '#64748b', fontSize: 11, display: 'block', fontWeight: 600 }}>GEOLOCATION</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#0f172a', fontWeight: 600 }}>
                <MapPin size={13} color="#16a34a" /> {selectedTranscriptLead.location || 'Browser Verified'}
              </div>
            </div>
            <div>
              <span style={{ color: '#64748b', fontSize: 11, display: 'block', fontWeight: 600 }}>ORIGIN CAMPAIGN</span>
              <strong style={{ color: '#2563eb' }}>{selectedTranscriptLead.templateName || 'Direct Inbound Chat'}</strong>
            </div>
            <div>
              <span style={{ color: '#64748b', fontSize: 11, display: 'block', fontWeight: 600 }}>SOURCE GROUP & VALIDATION</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, flexWrap: 'wrap' }}>
                <span className={`badge ${selectedTranscriptLead.groupValidationStatus === 'INVALID_GROUP' || selectedTranscriptLead.groupValidationStatus === 'INVALID_CAMPAIGN_GROUP' ? 'badge-danger' : selectedTranscriptLead.groupValidated ? 'badge-success' : 'badge-neutral'}`}>
                  <Users size={12} />{' '}
                  {selectedTranscriptLead.sourceGroup || (selectedTranscriptLead.contactGroups?.[0]) || (selectedTranscriptLead.contactId?.groups?.[0]) || 'Inbound Chatbot Leads'}
                </span>
                <small style={{ color: selectedTranscriptLead.groupValidated ? '#15803d' : '#b91c1c', fontWeight: 600, fontSize: 11 }}>
                  {selectedTranscriptLead.groupValidationStatus || (selectedTranscriptLead.groupValidated ? 'Verified' : 'Direct')}
                </small>
              </div>
            </div>
            <div>
              <span style={{ color: '#64748b', fontSize: 11, display: 'block', fontWeight: 600 }}>CAMPAIGN INTEREST</span>
              <span className="badge badge-success" style={{ display: 'inline-flex', marginTop: 2 }}>
                {selectedTranscriptLead.chatInterest || 'Qualified'}
              </span>
            </div>
          </div>

          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: 13, color: '#334155' }}>Conversation Transcript:</h4>
            <div style={{ background: '#f1f5f9', borderRadius: 10, padding: 14, maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.isArray(selectedTranscriptLead.conversationTranscript) && selectedTranscriptLead.conversationTranscript.length > 0 ? (
                selectedTranscriptLead.conversationTranscript.map((msg, idx) => (
                  <div
                    key={idx}
                    style={{
                      alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '82%',
                      background: msg.sender === 'user' ? '#092ea0' : '#ffffff',
                      color: msg.sender === 'user' ? '#ffffff' : '#0f172a',
                      padding: '8px 12px',
                      borderRadius: 10,
                      fontSize: 13,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                      border: msg.sender === 'user' ? 'none' : '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ fontSize: 10, opacity: 0.75, marginBottom: 2 }}>
                      {msg.sender === 'user' ? (selectedTranscriptLead.contactId?.name || 'Customer') : 'Gyanvi AI Assistant'}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>
                      {String(msg.text || '').split('**').map((part, pIdx) => (pIdx % 2 === 1 ? <strong key={pIdx}>{part}</strong> : part))}
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: '#475569', background: '#fff', padding: 10, borderRadius: 8 }}>
                  {selectedTranscriptLead.notes || 'No interactive transcript recorded.'}
                </div>
              )}
            </div>
          </div>

          <div className="modal-actions" style={{ marginTop: 10 }}>
            <Button type="button" variant="secondary" onClick={() => setSelectedTranscriptLead(null)}>Close</Button>
          </div>
        </div>
      </Modal>
    )}
  </>
}

const moduleDetails = {
  Shop: { eyebrow: 'COMMERCE', description: 'Manage your products, orders, and customer shopping experience.', tabs: ['Categories', 'Products', 'Catalog Insights', 'Abandoned Carts', 'Orders', 'Integrations', 'Webhook Logs'] },
  'Payment Links': { eyebrow: 'COMMERCE', description: 'Create and share secure payment links with your customers.', tabs: ['Settings', 'Razorpay', 'Stripe', 'Webhook Logs'] },
  Reminders: { eyebrow: 'ENGAGE', description: 'Bring customers back with timely, helpful reminders.', tabs: ['Reservations', 'Reminders', 'Sources'] },
  Journeys: { eyebrow: 'ENGAGE', description: 'Build connected customer journeys across WhatsApp touchpoints.', tabs: ['Journey list', 'Create journey'] },
  'Chat Automations': { eyebrow: 'AUTOMATION', description: 'Automate everyday replies and give your team more time for customers.', tabs: ['Auto-replies', 'WhatsApp Flows', 'QR Codes'] },
  'AI Flows': { eyebrow: 'AUTOMATION & AI', description: 'Design conversational flows that guide customers to the right answer.', tabs: ['Flow list', 'Create flow', 'Import new flow'] },
  'AI Assistant': { eyebrow: 'AUTOMATION & AI', description: 'Configure your AI assistant, knowledge, and customer experience.', tabs: ['AI Settings', 'AI Logs', 'Knowledge Training', 'Segments'] },
  Reports: { eyebrow: 'ANALYTICS', description: 'Understand what’s working across marketing, commerce, and support.', tabs: ['Marketing Performance', 'Commerce & Sales', 'Support and Agents', 'Automations', 'WhatsApp Analytics'] },
  'Tracked Links': { eyebrow: 'ANALYTICS', description: 'Measure clicks, conversions, and revenue from your WhatsApp links.', tabs: ['All Links', 'Abandoned Cart Links', 'Catalog Links', 'Order Links'] },
  'Help Center': { eyebrow: 'SUPPORT', description: 'Find answers and get help with your WhatsApp Business workspace.', tabs: [] },
  Verification: { eyebrow: 'CONFIGURE', description: 'Review your business verification and WhatsApp account status.', tabs: [] },
  'Web Widget': { eyebrow: 'CONFIGURE', description: 'Let website visitors start a WhatsApp conversation with your team.', tabs: [] },
  'Billing & Credits': { eyebrow: 'CONFIGURE', description: 'Manage your subscription, payment method, and message credits.', tabs: ['Credit Usage Log', 'Credit Additions and Packages', 'Message Transactions', 'Subscription and Plan History'] },
  Developer: { eyebrow: 'CONFIGURE', description: 'Connect your tools and build on the Gitakshmi platform.', tabs: ['WhatsApp API', 'API Logs'] },
  Settings: { eyebrow: 'WORKSPACE', description: 'Configure your business profile, WhatsApp connection, SMTP mail server, sending policies, integrations, security, and team.', tabs: [ 'WhatsApp Connection', 'SMTP Config', 'Sending Policies', 'Integrations', 'Security & 2FA', 'Agents'] },
}

function ModulePage({ title, canManage, notify, onConnectionChanged }) {
  const details = moduleDetails[title] || { eyebrow: 'WORKSPACE', description: `Manage ${title.toLowerCase()} for your WhatsApp Business workspace.`, tabs: [] }
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const activeTab = details.tabs.includes(requestedTab) ? requestedTab : details.tabs[0] || title
  const isReports = title === 'Reports'
  return <>
    <PageHeading eyebrow={details.eyebrow} title={title} description={details.description} />
    {!(title === 'Settings' && (activeTab === 'Security & 2FA' || (canManage && ['Agents', 'WhatsApp Connection', 'SMTP Config', 'Sending Policies', 'Integrations'].includes(activeTab)))) && <DemoPreviewNotice />}
    {title === 'Settings' && activeTab === 'WhatsApp Connection' && canManage
      ? <WhatsAppSettings notify={notify} onConnectionChanged={onConnectionChanged} />
      : title === 'Settings' && activeTab === 'SMTP Config' && canManage
        ? <SmtpSettings notify={notify} />
        : title === 'Settings' && activeTab === 'Sending Policies' && canManage
          ? <SendingPoliciesSettings notify={notify} />
        : title === 'Settings' && activeTab === 'Integrations' && canManage
          ? <AdminOpsPage notify={notify} initialTab="integrations" embedded />
        : title === 'Settings' && activeTab === 'Security & 2FA'
          ? <SecuritySettingsPage notify={notify} />
        : isReports
      ? <section className="panel module-content"><div className="module-content-icon"><TrendingUp size={21} /></div><h2>{activeTab}</h2><p>Live reporting is not available yet. Delivery and read metrics need provider status callbacks before they can be shown accurately.</p></section>
      : title === 'Settings' && activeTab === 'Agents' && canManage
        ? <AgentManagement />
        : <section className="panel module-content"><div className="module-content-icon"><Settings size={21} /></div><h2>{activeTab}</h2><p>This section is a preview only. Live data and actions are not connected, so sample records are not shown.</p></section>}
  </>
}

function AgentManagement() {
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [createdUser, setCreatedUser] = useState(null)
  const { user } = useAuth()

  async function createTeamMember(event) {
    event.preventDefault()
    const formElement = event.currentTarget
    setSubmitting(true)
    setMessage('')
    setCreatedUser(null)
    const form = new FormData(formElement)

    try {
      const response = await apiClient.post('/team/agents', {
        name: form.get('name'),
        email: form.get('email'),
        phone: form.get('phone'),
        password: form.get('password'),
        role: form.get('role'),
      })
      setCreatedUser(response.data.data.user)
      setMessage(`${response.data.data.user.role === 'COMPANY_ADMIN' ? 'Company admin' : 'Agent'} account created. Share the login details securely.`)
      formElement.reset()
    } catch (error) {
      setMessage(error.response?.data?.message || 'Could not create this team member. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return <section className="panel module-content invite-agent">
    <form className="contact-form invite-agent-form" onSubmit={createTeamMember} aria-busy={submitting}>
      {user.role === 'COMPANY_OWNER' && <label>Role<select name="role" defaultValue="AGENT"><option value="AGENT">Agent</option><option value="COMPANY_ADMIN">Company Admin</option></select></label>}
      {user.role === 'COMPANY_ADMIN' && <input type="hidden" name="role" value="AGENT" />}
      <label>Full name<input name="name" required minLength={2} maxLength={120} autoComplete="name" placeholder="Enter the team member’s full name" /></label>
      <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="name@company.com" /></label>
      <label>Phone number<input name="phone" type="tel" required maxLength={32} autoComplete="tel" placeholder="Include country code" /></label>
      <label>Temporary password<input name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password" placeholder="At least 12 characters" /><small>Use at least 12 characters and share it securely.</small></label>
      <Button type="submit" disabled={submitting}>{submitting ? 'Creating account…' : 'Create account'}</Button>
      {message && <p className={`agent-form-feedback${createdUser ? ' agent-form-success' : ' agent-form-error'}`} role={createdUser ? 'status' : 'alert'}>{message}{createdUser && <><br />{createdUser.name} · {createdUser.email}</>}</p>}
    </form>
  </section>
}

export default App
