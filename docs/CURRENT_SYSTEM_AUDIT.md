# Current System Audit (Phase 00 Baseline)

**Audit Date:** 2026-12-10  
**Repository:** `Whatsapp_marketing` (Modular Monolith: React + Vite SPA, Express 5 REST API, MongoDB + Mongoose, Node Cron Worker)  
**Baseline Git Workspace:** Preserved all active uncommitted enhancements across Contact 360°, Trash/Restore, Deduplication, Outsourced HTML Studio, and Reschedule v2.  
**Baseline Test Run (`backend/npm test`):** `49` tests total — `48` passing, `1` pre-existing stale count assertion (`templateEngine.test.js` expects `3` starter templates while `templateSeedService.js` provides `6`).

---

## 1. Architecture & Component Classification

| Module / Capability | Status | Evidence & Notes |
| :--- | :--- | :--- |
| **Auth & JWT RBAC** (`authMiddleware.js`, `User.js`) | `FULLY_IMPLEMENTED` | HS256 JWT (`issuer`/`audience` checked), `SUPER_ADMIN` / `COMPANY_OWNER` / `COMPANY_ADMIN` / `AGENT`, `verifyClientOrigin`. Missing finer-grained roles (`MARKETING_MANAGER`, `APPROVER`, `ANALYST`, `READ_ONLY`) & session revocation. |
| **Tenant Isolation** (`requireCompany`) | `FULLY_IMPLEMENTED` | Core endpoints scope queries by `req.companyId`; `public` endpoints resolve company cleanly. Requires regression security tests & public rate limiting. |
| **Contacts CRUD, Import, Dedup & Trash** (`contactController.js`, `Contact.js`) | `FULLY_IMPLEMENTED` | Soft-delete Trash + Restore, phone+email duplicate check (`check-duplicates`, `SKIP`/`UPDATE`), custom fields, groups, Contact 360° `engagement`. Missing `.xlsx` import, saved views, merge wizard, lifecycle stages, and global suppression persistence across re-imports. |
| **Templates & Outsourced HTML Bundler** (`TemplatesPage.jsx`, `OutsourcedHtmlStudio.jsx`, `emailTemplateController.js`) | `PARTIALLY_IMPLEMENTED` | Unlayer + Quick Editor + Raw HTML + ZIP/multi-image bundler exist. Missing ZIP Slip / ZIP bomb limits, HTML `<script>`/XSS sanitization on outsourced HTML, template versioning, global header/footer, spam/accessibility lint. |
| **Campaign State Machine & CRUD** (`Campaign.js`, `campaignController.js`) | `PARTIALLY_IMPLEMENTED` | Supports `DRAFT, PENDING, SCHEDULED, PROCESSING, COMPLETED, FAILED, CANCELLED`, plus Reschedule v2 (`NEW_ONLY`). Missing `PENDING_APPROVAL, APPROVED, QUEUED, PAUSED, PARTIALLY_COMPLETED`, cloning, pause/resume, version history, and pre-flight validation gates. |
| **Campaign Worker & Batch Dispatch** (`campaignWorker.js`, `emailService.js`) | `DEFECTIVE` / `PERFORMANCE_RISK` | `processPendingBatches` reads with `.find()` then saves (`batch.status = "PROCESSING"`) non-atomically (race condition across multiple workers), lacks recipient-level idempotency keys, lacks dispatch-time suppression/unsubscribe blocking, and lacks ambiguous SMTP reconciliation. |
| **IMAP Synchronization** (`imapSyncService.js`) | `DEFECTIVE` | Connects to `imap.zoho.in:993`, **misclassifies** sender mailbox `\Seen` as recipient `OPENED` and sender `Trash` as recipient `DELETED`, lacks UID checkpoints, lacks reply threading (`In-Reply-To`/`References`), and lacks DSN bounce / OOO classification. |
| **Tracking & Public Redirect Security** (`trackingRoutes.js`, `trackingService.js`, `ClientChatbotWidget.jsx`) | `SECURITY_RISK` | `GET /api/public/track/click` accepts arbitrary `?url=` from client query without HMAC/server-side link registry (open-redirect risk); `/api/public/*` has no rate limiting; `ClientChatbotWidget.jsx` enforces mandatory GPS location gate. `hyperlinkStats[]` & `journeyEvents[]` work well. |
| **Consent & Suppression Enforcement** | `MISSING` | `Contact.consentStatus` (`OPTED_OUT`) is stored, but no global `SuppressionList` exists to block unsubscribed / hard-bounced / complaint recipients across imports, deletes, or campaign dispatches, nor 1-click RFC 8058 unsubscribe endpoints. |
| **Dynamic Audience Segmentation** | `MISSING` | Only static `ALL_CONTACTS`, `LEADS`, `CONTACT_GROUP`, `MANUAL` sources exist (`audienceService.js`). |
| **Email Deliverability Center** (`smtpSettingsController.js`) | `PARTIALLY_IMPLEMENTED` | Per-company encrypted SMTP credentials exist; missing SPF/DKIM/DMARC DNS validation, sender domain verification, bounce classification, complaint tracking, and safety auto-pause. |
| **Marketing Automation Workflows** | `MISSING` | No visual workflow builder, trigger/action/logic nodes, persistent `WorkflowExecution`, or enrollment engine. |
| **A/B Testing Engine** | `MISSING` | No variant splitting, winner evaluation, or rollout logic. |
| **Unified Inbox & Email Reply Management** (`ConversationsPage.jsx`) | `PARTIALLY_IMPLEMENTED` | WhatsApp Web / WACM conversation inbox exists; Email reply threading, assignment, statuses (`NEW..CLOSED`), and OOO suppression are missing. |
| **Forms & Landing Page Builder** | `MISSING` | Only Gyanvi Chatbot widget (`/chat`) exists; no form builder or custom landing page CMS. |
| **Enterprise Reports & Exports** | `PARTIALLY_IMPLEMENTED` | Excel `.xls` export per campaign exists; cross-campaign comparative reports, deliverability/bounce/revenue reports, CSV/PDF exports, and `CampaignDailyStats` are missing. |
| **Gyanvi AI Layer** (`copilotController.js`) | `PARTIALLY_IMPLEMENTED` | Local `copilotController.js` provides template/CRM stats analytics; missing modular AI assistant service (subject/content/risk/send-time helpers) with graceful fallback. |
| **Production Infrastructure** (`ecosystem.config.js`, `nginx.conf`) | `REQUIRES_VERIFICATION` | PM2 single-instance fork + Nginx HTTPS proxy configured; Redis not installed/verified in current Windows environment (durable MongoDB-backed lease queue required by default with Redis adapter option). |

---

## 2. Rollback & Baseline Protection Plan
- **Git Baseline:** Current working state preserves user's feature work cleanly before Phase 01 changes.
- **Database Safety:** All schema additions use additive optional fields, sparse/background-safe Mongoose indexes, and non-destructive migration scripts with `--dry-run` support.
- **Backward Compatibility:** All existing `/api/v1/*` and `/api/public/*` routes, existing `TrackingToken` URLs, `Campaign`, `CampaignBatch`, `CampaignLog`, and `Contact` documents remain readable and functional throughout all upgrades.
