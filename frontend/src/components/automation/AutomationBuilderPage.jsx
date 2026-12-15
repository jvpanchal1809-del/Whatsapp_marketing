import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  MarkerType,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  GitBranch,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Users,
  Zap,
} from 'lucide-react'
import apiClient from '../../api/client'
import { MetricCard, PageHeader, SearchInput, StatusBadge } from '../ui/EnterpriseUI.jsx'

const NODE_PALETTE = [
  { type: 'SEND_EMAIL', label: 'Send Email', color: '#2563eb', bg: '#eff6ff', defaultConfig: { subject: 'Follow-up from Gitakshmi', htmlMessage: '<p>Hi {{name}}, checking in!</p>' } },
  { type: 'WAIT', label: 'Wait / Delay', color: '#7c3aed', bg: '#f5f3ff', defaultConfig: { minutes: 60 } },
  { type: 'IF_ELSE', label: 'If / Else Branch', color: '#d97706', bg: '#fffbeb', defaultConfig: { field: 'leadScore', operator: 'gte', value: 30 } },
  { type: 'ADD_TAG', label: 'Add Tag', color: '#059669', bg: '#ecfdf5', defaultConfig: { tag: 'engaged' } },
  { type: 'REMOVE_TAG', label: 'Remove Tag', color: '#0f766e', bg: '#f0fdfa', defaultConfig: { tag: 'cold' } },
  { type: 'UPDATE_FIELD', label: 'Update Field', color: '#0284c7', bg: '#f0f9ff', defaultConfig: { field: 'lifecycleStage', value: 'MQL' } },
  { type: 'CREATE_CRM_LEAD', label: 'Create CRM Lead', color: '#4f46e5', bg: '#eef2ff', defaultConfig: { titlePrefix: 'Automation Lead', stage: 'QUALIFIED' } },
  { type: 'EXIT', label: 'Exit Workflow', color: '#dc2626', bg: '#fef2f2', defaultConfig: {} },
]

function getStyleForType(type) {
  if (type === 'TRIGGER') return { color: '#1d4ed8', bg: '#dbeafe' }
  const found = NODE_PALETTE.find((n) => n.type === type)
  return found ? { color: found.color, bg: found.bg } : { color: '#334155', bg: '#f8fafc' }
}

function summarizeNodeConfig(type, config = {}) {
  if (type === 'SEND_EMAIL') return config.subject || 'Email subject not set'
  if (type === 'WAIT') return `Wait ${config.minutes || 60} min(s)`
  if (type === 'IF_ELSE') return `If ${config.field || 'leadScore'} ${config.operator || 'gte'} ${config.value ?? 30}`
  if (type === 'ADD_TAG' || type === 'REMOVE_TAG') return `Tag: ${config.tag || '—'}`
  if (type === 'UPDATE_FIELD') return `${config.field || 'lifecycleStage'} = ${config.value || '—'}`
  if (type === 'CREATE_CRM_LEAD') return `Stage: ${config.stage || 'QUALIFIED'}`
  return ''
}

