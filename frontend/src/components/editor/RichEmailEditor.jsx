import { useEffect, useRef, useState } from 'react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Check,
  ChevronDown, Code, ExternalLink, Eye, Image, Italic, Link2, List,
  ListOrdered, MessageSquare, Minus, MousePointerClick, Palette, Redo, Smartphone,
  Strikethrough, Table, Type, Underline, Undo
} from 'lucide-react'
import './RichEmailEditor.css'

const PRESET_COLORS = [
  '#000000', '#1e293b', '#475569', '#94a3b8',
  '#2563eb', '#1d4ed8', '#0284c7', '#0d9488',
  '#16a34a', '#059669', '#d97706', '#ea580c',
  '#dc2626', '#e11d48', '#9333ea', '#7c3aed'
]

const PRESET_HIGHLIGHTS = [
  'transparent', '#fef08a', '#bbf7d0', '#bfdbfe',
  '#fed7aa', '#fbcfe8', '#ddd6fe', '#e2e8f0'
]

export default function RichEmailEditor({
  value = '',
  onChange,
  placeholder = 'Write your email content here…',
  variables = ['name', 'email', 'phone', 'company', 'course'],
  minHeight = '240px',
}) {
  const [mode, setMode] = useState('visual') // 'visual' | 'code' | 'preview'
  const [previewDevice, setPreviewDevice] = useState('desktop') // 'desktop' | 'mobile'

  // Dropdown & Popover Menus
  const [showStyleMenu, setShowStyleMenu] = useState(false)
  const [showSizeMenu, setShowSizeMenu] = useState(false)
  const [showColorMenu, setShowColorMenu] = useState(false)
  const [showBgMenu, setShowBgMenu] = useState(false)
  const [activeModal, setActiveModal] = useState(null) // 'link' | 'image' | 'button' | 'table' | null

  // Active Style Tracking
  const [textColor, setTextColor] = useState('#1e293b')
  const [bgColor, setBgColor] = useState('transparent')
  const [currentStyle, setCurrentStyle] = useState('Normal')
  const [currentSize, setCurrentSize] = useState('Size')
  const [isBold, setIsBold] = useState(false)
  const [isItalic, setIsItalic] = useState(false)
  const [isUnderline, setIsUnderline] = useState(false)
  const [isStrike, setIsStrike] = useState(false)

  // Modal Input States
  const [linkUrl, setLinkUrl] = useState('')
  const [linkText, setLinkText] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [imageAlt, setImageAlt] = useState('')
  const [btnText, setBtnText] = useState('Claim Your Offer')
  const [btnUrl, setBtnUrl] = useState('https://')
  const [btnBgColor, setBtnBgColor] = useState('#2563eb')
  const [btnTextColor, setBtnTextColor] = useState('#ffffff')
  const [tableRows, setTableRows] = useState(2)
  const [tableCols, setTableCols] = useState(2)

  const visualRef = useRef(null)
  const savedSelectionRef = useRef(null)

  // Keep visual canvas in sync with incoming value
  useEffect(() => {
    if (visualRef.current && mode === 'visual') {
      if (visualRef.current.innerHTML !== value) {
        visualRef.current.innerHTML = value || ''
      }
    }
  }, [value, mode])

  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (!e.target.closest('.editor-dropdown-wrapper')) {
        setShowStyleMenu(false)
        setShowSizeMenu(false)
        setShowColorMenu(false)
        setShowBgMenu(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  // Save selection whenever cursor moves
  const saveSelection = () => {
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && visualRef.current) {
      const range = sel.getRangeAt(0)
      if (visualRef.current.contains(range.commonAncestorContainer)) {
        savedSelectionRef.current = range.cloneRange()
      }
    }
    updateActiveFormattingStates()
  }

  // Restore saved selection
  const restoreSelection = () => {
    if (savedSelectionRef.current && window.getSelection) {
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(savedSelectionRef.current)
    }
  }

  // Detect active formatting states (bold, italic, etc.)
  const updateActiveFormattingStates = () => {
    if (mode !== 'visual') return
    try {
      setIsBold(document.queryCommandState('bold'))
      setIsItalic(document.queryCommandState('italic'))
      setIsUnderline(document.queryCommandState('underline'))
      setIsStrike(document.queryCommandState('strikeThrough'))
    } catch (e) {}
  }

  // Core formatting executor
  const execCmd = (cmd, arg = null) => {
    if (mode !== 'visual') return
    restoreSelection()
    visualRef.current?.focus()
    document.execCommand(cmd, false, arg)
    handleVisualInput()
    saveSelection()
  }

  // Handle visual input changes
  const handleVisualInput = () => {
    if (visualRef.current && onChange) {
      onChange(visualRef.current.innerHTML)
    }
  }

  // Apply Heading / Block Style
  const applyBlockStyle = (tag, label) => {
    restoreSelection()
    visualRef.current?.focus()
    if (tag === 'p') {
      document.execCommand('formatBlock', false, '<p>')
    } else {
      let ok = false
      try {
        ok = document.execCommand('formatBlock', false, tag)
      } catch (e) {}
      if (!ok) {
        try {
          document.execCommand('formatBlock', false, `<${tag}>`)
        } catch (e) {}
      }
    }
    setCurrentStyle(label)
    setShowStyleMenu(false)
    handleVisualInput()
    saveSelection()
  }

  // Apply Font Size
  const applyFontSize = (sizePx, sizeLevel, label) => {
    restoreSelection()
    visualRef.current?.focus()
    document.execCommand('fontSize', false, sizeLevel)
    if (visualRef.current) {
      const fontTags = visualRef.current.querySelectorAll('font[size]')
      fontTags.forEach((font) => {
        const span = document.createElement('span')
        span.style.fontSize = sizePx
        span.innerHTML = font.innerHTML
        font.parentNode.replaceChild(span, font)
      })
    }
    setCurrentSize(label)
    setShowSizeMenu(false)
    handleVisualInput()
    saveSelection()
  }

  // Apply Text Color
  const applyTextColor = (color) => {
    restoreSelection()
    visualRef.current?.focus()
    document.execCommand('foreColor', false, color)
    setTextColor(color)
    setShowColorMenu(false)
    handleVisualInput()
    saveSelection()
  }

  // Apply Background Highlight
  const applyHighlightColor = (color) => {
    restoreSelection()
    visualRef.current?.focus()
    if (color === 'transparent') {
      document.execCommand('removeFormat', false, null)
    } else {
      if (!document.execCommand('hiliteColor', false, color)) {
        document.execCommand('backColor', false, color)
      }
    }
    setBgColor(color)
    setShowBgMenu(false)
    handleVisualInput()
    saveSelection()
  }

  // Insert HTML snippet safely at cursor or append
  const insertHtmlAtCursor = (html) => {
    if (mode === 'code') {
      const codeArea = document.getElementById('rich-editor-code-area')
      if (codeArea) {
        const start = codeArea.selectionStart ?? codeArea.value.length
        const end = codeArea.selectionEnd ?? codeArea.value.length
        const text = codeArea.value
        const newText = text.substring(0, start) + html + text.substring(end)
        onChange?.(newText)
      }
      return
    }

    visualRef.current?.focus()
    restoreSelection()

    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && visualRef.current && visualRef.current.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0)
      range.deleteContents()
      const tempDiv = document.createElement('div')
      tempDiv.innerHTML = html
      const frag = document.createDocumentFragment()
      let node
      let lastNode
      while ((node = tempDiv.firstChild)) {
        lastNode = frag.appendChild(node)
      }
      range.insertNode(frag)
      if (lastNode) {
        range.setStartAfter(lastNode)
        range.collapse(true)
        sel.removeAllRanges()
        sel.addRange(range)
      }
    } else if (visualRef.current) {
      visualRef.current.innerHTML += html
    }

    handleVisualInput()
    saveSelection()
  }

  // Insert Variable Token
  const insertVariable = (varName) => {
    const token = `{{${varName}}}`
    insertHtmlAtCursor(`&nbsp;<span class="email-token-badge" style="background:#e0f2fe;color:#0369a1;padding:2px 6px;border-radius:4px;font-family:monospace;font-size:12px;font-weight:600;">${token}</span>&nbsp;`)
  }

  // Submit Link Modal
  const submitInsertLink = (e) => {
    e.preventDefault()
    if (!linkUrl) return
    const text = linkText.trim() || linkUrl
    insertHtmlAtCursor(`<a href="${linkUrl}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;font-weight:600;">${text}</a>`)
    setLinkUrl('')
    setLinkText('')
    setActiveModal(null)
  }

  // Submit Image Modal
  const submitInsertImage = (e) => {
    e.preventDefault()
    if (!imageUrl) return
    insertHtmlAtCursor(`<p style="text-align:center;margin:16px 0;"><img src="${imageUrl}" alt="${imageAlt || 'Image'}" style="max-width:100%;height:auto;border-radius:8px;display:inline-block;" /></p>`)
    setImageUrl('')
    setImageAlt('')
    setActiveModal(null)
  }

  // Submit CTA Button Modal
  const submitInsertButton = (e) => {
    e.preventDefault()
    const text = btnText.trim() || 'Click Here'
    const url = btnUrl.trim() || '#'
    const buttonHtml = `
      <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="margin:18px 0;width:auto;">
        <tr>
          <td align="center" style="border-radius:6px;background-color:${btnBgColor};">
            <a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size:15px;font-family:Helvetica,Arial,sans-serif;font-weight:bold;color:${btnTextColor};text-decoration:none;border-radius:6px;padding:12px 24px;border:1px solid ${btnBgColor};display:inline-block;letter-spacing:0.3px;">
              ${text}
            </a>
          </td>
        </tr>
      </table>
    `
    insertHtmlAtCursor(buttonHtml)
    setActiveModal(null)
  }

  // Insert Tracked Gitakshmi Chatbot Widget CTA Block
  const insertChatbotButtonBlock = () => {
    const chatbotHtml = `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:16px 0;">
        <tr>
          <td align="center" style="padding:6px 10px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:520px;background:#eff6ff;border:1.5px solid #bfdbfe;border-radius:14px;">
              <tr>
                <td align="center" style="padding:20px 22px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                  <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#2563eb;margin-bottom:6px;">Interactive Chat Widget</div>
                  <div style="font-size:13.5px;color:#334155;line-height:1.5;margin-bottom:14px;">Tap below to connect with our virtual assistant &amp; claim this offer.</div>
                  <a href="{{appUrl}}/chat?tmpl={{templateName}}&name={{name}}&email={{email}}&company={{company}}&group={{group}}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#2563eb;color:#ffffff !important;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;box-shadow:0 4px 14px rgba(37,99,235,0.28);">Chat With AI Assistant</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `
    insertHtmlAtCursor(chatbotHtml)
  }

  // Submit Table Modal
  const submitInsertTable = (e) => {
    e.preventDefault()
    let tableHtml = `<table border="1" cellpadding="8" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin:16px 0;font-size:14px;"><tbody>`
    for (let r = 0; r < tableRows; r++) {
      tableHtml += '<tr>'
      for (let c = 0; c < tableCols; c++) {
        if (r === 0) {
          tableHtml += `<th style="background:#f8fafc;border:1px solid #cbd5e1;padding:8px 12px;text-align:left;font-weight:bold;">Header ${c + 1}</th>`
        } else {
          tableHtml += `<td style="border:1px solid #cbd5e1;padding:8px 12px;">Cell ${r + 1},${c + 1}</td>`
        }
      }
      tableHtml += '</tr>'
    }
    tableHtml += `</tbody></table>`
    insertHtmlAtCursor(tableHtml)
    setActiveModal(null)
  }

  return (
    <div className="rich-email-editor-wrapper">
      {/* Top Header Mode Tabs & Variable Pills */}
      <div className="editor-top-bar">
        <div className="mode-toggle-group">
          <button
            type="button"
            className={`mode-btn ${mode === 'visual' ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMode('visual')}
          >
            <Type size={14} />
            <span>Visual Editor</span>
          </button>
          <button
            type="button"
            className={`mode-btn ${mode === 'code' ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMode('code')}
          >
            <Code size={14} />
            <span>HTML Code</span>
          </button>
          <button
            type="button"
            className={`mode-btn ${mode === 'preview' ? 'active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMode('preview')}
          >
            <Eye size={14} />
            <span>Live Preview</span>
          </button>
        </div>

        {/* Dynamic Variable Insertion Pills */}
        <div className="editor-variables-container">
          <span className="var-label">INSERT TOKEN:</span>
          {variables.map((v) => (
            <button
              key={v}
              type="button"
              className="editor-var-pill"
              onMouseDown={(e) => {
                e.preventDefault()
                insertVariable(v)
              }}
              title={`Insert {{${v}}} at cursor`}
            >
              + {`{{${v}}}`}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Mode Formatting Toolbar */}
      {mode === 'visual' && (
        <div className="editor-toolbar">
          {/* History */}
          <div className="toolbar-group">
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('undo')
              }}
              title="Undo (Ctrl+Z)"
            >
              <Undo size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('redo')
              }}
              title="Redo (Ctrl+Y)"
            >
              <Redo size={14} />
            </button>
          </div>

          <div className="toolbar-divider" />

          {/* 1. Custom Heading / Style Dropdown */}
          <div className="toolbar-group editor-dropdown-wrapper">
            <button
              type="button"
              className={`tool-btn-dropdown ${showStyleMenu ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setShowStyleMenu(!showStyleMenu)
                setShowSizeMenu(false)
                setShowColorMenu(false)
                setShowBgMenu(false)
              }}
              title="Heading & Text Style"
            >
              <span>{currentStyle}</span>
              <ChevronDown size={12} />
            </button>

            {showStyleMenu && (
              <div className="editor-dropdown-menu">
                <button
                  type="button"
                  className="dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyBlockStyle('p', 'Normal')
                  }}
                >
                  <span>Normal Text</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyBlockStyle('h1', 'Heading 1')
                  }}
                >
                  <strong style={{ fontSize: 16 }}>Heading 1 (Large)</strong>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyBlockStyle('h2', 'Heading 2')
                  }}
                >
                  <strong style={{ fontSize: 14 }}>Heading 2 (Medium)</strong>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyBlockStyle('h3', 'Heading 3')
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Heading 3 (Small)</strong>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyBlockStyle('blockquote', 'Quote')
                  }}
                >
                  <em style={{ color: '#475569' }}>Quote Block</em>
                </button>
              </div>
            )}
          </div>

          {/* 2. Custom Font Size Dropdown */}
          <div className="toolbar-group editor-dropdown-wrapper">
            <button
              type="button"
              className={`tool-btn-dropdown ${showSizeMenu ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setShowSizeMenu(!showSizeMenu)
                setShowStyleMenu(false)
                setShowColorMenu(false)
                setShowBgMenu(false)
              }}
              title="Font Size"
            >
              <span>{currentSize}</span>
              <ChevronDown size={12} />
            </button>

            {showSizeMenu && (
              <div className="editor-dropdown-menu" style={{ width: 140 }}>
                {[
                  { label: 'Small (13px)', size: '13px', level: 2 },
                  { label: 'Normal (15px)', size: '15px', level: 3 },
                  { label: 'Medium (18px)', size: '18px', level: 4 },
                  { label: 'Large (24px)', size: '24px', level: 5 },
                  { label: 'Huge (32px)', size: '32px', level: 6 },
                ].map((s) => (
                  <button
                    key={s.size}
                    type="button"
                    className="dropdown-item"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      applyFontSize(s.size, s.level, s.size)
                    }}
                  >
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="toolbar-divider" />

          {/* Inline Text Styles: B, I, U, S */}
          <div className="toolbar-group">
            <button
              type="button"
              className={`tool-btn ${isBold ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('bold')
              }}
              title="Bold (Ctrl+B)"
            >
              <Bold size={14} />
            </button>
            <button
              type="button"
              className={`tool-btn ${isItalic ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('italic')
              }}
              title="Italic (Ctrl+I)"
            >
              <Italic size={14} />
            </button>
            <button
              type="button"
              className={`tool-btn ${isUnderline ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('underline')
              }}
              title="Underline (Ctrl+U)"
            >
              <Underline size={14} />
            </button>
            <button
              type="button"
              className={`tool-btn ${isStrike ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('strikeThrough')
              }}
              title="Strikethrough"
            >
              <Strikethrough size={14} />
            </button>
          </div>

          <div className="toolbar-divider" />

          {/* 3. Text Color Popover */}
          <div className="toolbar-group editor-dropdown-wrapper">
            <button
              type="button"
              className={`tool-btn color-tool-btn ${showColorMenu ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setShowColorMenu(!showColorMenu)
                setShowStyleMenu(false)
                setShowSizeMenu(false)
                setShowBgMenu(false)
              }}
              title="Text Color"
            >
              <span className="color-btn-badge" style={{ backgroundColor: textColor }}>A</span>
            </button>

            {showColorMenu && (
              <div className="color-palette-popover">
                <span className="popover-title">Text Color</span>
                <div className="color-swatch-grid">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="color-swatch-item"
                      style={{ backgroundColor: c }}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        applyTextColor(c)
                      }}
                      title={c}
                    >
                      {textColor === c && <Check size={11} color={c === '#000000' || c === '#1e293b' ? '#fff' : '#000'} />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 4. Highlight / Background Color Popover */}
          <div className="toolbar-group editor-dropdown-wrapper">
            <button
              type="button"
              className={`tool-btn color-tool-btn ${showBgMenu ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setShowBgMenu(!showBgMenu)
                setShowStyleMenu(false)
                setShowSizeMenu(false)
                setShowColorMenu(false)
              }}
              title="Background Highlight"
            >
              <Palette size={14} style={{ color: bgColor !== 'transparent' ? bgColor : '#475569' }} />
            </button>

            {showBgMenu && (
              <div className="color-palette-popover">
                <span className="popover-title">Highlight Color</span>
                <div className="color-swatch-grid">
                  {PRESET_HIGHLIGHTS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="color-swatch-item"
                      style={{ backgroundColor: c, border: c === 'transparent' ? '1px dashed #cbd5e1' : '1px solid #cbd5e1' }}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        applyHighlightColor(c)
                      }}
                      title={c === 'transparent' ? 'No Highlight' : c}
                    >
                      {c === 'transparent' && <span style={{ fontSize: 9 }}>✕</span>}
                      {bgColor === c && c !== 'transparent' && <Check size={11} color="#000" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="toolbar-divider" />

          {/* Alignment */}
          <div className="toolbar-group">
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('justifyLeft')
              }}
              title="Align Left"
            >
              <AlignLeft size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('justifyCenter')
              }}
              title="Align Center"
            >
              <AlignCenter size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('justifyRight')
              }}
              title="Align Right"
            >
              <AlignRight size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('justifyFull')
              }}
              title="Justify"
            >
              <AlignJustify size={14} />
            </button>
          </div>

          <div className="toolbar-divider" />

          {/* Lists & Divider */}
          <div className="toolbar-group">
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('insertUnorderedList')
              }}
              title="Bullet List"
            >
              <List size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('insertOrderedList')
              }}
              title="Numbered List"
            >
              <ListOrdered size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                execCmd('insertHorizontalRule')
              }}
              title="Divider Line"
            >
              <Minus size={14} />
            </button>
          </div>

          <div className="toolbar-divider" />

          {/* Inserts: Link, Image, CTA Button, Table */}
          <div className="toolbar-group">
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setActiveModal('link')
              }}
              title="Insert Hyperlink"
            >
              <Link2 size={14} />
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setActiveModal('image')
              }}
              title="Insert Image"
            >
              <Image size={14} />
            </button>
            <button
              type="button"
              className="tool-btn action-pill-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setActiveModal('button')
              }}
              title="Insert Call-to-Action Button"
            >
              <MousePointerClick size={14} />
              <span>CTA Button</span>
            </button>
            <button
              type="button"
              className="tool-btn action-pill-btn"
              style={{ background: '#eff6ff', borderColor: '#93c5fd', color: '#1d4ed8' }}
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                insertChatbotButtonBlock()
              }}
              title="Insert Interactive Chatbot Button Widget"
            >
              <MessageSquare size={14} />
              <span>Chatbot Button</span>
            </button>
            <button
              type="button"
              className="tool-btn"
              onMouseDown={(e) => {
                e.preventDefault()
                saveSelection()
                setActiveModal('table')
              }}
              title="Insert Table"
            >
              <Table size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Editor Body Area */}
      <div className="editor-main-canvas" style={{ minHeight }}>
        {/* MODE 1: VISUAL WYSIWYG CANVAS */}
        {mode === 'visual' && (
          <div
            ref={visualRef}
            className="visual-editable-surface"
            contentEditable
            suppressContentEditableWarning
            onInput={handleVisualInput}
            onKeyUp={saveSelection}
            onMouseUp={saveSelection}
            data-placeholder={placeholder}
          />
        )}

        {/* MODE 2: RAW HTML CODE VIEW */}
        {mode === 'code' && (
          <div className="code-view-container">
            <textarea
              id="rich-editor-code-area"
              className="code-textarea"
              value={value}
              onChange={(e) => onChange?.(e.target.value)}
              placeholder="<p>Paste or edit clean HTML code here…</p>"
              spellCheck={false}
            />
          </div>
        )}

        {/* MODE 3: LIVE RESPONSIVE PREVIEW */}
        {mode === 'preview' && (
          <div className="preview-container">
            <div className="preview-toolbar">
              <div className="device-switcher">
                <button
                  type="button"
                  className={`device-btn ${previewDevice === 'desktop' ? 'active' : ''}`}
                  onClick={() => setPreviewDevice('desktop')}
                >
                  <ExternalLink size={13} /> Desktop (600px)
                </button>
                <button
                  type="button"
                  className={`device-btn ${previewDevice === 'mobile' ? 'active' : ''}`}
                  onClick={() => setPreviewDevice('mobile')}
                >
                  <Smartphone size={13} /> Mobile (375px)
                </button>
              </div>
              <small style={{ color: '#64748b' }}>
                Live email rendering with mobile & desktop simulation
              </small>
            </div>

            <div className="preview-iframe-wrapper">
              <iframe
                title="Email Template Live Preview"
                className={`preview-iframe device-${previewDevice}`}
                srcDoc={`
                  <!DOCTYPE html>
                  <html>
                    <head>
                      <meta charset="utf-8">
                      <meta name="viewport" content="width=device-width, initial-scale=1.0">
                      <style>
                        body {
                          margin: 0;
                          padding: 20px;
                          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                          color: #1e293b;
                          background-color: #ffffff;
                          line-height: 1.6;
                        }
                        img { max-width: 100%; height: auto; }
                        table { max-width: 100%; }
                        .email-token-badge {
                          background: #e0f2fe;
                          color: #0369a1;
                          padding: 2px 6px;
                          border-radius: 4px;
                          font-family: monospace;
                          font-size: 12px;
                          font-weight: 600;
                        }
                      </style>
                    </head>
                    <body>
                      ${value || '<p style="color:#94a3b8;text-align:center;padding:40px 0;">No content to preview.</p>'}
                    </body>
                  </html>
                `}
              />
            </div>
          </div>
        )}
      </div>

      {/* FOOTER HELPER */}
      <div className="editor-footer-status">
        <span>
          {mode === 'visual' && '💡 Tip: Select any text and click Bold, Heading, or Colors to style it instantly.'}
          {mode === 'code' && '💡 Code Mode: Type raw HTML tags and inline CSS directly.'}
          {mode === 'preview' && '📱 Preview Mode: Verify mobile and desktop responsiveness before sending.'}
        </span>
        <span className="char-count">{(value || '').length} characters</span>
      </div>

      {/* ============================================================== */}
      {/* POPUP MODALS: LINK, IMAGE, CTA BUTTON, TABLE (High Z-Index) */}
      {/* ============================================================== */}

      {/* 1. Insert Link Modal */}
      {activeModal === 'link' && (
        <div className="editor-submodal-overlay" onClick={() => setActiveModal(null)}>
          <div className="editor-submodal-card" onClick={(e) => e.stopPropagation()}>
            <h4><Link2 size={16} /> Insert Hyperlink</h4>
            <form onSubmit={submitInsertLink}>
              <div className="submodal-field">
                <label>Link Destination URL *</label>
                <input
                  type="url"
                  required
                  placeholder="https://yourcompany.com/offer"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="submodal-field">
                <label>Display Text (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. View Offer Details"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                />
              </div>
              <div className="submodal-actions">
                <button type="button" className="btn-secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary">Insert Link</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Insert Image Modal */}
      {activeModal === 'image' && (
        <div className="editor-submodal-overlay" onClick={() => setActiveModal(null)}>
          <div className="editor-submodal-card" onClick={(e) => e.stopPropagation()}>
            <h4><Image size={16} /> Insert Public Image</h4>
            <form onSubmit={submitInsertImage}>
              <div className="submodal-field">
                <label>Image URL (HTTPS) *</label>
                <input
                  type="url"
                  required
                  placeholder="https://images.unsplash.com/photo-..."
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="submodal-field">
                <label>Alt Text / Description</label>
                <input
                  type="text"
                  placeholder="e.g. Company Logo or Header Banner"
                  value={imageAlt}
                  onChange={(e) => setImageAlt(e.target.value)}
                />
              </div>
              <div className="submodal-actions">
                <button type="button" className="btn-secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary">Insert Image</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Insert CTA Button Modal */}
      {activeModal === 'button' && (
        <div className="editor-submodal-overlay" onClick={() => setActiveModal(null)}>
          <div className="editor-submodal-card" onClick={(e) => e.stopPropagation()}>
            <h4><MousePointerClick size={16} /> Insert Call-To-Action (CTA) Button</h4>
            <form onSubmit={submitInsertButton}>
              <div className="submodal-field">
                <label>Button Label *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Claim Your 20% Discount"
                  value={btnText}
                  onChange={(e) => setBtnText(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="submodal-field">
                <label>Destination Web Link *</label>
                <input
                  type="url"
                  required
                  placeholder="https://yourstore.com/promo"
                  value={btnUrl}
                  onChange={(e) => setBtnUrl(e.target.value)}
                />
              </div>
              <div className="submodal-row">
                <div className="submodal-field" style={{ flex: 1 }}>
                  <label>Background Color</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="color"
                      value={btnBgColor}
                      onChange={(e) => setBtnBgColor(e.target.value)}
                      style={{ width: 36, height: 36, padding: 0, border: 'none', cursor: 'pointer', borderRadius: 4 }}
                    />
                    <span style={{ fontSize: 12, fontFamily: 'monospace' }}>{btnBgColor}</span>
                  </div>
                </div>
                <div className="submodal-field" style={{ flex: 1 }}>
                  <label>Text Color</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="color"
                      value={btnTextColor}
                      onChange={(e) => setBtnTextColor(e.target.value)}
                      style={{ width: 36, height: 36, padding: 0, border: 'none', cursor: 'pointer', borderRadius: 4 }}
                    />
                    <span style={{ fontSize: 12, fontFamily: 'monospace' }}>{btnTextColor}</span>
                  </div>
                </div>
              </div>

              {/* Live Button Preview inside Modal */}
              <div style={{ margin: '14px 0', padding: 12, background: '#f8fafc', borderRadius: 6, textAlign: 'center' }}>
                <span style={{ fontSize: 11, color: '#64748b', display: 'block', marginBottom: 6 }}>Live Button Preview:</span>
                <span
                  style={{
                    backgroundColor: btnBgColor,
                    color: btnTextColor,
                    padding: '10px 20px',
                    borderRadius: 6,
                    fontWeight: 'bold',
                    fontSize: 14,
                    display: 'inline-block',
                  }}
                >
                  {btnText || 'Button'}
                </span>
              </div>

              <div className="submodal-actions">
                <button type="button" className="btn-secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary">Insert Button</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Insert Table Modal */}
      {activeModal === 'table' && (
        <div className="editor-submodal-overlay" onClick={() => setActiveModal(null)}>
          <div className="editor-submodal-card" onClick={(e) => e.stopPropagation()}>
            <h4><Table size={16} /> Insert Responsive Table</h4>
            <form onSubmit={submitInsertTable}>
              <div className="submodal-row">
                <div className="submodal-field" style={{ flex: 1 }}>
                  <label>Rows</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={tableRows}
                    onChange={(e) => setTableRows(Math.max(1, parseInt(e.target.value) || 1))}
                  />
                </div>
                <div className="submodal-field" style={{ flex: 1 }}>
                  <label>Columns</label>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={tableCols}
                    onChange={(e) => setTableCols(Math.max(1, parseInt(e.target.value) || 1))}
                  />
                </div>
              </div>
              <div className="submodal-actions">
                <button type="button" className="btn-secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="btn-primary">Insert Table</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
