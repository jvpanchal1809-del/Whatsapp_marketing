# G-AXIS Campaigns — Design System Guide

## 1. Visual Identity & Semantic Design Tokens (`frontend/src/App.css`)

- **Typography:** Clean light-theme workspace built on `DM Sans` and `Manrope` with structured sizes and crisp contrast (`>= 4.5:1` for body text).
- **Color Tokens:**
  - `--brand-primary` / Operational Green (`#0d9f6e`, `#16a34a`) for authorized primary actions and completion badges.
  - `--brand-blue` (`#1d4ed8`, `#2563eb`) for Gitakshmi identity headers, links, and active charts.
  - **Semantic Status Tokens:**
    - Success (`--status-success-bg: #dcfce7`, `--status-success-fg: #166534`)
    - Warning (`--status-warning-bg: #fef3c7`, `--status-warning-fg: #92400e`)
    - Error (`--status-error-bg: #fee2e2`, `--status-error-fg: #b91c1c`)
    - Info (`--status-info-bg: #dbeafe`, `--status-info-fg: #1d4ed8`)
    - Neutral / Draft (`#f1f5f9` / `#475569`)

---

## 2. Shared Component Library (`frontend/src/components/ui/EnterpriseUI.jsx`)

| Component | Purpose |
| :--- | :--- |
| `PageHeader` | Standardizes eyebrow category labels, `h1` headings, concise subtitles, and primary action toolbars. |
| `MetricCard` | Displays live KPI values, directional/detail subtitles, icons, and optional `HelpTooltip` explanations for delivery semantics (`SMTP Accepted` vs `Confirmed Deliveries`). |
| `StatusBadge` | Uniform status badge color-coding across Campaigns, A/B Tests, Automation Workflows, Inbox Threads, Forms, and Sender Domains. |
| `FilterBar` & `SearchInput` | Accessible horizontal search and filter controls. |
| `FormField` & `HelpTooltip` | Labeled inputs with inline hints and accessible `title` / hover tooltips. |
| `ChartContainer` | Standardized container wrapping Recharts visualizations with consistent headers, legends, and honest empty states when database counts are zero. |
| `StepWizard` | Horizontal clickable progression bar supporting multi-step workflows (A/B Testing Wizard). |
| `Drawer` & `ConfirmationDialog` | Accessible `Escape`-closable side drawers and danger-styled confirmation modals replacing native `window.alert` / `window.confirm`. |
| `IntegrationStatus` | Honest live connector pills (`CONNECTED`, `LOCAL_FALLBACK`, `DISCONNECTED`) displaying whether external credentials are provisioned. |
| `ExportMenu` & `Pagination` | Dropdown menu supporting CSV, native `.xlsx`, `.pdf`, and browser print actions alongside paged table navigation. |

---

## 3. Navigation & Application Shell (`frontend/src/App.jsx`)

- **Logical Section Grouping:** `OVERVIEW` (`Dashboard`), `AUDIENCE` (`Contacts`, `Groups`, `Tags`, `Dynamic Segments`, `Import`, `Suppression`, `Trash`), `CAMPAIGNS` (`All Campaigns`, `A/B Testing`), `CONTENT STUDIO` (`Templates`, `Outsourced HTML`, `Forms & Pages`), `ENGAGEMENT` (`Automation`, `Conversations`, `Unified Reply Inbox`, `CRM & Leads`), `INTELLIGENCE` (`Reports & Analytics`, `Gyanvi AI`), `ADMINISTRATION` (`Deliverability Center`, `Account Security`, `System Ops`, `Settings`).
- **Workspace Persistence:** Sidebar collapse state persists in `localStorage` (`gaxis_sidebar_collapsed`), while the top bar exposes module quick-jump search and a **Quick Create** dropdown (`+ New Campaign`, `+ Import Contacts`, `+ New A/B Test`, `+ New Automation`).