function WorkflowCustomNode({ data, selected }) {
  const { nodeType, label, config, runCount = 0 } = data
  const palette = getStyleForType(nodeType)
  const summary = summarizeNodeConfig(nodeType, config)

  return (
    <div
      style={{
        minWidth: 210,
        maxWidth: 250,
        borderRadius: 10,
        border: selected ? `2px solid #0f172a` : `1.5px solid ${palette.color}`,
        background: '#ffffff',
        boxShadow: selected ? '0 8px 20px rgba(15, 23, 42, 0.14)' : '0 2px 8px rgba(15, 23, 42, 0.06)',
        fontSize: 12,
      }}
    >
      {nodeType !== 'TRIGGER' && (
        <Handle type="target" position={Position.Top} style={{ width: 10, height: 10, background: palette.color }} />
      )}

      <div style={{ padding: '6px 10px', background: palette.bg, borderBottom: `1px solid ${palette.color}33`, borderRadius: '8px 8px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 10.5, fontWeight: 800, color: palette.color, letterSpacing: 0.4 }}>
          {nodeType.replace(/_/g, ' ')}
        </span>
        {runCount > 0 && (
          <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#0f172a', color: '#fff', fontWeight: 700 }}>
            {runCount} runs
          </span>
        )}
      </div>

      <div style={{ padding: '8px 10px' }}>
        <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: summary ? 3 : 0 }}>{label || nodeType}</div>
        {summary && <div style={{ fontSize: 11, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</div>}
      </div>

      {nodeType === 'IF_ELSE' ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 14px 4px', fontSize: 10, fontWeight: 700 }}>
            <span style={{ color: '#16a34a' }}>TRUE</span>
            <span style={{ color: '#dc2626' }}>FALSE</span>
          </div>
          <Handle
            type="source"
            id="true"
            position={Position.Bottom}
            style={{ left: '28%', width: 10, height: 10, background: '#16a34a' }}
          />
          <Handle
            type="source"
            id="false"
            position={Position.Bottom}
            style={{ left: '72%', width: 10, height: 10, background: '#dc2626' }}
          />
        </>
      ) : nodeType !== 'EXIT' ? (
        <Handle type="source" id="next" position={Position.Bottom} style={{ width: 10, height: 10, background: palette.color }} />
      ) : null}
    </div>
  )
}

const nodeTypes = { workflowNode: WorkflowCustomNode }

function createsCycle(edges, candidateSource, candidateTarget) {
  if (candidateSource === candidateTarget) return true
  const adj = new Map()
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    adj.get(e.source).push(e.target)
  }
  if (!adj.has(candidateSource)) adj.set(candidateSource, [])
  adj.get(candidateSource).push(candidateTarget)

  const visited = new Set()
  const stack = [candidateTarget]
  while (stack.length) {
    const curr = stack.pop()
    if (curr === candidateSource) return true
    if (visited.has(curr)) continue
    visited.add(curr)
    for (const nxt of adj.get(curr) || []) stack.push(nxt)
  }
  return false
}

