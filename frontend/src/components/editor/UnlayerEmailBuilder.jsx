import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import EmailEditor from 'react-email-editor'
import { Bot, MessageSquare, Sparkles } from 'lucide-react'
import apiClient from '../../api/client'
import './UnlayerEmailBuilder.css'

/**
 * Generates a unique block/row ID compatible with Unlayer design schema
 */
function makeId(prefix = 'gita') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Builds a native Unlayer Button content block pre-wired to the Gitakshmi Tracked Chatbot
 */
function createNativeChatbotButtonContent({
  text = 'Chat With AI Assistant',
  buttonColor = '#2563eb',
  textColor = '#ffffff',
  borderRadius = '8px',
  padding = '12px 28px',
  templateName = '{{templateName}}',
} = {}) {
  const safeTmpl = (!templateName || templateName === '{{templateName}}')
    ? '{{templateName}}'
    : encodeURIComponent(templateName.trim())

  const trackedUrl = `{{appUrl}}/chat?tmpl=${safeTmpl}&name={{name}}&email={{email}}&company={{company}}&group={{group}}`

  return {
    id: makeId('btn'),
    type: 'button',
    values: {
      containerPadding: '12px 10px',
      anchor: '',
      displayCondition: null,
      text: `<span style="font-size: 15px; line-height: 18px;">${text}</span>`,
      href: {
        name: 'web',
        values: {
          href: trackedUrl,
          target: '_blank',
        },
      },
      buttonColors: {
        color: textColor,
        backgroundColor: buttonColor,
        hoverColor: textColor,
        hoverBackgroundColor: '#1d4ed8',
      },
      size: {
        autoWidth: true,
        width: '60%',
      },
      fontFamily: {
        label: 'Arial',
        value: 'arial,helvetica,sans-serif',
      },
      fontWeight: 700,
      fontSize: '15px',
      padding,
      borderRadius,
      textAlign: 'center',
      lineHeight: '120%',
    },
  }
}

/**
 * Builds a native Unlayer Row (either clean Chatbot Button or Full Chatbot Widget Card)
 */
function buildChatbotRow(variant = 'button', templateName = '') {
  const effectiveTmpl = templateName && templateName.trim() ? templateName.trim() : '{{templateName}}'

  if (variant === 'card') {
    return {
      id: makeId('row'),
      cells: [1],
      columns: [
        {
          id: makeId('col'),
          contents: [
            {
              id: makeId('txt'),
              type: 'text',
              values: {
                containerPadding: '18px 20px 4px',
                anchor: '',
                textAlign: 'center',
                lineHeight: '140%',
                text: `<p style="font-size: 11px; line-height: 140%; text-align: center; margin: 0 0 6px 0;"><span style="color: #2563eb; font-weight: 700; letter-spacing: 1px;">INTERACTIVE CHAT WIDGET</span></p><p style="font-size: 14px; line-height: 150%; text-align: center; margin: 0;"><span style="color: #334155;">Tap below to connect directly with our AI Lead Assistant &amp; claim this offer in 1 click.</span></p>`,
              },
            },
            createNativeChatbotButtonContent({
              text: '💬 Chat With AI Assistant',
              templateName: effectiveTmpl,
            }),
          ],
          values: {
            backgroundColor: '#eff6ff',
            padding: '4px 10px 10px',
            border: {
              borderTopWidth: '1px',
              borderTopStyle: 'solid',
              borderTopColor: '#bfdbfe',
              borderLeftWidth: '1px',
              borderLeftStyle: 'solid',
              borderLeftColor: '#bfdbfe',
              borderRightWidth: '1px',
              borderRightStyle: 'solid',
              borderRightColor: '#bfdbfe',
              borderBottomWidth: '1px',
              borderBottomStyle: 'solid',
              borderBottomColor: '#bfdbfe',
            },
            borderRadius: '12px',
          },
        },
      ],
      values: {
        displayCondition: null,
        columns: false,
        backgroundColor: '',
        padding: '12px 16px',
        anchor: '',
      },
    }
  }

  return {
    id: makeId('row'),
    cells: [1],
    columns: [
      {
        id: makeId('col'),
        contents: [
          createNativeChatbotButtonContent({
            text: '💬 Open Chatbot & Claim Offer',
            templateName: effectiveTmpl,
          }),
        ],
        values: {
          backgroundColor: '',
          padding: '0px',
          border: {},
          borderRadius: '0px',
        },
      },
    ],
    values: {
      displayCondition: null,
      columns: false,
      backgroundColor: '',
      padding: '8px 0px',
      anchor: '',
    },
  }
}

const UnlayerEmailBuilder = forwardRef(function UnlayerEmailBuilder(
  {
    initialDesign = null,
    templateName = '',
    minHeight = '650px',
    onReady,
    notify,
  },
  ref
) {
  const emailEditorRef = useRef(null)
  const [editorLoaded, setEditorLoaded] = useState(false)

  // Insert native Chatbot Button / Card block into active Unlayer design
  const insertChatbotBlock = (variant = 'button') => {
    const editor = emailEditorRef.current?.editor
    if (!editor) {
      if (notify) notify('Email builder is still loading, please wait a moment.')
      return
    }

    editor.saveDesign((currentDesign) => {
      const baseDesign = currentDesign && currentDesign.body
        ? JSON.parse(JSON.stringify(currentDesign))
        : {
            schemaVersion: 16,
            counters: { u_row: 0, u_column: 0, u_content_button: 0, u_content_text: 0 },
            body: {
              id: makeId('body'),
              rows: [],
              values: {
                backgroundColor: '#f8fafc',
                contentWidth: '600px',
                fontFamily: { label: 'Arial', value: 'arial,helvetica,sans-serif' },
                textColor: '#0f172a',
              },
            },
          }

      const existingRows = Array.isArray(baseDesign.body?.rows) ? baseDesign.body.rows : []
      // Remove totally empty placeholder row if user hasn't dropped anything yet
      const nonEmptyRows = existingRows.filter(
        (r) => Array.isArray(r.columns) && r.columns.some((c) => Array.isArray(c.contents) && c.contents.length > 0)
      )

      const newRow = buildChatbotRow(variant, templateName)
      baseDesign.body.rows = [...nonEmptyRows, newRow]

      try {
        editor.loadDesign(baseDesign)
        if (notify) {
          notify(
            variant === 'card'
              ? 'Chatbot Widget Card added! Click it in the canvas to customize or drag.'
              : 'Chatbot Button block added! Click it in the canvas to customize or drag.'
          )
        }
      } catch (err) {
        console.warn('Could not insert Chatbot block into Unlayer design:', err)
      }
    })
  }

  // Expose imperative methods to parent (TemplatesPage or Campaign wizard)
  useImperativeHandle(ref, () => ({
    exportData: () => {
      return new Promise((resolve, reject) => {
        if (!emailEditorRef.current?.editor) {
          return reject(new Error('Email builder is not ready.'))
        }
        emailEditorRef.current.editor.exportHtml((data) => {
          const { design, html } = data
          resolve({ designJson: design, htmlContent: html })
        })
      })
    },
    loadDesign: (designJson) => {
      if (emailEditorRef.current?.editor && designJson) {
        try {
          emailEditorRef.current.editor.loadDesign(designJson)
        } catch (e) {
          console.warn('Failed to load designJson into Unlayer:', e)
        }
      }
    },
    insertChatbotBlock,
  }))

  const handleEditorReady = () => {
    if (!emailEditorRef.current?.editor) return
    setEditorLoaded(true)

    // 1. Register custom local Multer image upload callback
    emailEditorRef.current.editor.registerCallback('image', async (file, done) => {
      const formData = new FormData()
      formData.append('image', file.attachments[0])

      try {
        const res = await apiClient.post('/email-templates/upload-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        done({ progress: 100, url: res.data.url })
        if (notify) notify('Image uploaded successfully to server!')
      } catch (err) {
        console.error('Failed to upload image to campaign server:', err)
        done({ progress: 0 })
        alert(err.response?.data?.message || 'Failed to upload image. Please try again.')
      }
    })

    // 2. Load initial design if available
    if (initialDesign) {
      try {
        emailEditorRef.current.editor.loadDesign(initialDesign)
      } catch (e) {
        console.warn('Could not load initial design into Unlayer:', e)
      }
    }

    if (onReady) onReady(emailEditorRef.current.editor)
  }

  const editorOptions = useMemo(() => ({
    appearance: {
      theme: 'modern_light',
      panels: {
        tools: {
          dock: 'right',
        },
      },
    },
    customCSS: [
      `
        /* Disable hover transform, wobble, shaking, and horizontal displacement on all tool tiles */
        .blockbuilder-tool,
        .blockbuilder-tool:hover,
        .blockbuilder-tool *,
        .blockbuilder-tools-panel [class*="tool"],
        .blockbuilder-tools-panel [class*="tool"]:hover,
        .blockbuilder-tools-panel button,
        .blockbuilder-tools-panel button:hover,
        [class*="tool-item"],
        [class*="tool-item"]:hover,
        [class*="tool_item"],
        [class*="tool_item"]:hover,
        [class*="blockbuilder-tool"],
        [class*="blockbuilder-tool"]:hover,
        [data-tool],
        [data-tool]:hover,
        .tool,
        .tool:hover {
          transform: none !important;
          -webkit-transform: none !important;
          transition: none !important;
          animation: none !important;
          margin-left: 0 !important;
          margin-right: 0 !important;
        }

        /* Prevent horizontal scrollbars or reflow vibration in tools panel */
        .blockbuilder-tools-panel,
        .blockbuilder-sidebar,
        [class*="tools-panel"],
        [class*="sidebar"],
        [class*="panel-content"] {
          overflow-x: hidden !important;
          max-width: 100% !important;
        }
      `,
    ],
    features: {
      imageEditor: true,
    },
    mergeTags: {
      name: { name: 'Recipient Name', value: '{{name}}' },
      email: { name: 'Recipient Email', value: '{{email}}' },
      phone: { name: 'Phone Number', value: '{{phone}}' },
      company: { name: 'Company Name', value: '{{company}}' },
      group: { name: 'Contact Group', value: '{{group}}' },
      course: { name: 'Course / Service', value: '{{course}}' },
    },
  }), [])

  return (
    <div className="unlayer-builder-container" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Custom Gitakshmi Interactive Widget Blocks Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: '10px 14px',
          background: 'linear-gradient(90deg, #eff6ff 0%, #f8fafc 100%)',
          borderBottom: '1px solid #dbeafe',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#1e3a8a' }}>
          <Sparkles size={14} color="#2563eb" />
          <span>Interactive Widget Blocks:</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={!editorLoaded}
            onClick={() => insertChatbotBlock('button')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #93c5fd',
              background: '#ffffff',
              color: '#1d4ed8',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: editorLoaded ? 'pointer' : 'not-allowed',
              boxShadow: '0 1px 3px rgba(37, 99, 235, 0.08)',
            }}
            title="Insert a tracked Chatbot CTA Button block directly into the email canvas"
          >
            <MessageSquare size={14} />
            <span>+ Chatbot Button</span>
          </button>

          <button
            type="button"
            disabled={!editorLoaded}
            onClick={() => insertChatbotBlock('card')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #2563eb',
              background: '#2563eb',
              color: '#ffffff',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: editorLoaded ? 'pointer' : 'not-allowed',
              boxShadow: '0 2px 6px rgba(37, 99, 235, 0.2)',
            }}
            title="Insert a styled Interactive Chatbot Card + Tracked Button block into the email canvas"
          >
            <Bot size={14} />
            <span>+ Chat Widget Card</span>
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight }}>
        <EmailEditor
          ref={emailEditorRef}
          onReady={handleEditorReady}
          minHeight={minHeight}
          style={{ width: '100%', height: '100%', minHeight }}
          options={editorOptions}
        />
      </div>
    </div>
  )
})

export default UnlayerEmailBuilder