function backendNodesToFlow(backendNodes = [], nodeRunCounts = {}) {
  const rfNodes = (backendNodes || []).map((n, idx) => ({
    id: n.id,
    type: 'workflowNode',
    position: {
      x: typeof n.position?.x === 'number' ? n.position.x : 180,
      y: typeof n.position?.y === 'number' ? n.position.y : 40 + idx * 125,
    },
    data: {
      nodeType: n.type,
      label: n.label || n.type,
      config: n.config || {},
      runCount: nodeRunCounts[n.id] || 0,
    },
  }))

  const rfEdges = []
  for (const n of backendNodes || []) {
    if (n.type === 'IF_ELSE') {
      if (n.trueNextId) {
        rfEdges.push({
          id: `e_${n.id}_true_${n.trueNextId}`,
          source: n.id,
          sourceHandle: 'true',
          target: n.trueNextId,
          label: 'Yes',
          animated: true,
          style: { stroke: '#16a34a', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#16a34a' },
        })
      }
      if (n.falseNextId) {
        rfEdges.push({
          id: `e_${n.id}_false_${n.falseNextId}`,
          source: n.id,
          sourceHandle: 'false',
          target: n.falseNextId,
          label: 'No',
          animated: true,
          style: { stroke: '#dc2626', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#dc2626' },
        })
      }
    } else if (n.nextId) {
      rfEdges.push({
        id: `e_${n.id}_next_${n.nextId}`,
        source: n.id,
        sourceHandle: 'next',
        target: n.nextId,
        animated: true,
        style: { stroke: '#64748b', strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#64748b' },
      })
    }
  }
  return { rfNodes, rfEdges }
}

function flowToBackendNodes(rfNodes = [], rfEdges = []) {
  return rfNodes.map((rfn) => {
    const type = rfn.data?.nodeType || 'ADD_TAG'
    const outgoing = rfEdges.filter((e) => e.source === rfn.id)
    let nextId = null
    let trueNextId = null
    let falseNextId = null

    if (type === 'IF_ELSE') {
      trueNextId = outgoing.find((e) => e.sourceHandle === 'true')?.target || null
      falseNextId = outgoing.find((e) => e.sourceHandle === 'false')?.target || null
    } else if (type !== 'EXIT') {
      nextId = outgoing[0]?.target || null
    }

    return {
      id: rfn.id,
      type,
      label: rfn.data?.label || type,
      config: rfn.data?.config || {},
      nextId,
      trueNextId,
      falseNextId,
      position: { x: Math.round(rfn.position.x), y: Math.round(rfn.position.y) },
    }
  })
}

function AutomationBuilderInner({ notify }) {
  const [workflows, setWorkflows] = useState([])
  const [templates, setTemplates] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [executions, setExecutions] = useState([])
  const [name, setName] = useState('')
  const [wfTitleEdit, setWfTitleEdit] = useState('')
  const [triggerType, setTriggerType] = useState('EMAIL_CLICKED')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [canvasError, setCanvasError] = useState('')
  const [selectedNodeId, setSelectedNodeId] = useState(null)

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState([])
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState([])
  const [paletteSearch, setPaletteSearch] = useState('')
  const [undoStack, setUndoStack] = useState([])
  const reactFlowWrapper = useRef(null)
  const { screenToFlowPosition, fitView } = useReactFlow()

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-14), { nodes: rfNodes, edges: rfEdges }])
  }, [rfNodes, rfEdges])

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (!prev.length) return prev
      const last = prev[prev.length - 1]
      setRfNodes(last.nodes)
      setRfEdges(last.edges)
      return prev.slice(0, -1)
    })
  }

  const handleAutoLayout = () => {
    pushUndoSnapshot()
    setRfNodes((nds) =>
      nds.map((n, idx) => ({
        ...n,
        position: { x: 240 + (n.data?.nodeType === 'IF_ELSE' ? 0 : idx % 2 === 1 ? 30 : 0), y: 40 + idx * 135 },
      }))
    )
    setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 40)
  }

  const summaryStats = useMemo(() => {
    const active = workflows.filter((w) => w.status === 'PUBLISHED').length
    const drafts = workflows.filter((w) => w.status === 'DRAFT').length
    const paused = workflows.filter((w) => w.status === 'PAUSED' || w.status === 'STOPPED').length
    const enrolled = workflows.reduce((acc, w) => acc + (w.enrolledCount || 0), 0)
    return { total: workflows.length, active, drafts, paused, enrolled }
  }, [workflows])

  const filteredPalette = useMemo(() => {
    const q = paletteSearch.trim().toLowerCase()
    if (!q) return NODE_PALETTE
    return NODE_PALETTE.filter((n) => n.label.toLowerCase().includes(q) || n.type.toLowerCase().includes(q))
  }, [paletteSearch])

  const computeNodeRunCounts = (execList = []) => {
    const counts = {}
    for (const ex of execList) {
      for (const h of ex.history || []) {
        if (h.nodeId) counts[h.nodeId] = (counts[h.nodeId] || 0) + 1
      }
    }
    return counts
  }

  const loadData = async (preserveSelection = true) => {
    setLoading(true)
    try {
      const res = await apiClient.get('/automation')
      const list = res.data?.data?.workflows || []
      setWorkflows(list)
      setTemplates(res.data?.data?.templates || [])
      if (preserveSelection && selectedId) {
        const refreshed = list.find((w) => w._id === selectedId)
        if (refreshed) {
          setWfTitleEdit(refreshed.name)
        }
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selectWorkflow = useCallback(async (wf) => {
    setSelectedId(wf._id)
    setWfTitleEdit(wf.name)
    setTriggerType(wf.trigger?.type || 'MANUAL')
    setSelectedNodeId(null)
    setCanvasError('')
    let execList = []
    try {
      const ex = await apiClient.get(`/automation/${wf._id}/executions`)
      execList = ex.data?.data?.executions || []
      setExecutions(execList)
    } catch {
      setExecutions([])
    }
    const counts = computeNodeRunCounts(execList)
    const { rfNodes: mappedNodes, rfEdges: mappedEdges } = backendNodesToFlow(wf.nodes || [], counts)
    setRfNodes(mappedNodes)
    setRfEdges(mappedEdges)
    setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 60)
  }, [fitView, setRfEdges, setRfNodes])

  const handleCreateFromTemplate = async (tmpl) => {
    const res = await apiClient.post('/automation', tmpl)
    notify?.(`Created draft workflow: ${tmpl.name}`)
    await loadData(false)
    if (res.data?.data?.workflow) selectWorkflow(res.data.data.workflow)
  }

  const handleCreateBlank = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    const starterNodes = [
      { id: 'n1', type: 'TRIGGER', label: triggerType.replace(/_/g, ' '), config: {}, nextId: 'n2', position: { x: 220, y: 40 } },
      { id: 'n2', type: 'ADD_TAG', label: 'Tag Engaged', config: { tag: 'workflow-lead' }, nextId: 'n3', position: { x: 220, y: 170 } },
      { id: 'n3', type: 'EXIT', label: 'Exit Workflow', config: {}, nextId: null, position: { x: 220, y: 300 } },
    ]
    const res = await apiClient.post('/automation', { name: name.trim(), trigger: { type: triggerType }, nodes: starterNodes })
    setName('')
    await loadData(false)
    if (res.data?.data?.workflow) selectWorkflow(res.data.data.workflow)
  }

  const onConnect = useCallback((params) => {
    setCanvasError('')
    if (createsCycle(rfEdges, params.source, params.target)) {
      setCanvasError('Circular connection rejected: workflow transitions must remain acyclic.')
      return
    }
    pushUndoSnapshot()
    const sourceHandle = params.sourceHandle || 'next'
    const isTrue = sourceHandle === 'true'
    const isFalse = sourceHandle === 'false'

    setRfEdges((eds) => {
      // Replace any previous connection from the exact same source + handle
      const filtered = eds.filter((e) => !(e.source === params.source && (e.sourceHandle || 'next') === sourceHandle))
      const color = isTrue ? '#16a34a' : isFalse ? '#dc2626' : '#64748b'
      return addEdge({
        ...params,
        sourceHandle,
        label: isTrue ? 'Yes' : isFalse ? 'No' : undefined,
        animated: true,
        style: { stroke: color, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      }, filtered)
    })
  }, [rfEdges, setRfEdges])

  const appendNodeToCanvas = (type, position = null) => {
    const spec = NODE_PALETTE.find((p) => p.type === type)
    if (!spec) return
    pushUndoSnapshot()
    const id = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`
    const fallbackY = 60 + rfNodes.length * 115
    const pos = position || { x: 220 + (rfNodes.length % 2) * 80, y: fallbackY }
    setRfNodes((nds) => [
      ...nds,
      {
        id,
        type: 'workflowNode',
        position: pos,
        data: { nodeType: type, label: spec.label, config: { ...spec.defaultConfig }, runCount: 0 },
      },
    ])
    setSelectedNodeId(id)
  }

  const onDrop = useCallback((event) => {
    event.preventDefault()
    const nodeType = event.dataTransfer.getData('application/reactflow-nodetype')
    if (!nodeType) return
    const pos = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    appendNodeToCanvas(nodeType, pos)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenToFlowPosition, rfNodes.length])

  const handleSaveSelected = async (nextStatus) => {
    if (!selectedId) return
    setCanvasError('')
    const backendNodes = flowToBackendNodes(rfNodes, rfEdges)
    if (!backendNodes.some((n) => n.type === 'TRIGGER')) {
      setCanvasError('Workflow must contain a Trigger start node.')
      return
    }
    setSaving(true)
    try {
      const res = await apiClient.put(`/automation/${selectedId}`, {
        name: wfTitleEdit || selectedWf?.name,
        trigger: { type: triggerType },
        nodes: backendNodes,
        ...(nextStatus ? { status: nextStatus } : {}),
      })
      notify?.(nextStatus ? `Workflow status updated to ${nextStatus}.` : 'Visual workflow saved cleanly.')
      await loadData(true)
      if (res.data?.data?.workflow) {
        const counts = computeNodeRunCounts(executions)
        const { rfNodes: n2, rfEdges: e2 } = backendNodesToFlow(res.data.data.workflow.nodes || [], counts)
        setRfNodes(n2)
        setRfEdges(e2)
      }
    } catch (err) {
      setCanvasError(err.response?.data?.message || 'Failed to save workflow.')
    } finally {
      setSaving(false)
    }
  }

  const selectedWf = workflows.find((w) => w._id === selectedId)
  const selectedRfNode = useMemo(() => rfNodes.find((n) => n.id === selectedNodeId) || null, [rfNodes, selectedNodeId])

  const updateSelectedNodeData = (patch) => {
    if (!selectedNodeId) return
    setRfNodes((nds) => nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, ...patch } } : n)))
  }

  const deleteSelectedNode = () => {
    if (!selectedRfNode || selectedRfNode.data?.nodeType === 'TRIGGER') return
    pushUndoSnapshot()
    setRfNodes((nds) => nds.filter((n) => n.id !== selectedNodeId))
    setRfEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId))
    setSelectedNodeId(null)
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        eyebrow="VISUAL JOURNEY ORCHESTRATION (REACT FLOW DAG)"
        title="Marketing Automation Studio"
        subtitle="Build, validate, and publish acyclic event-driven customer journeys with live execution telemetry."
        actions={
          <button type="button" className="button button-secondary" onClick={() => loadData(true)} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spinning' : ''} /> Refresh
          </button>
        }
      />

      {/* Automation KPI Strip */}
      <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <MetricCard label="Total Workflows" value={summaryStats.total} detail={`${summaryStats.drafts} drafts`} icon={GitBranch} tone="blue" />
        <MetricCard label="Published Active" value={summaryStats.active} detail="Listening for live events" icon={Play} tone="green" />
        <MetricCard label="Paused / Stopped" value={summaryStats.paused} detail="Inactive workflows" icon={Pause} tone="amber" />
        <MetricCard label="Total Enrolled" value={summaryStats.enrolled} detail="Lifetime workflow runs" icon={Users} tone="violet" />
      </div>

      <div className="panel" style={{ padding: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16, alignItems: 'start' }}>
        <aside style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form onSubmit={handleCreateBlank} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input placeholder="New workflow name..." value={name} onChange={(e) => setName(e.target.value)} style={{ padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }} required />
            <select value={triggerType} onChange={(e) => setTriggerType(e.target.value)} style={{ padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12.5 }}>
              <option value="CONTACT_CREATED">Trigger: Contact Created</option>
              <option value="CONTACT_IMPORTED">Trigger: Contact Imported</option>
              <option value="EMAIL_CLICKED">Trigger: Email Clicked</option>
              <option value="EMAIL_REPLIED">Trigger: Email Replied</option>
              <option value="CONVERSION">Trigger: Conversion</option>
              <option value="FORM_SUBMITTED">Trigger: Form Submitted</option>
              <option value="CHATBOT_INQUIRY">Trigger: Chatbot Inquiry</option>
              <option value="MANUAL">Trigger: Manual Enrollment</option>
            </select>
            <button type="submit" className="button button-primary" style={{ fontSize: 12.5 }}>
              <Plus size={14} /> Create Draft Workflow
            </button>
          </form>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 6 }}>SAVED WORKFLOWS ({workflows.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 250, overflowY: 'auto' }}>
              {workflows.map((w) => (
                <div
                  key={w._id}
                  onClick={() => selectWorkflow(w)}
                  style={{
                    padding: 9,
                    borderRadius: 8,
                    border: selectedId === w._id ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                    background: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>{w.name}</div>
                  <div style={{ fontSize: 11, color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <StatusBadge status={w.status} />
                    <span>v{w.version || 1} · {w.enrolledCount || 0} enrolled</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 6 }}>STARTER TEMPLATES</div>
            {templates.map((t, idx) => (
              <button
                key={idx}
                type="button"
                className="button button-secondary"
                style={{ width: '100%', textAlign: 'left', fontSize: 11.5, marginBottom: 5, justifyContent: 'flex-start' }}
                onClick={() => handleCreateFromTemplate(t)}
              >
                <Sparkles size={13} /> Use: {t.name}
              </button>
            ))}
          </div>
        </aside>

        <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, background: '#fff', minHeight: 540 }}>
          {!selectedWf ? (
            <div style={{ padding: 60, textAlign: 'center', color: '#64748b' }}>
              <Zap size={32} />
              <p style={{ marginTop: 10, fontSize: 13.5 }}>Select a workflow on the left or create one from a starter template to open the visual React Flow canvas.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    value={wfTitleEdit}
                    onChange={(e) => setWfTitleEdit(e.target.value)}
                    style={{ fontWeight: 700, fontSize: 15, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                  />
                  <span className="badge badge-neutral">v{selectedWf.version || 1} • {selectedWf.status}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="button button-secondary" style={{ fontSize: 12 }} disabled={undoStack.length === 0} onClick={handleUndo}>
                    <RotateCcw size={13} /> Undo
                  </button>
                  <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={handleAutoLayout}>
                    Auto Layout
                  </button>
                  <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={() => fitView({ padding: 0.2 })}>
                    Fit View
                  </button>
                  <button type="button" className="button button-secondary" style={{ fontSize: 12 }} disabled={saving} onClick={() => handleSaveSelected()}>
                    <Save size={13} /> {saving ? 'Saving…' : 'Save Draft'}
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    style={{ fontSize: 12 }}
                    disabled={saving}
                    onClick={() => handleSaveSelected(selectedWf.status === 'PUBLISHED' ? 'PAUSED' : 'PUBLISHED')}
                  >
                    {selectedWf.status === 'PUBLISHED' ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Publish</>}
                  </button>
                  {selectedWf.status !== 'STOPPED' && (
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ fontSize: 12 }}
                      onClick={() => handleSaveSelected('STOPPED')}
                    >
                      <Square size={12} /> Stop
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: 12 }}
                    onClick={async () => { await apiClient.post(`/automation/${selectedWf._id}/clone`); await loadData(true); notify?.('Workflow cloned.') }}
                  >
                    <Copy size={13} /> Clone
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    style={{ color: '#dc2626' }}
                    title="Delete workflow"
                    onClick={async () => { await apiClient.delete(`/automation/${selectedWf._id}`); setSelectedId(null); await loadData(false) }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {canvasError && (
                <div style={{ padding: '8px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertCircle size={15} /> {canvasError}
                </div>
              )}

              {/* Drag-and-drop & searchable node palette */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 8, background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                <SearchInput value={paletteSearch} onChange={setPaletteSearch} placeholder="Filter nodes..." />
                {filteredPalette.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('application/reactflow-nodetype', item.type); e.dataTransfer.effectAllowed = 'move' }}
                    onClick={() => appendNodeToCanvas(item.type)}
                    className="button button-secondary"
                    style={{ fontSize: 11.5, padding: '4px 9px', borderColor: item.color, color: item.color, background: item.bg }}
                  >
                    + {item.label}
                  </button>
                ))}
              </div>

              {/* React Flow Canvas + Node Inspector */}
              <div style={{ display: 'grid', gridTemplateColumns: selectedRfNode ? '1fr 270px' : '1fr', gap: 12 }}>
                <div
                  ref={reactFlowWrapper}
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                  onDrop={onDrop}
                  style={{ height: 470, border: '1px solid #cbd5e1', borderRadius: 10, overflow: 'hidden', background: '#f8fafc' }}
                >
                  <ReactFlow
                    nodes={rfNodes}
                    edges={rfEdges}
                    nodeTypes={nodeTypes}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onConnect={onConnect}
                    onNodeClick={(_, node) => setSelectedNodeId(node.id)}
                    onPaneClick={() => setSelectedNodeId(null)}
                    deleteKeyCode={['Backspace', 'Delete']}
                    fitView
                  >
                    <Background gap={18} size={1} color="#cbd5e1" />
                    <Controls />
                    <MiniMap nodeStrokeWidth={3} zoomable pannable />
                  </ReactFlow>
                </div>

                {selectedRfNode && (
                  <aside style={{ border: '1px solid #cbd5e1', borderRadius: 10, padding: 12, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5 }}>Node Inspector</strong>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>{selectedRfNode.data?.nodeType}</span>
                    </div>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>
                      Label
                      <input
                        value={selectedRfNode.data?.label || ''}
                        onChange={(e) => updateSelectedNodeData({ label: e.target.value })}
                        style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                      />
                    </label>

                    {selectedRfNode.data?.nodeType === 'SEND_EMAIL' && (
                      <>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Email Subject
                          <input
                            value={selectedRfNode.data?.config?.subject || ''}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, subject: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          HTML Body
                          <textarea
                            rows={4}
                            value={selectedRfNode.data?.config?.htmlMessage || ''}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, htmlMessage: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11.5 }}
                          />
                        </label>
                      </>
                    )}

                    {selectedRfNode.data?.nodeType === 'WAIT' && (
                      <label style={{ fontSize: 12, fontWeight: 600 }}>
                        Wait Duration (Minutes)
                        <input
                          type="number"
                          min={1}
                          value={selectedRfNode.data?.config?.minutes || 60}
                          onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, minutes: Number(e.target.value) || 1 } })}
                          style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                      </label>
                    )}

                    {['ADD_TAG', 'REMOVE_TAG'].includes(selectedRfNode.data?.nodeType) && (
                      <label style={{ fontSize: 12, fontWeight: 600 }}>
                        Tag Name
                        <input
                          value={selectedRfNode.data?.config?.tag || ''}
                          onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, tag: e.target.value } })}
                          style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                      </label>
                    )}

                    {selectedRfNode.data?.nodeType === 'UPDATE_FIELD' && (
                      <>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Contact Field
                          <select
                            value={selectedRfNode.data?.config?.field || 'lifecycleStage'}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, field: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          >
                            <option value="lifecycleStage">lifecycleStage</option>
                            <option value="industry">industry</option>
                            <option value="city">city</option>
                            <option value="country">country</option>
                          </select>
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          New Value
                          <input
                            value={selectedRfNode.data?.config?.value || ''}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, value: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        </label>
                      </>
                    )}

                    {selectedRfNode.data?.nodeType === 'IF_ELSE' && (
                      <>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Field
                          <select
                            value={selectedRfNode.data?.config?.field || 'leadScore'}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, field: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          >
                            <option value="leadScore">leadScore</option>
                            <option value="lifecycleStage">lifecycleStage</option>
                            <option value="tags">tags</option>
                            <option value="industry">industry</option>
                            <option value="country">country</option>
                          </select>
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Operator
                          <select
                            value={selectedRfNode.data?.config?.operator || 'gte'}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, operator: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          >
                            <option value="gte">Greater or Equal (&gt;=)</option>
                            <option value="lte">Less or Equal (&lt;=)</option>
                            <option value="equals">Equals</option>
                            <option value="contains">Contains</option>
                          </select>
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Compare Value
                          <input
                            value={selectedRfNode.data?.config?.value ?? ''}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, value: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        </label>
                      </>
                    )}

                    {selectedRfNode.data?.nodeType === 'CREATE_CRM_LEAD' && (
                      <>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Lead Title Prefix
                          <input
                            value={selectedRfNode.data?.config?.titlePrefix || ''}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, titlePrefix: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          />
                        </label>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>
                          Stage
                          <select
                            value={selectedRfNode.data?.config?.stage || 'QUALIFIED'}
                            onChange={(e) => updateSelectedNodeData({ config: { ...selectedRfNode.data.config, stage: e.target.value } })}
                            style={{ width: '100%', marginTop: 3, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                          >
                            <option value="NEW">NEW</option>
                            <option value="CONTACTED">CONTACTED</option>
                            <option value="QUALIFIED">QUALIFIED</option>
                          </select>
                        </label>
                      </>
                    )}

                    {selectedRfNode.data?.nodeType !== 'TRIGGER' && (
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ color: '#dc2626', borderColor: '#fca5a5', fontSize: 12, marginTop: 6 }}
                        onClick={deleteSelectedNode}
                      >
                        <Trash2 size={13} /> Delete Selected Node
                      </button>
                    )}
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      Tip: Drag handles to connect nodes, or select a wire &amp; press Backspace/Delete to remove it.
                    </div>
                  </aside>
                )}
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={14} color="#16a34a" /> Recent Enrollments &amp; Runs ({executions.length})
                </div>
                {executions.slice(0, 10).map((ex) => (
                  <div key={ex._id} style={{ fontSize: 11.5, padding: '6px 10px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{ex.contactId?.name || ex.contactId?.email || ex.contactId}</span>
                    <span><strong>{ex.status}</strong> ({ex.stepsExecuted} steps)</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </section>
  )
}

export default function AutomationBuilderPage(props) {
  return (
    <ReactFlowProvider>
      <AutomationBuilderInner {...props} />
    </ReactFlowProvider>
  )
}
