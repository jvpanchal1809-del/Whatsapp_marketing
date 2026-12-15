# Feature Gap Analysis (Phase 00)

| Phase | Target Capability | Current State | Gap / Action Required | Priority |
| :--- | :--- | :--- | :--- | :--- |
| **01** | Campaign State Machine | 7 statuses (`DRAFT..CANCELLED`) | Add `PENDING_APPROVAL, APPROVED, QUEUED, PAUSED, PARTIALLY_COMPLETED` + validated transition map | Critical |
| **01** | Duplicate Send & Queue Race Protection | Non-atomic `batch.save()`, no per-recipient idempotency key | Atomic `findOneAndUpdate` claiming + unique delivery idempotency key (`campaignId + runId + channel + target`) + Send Now lock | Critical |
| **01** | IMAP Correction | Marks sender `\Seen`/`Trash` as recipient Open/Delete | Separate `imapSyncSource` (`sender_mailbox`), prevent misattribution on new syncs, add `Message-ID`/`In-Reply-To`/`References` reply & bounce/OOO parser + UID checkpoints | Critical |
| **01** | Tracking Security & Rate Limiting | Open `?url=` redirect, no public rate limiter, mandatory GPS in chatbot | HMAC-signed `sig` + `CampaignLink` lookup for click redirects, public rate limiter middleware, optional consent-based GPS in `ClientChatbotWidget` | Critical |
| **01** | Consent & Suppression Guard | `OPTED_OUT` status only | Global `SuppressionList` + unsubscribe endpoint + dispatch-time check (`emailService` & `whatsappDispatcher`) + re-import protection | Critical |
| **02** | Contact Management 2.0 & Segmentation | Basic CRUD, CSV import, Trash | Add lifecycle stage, notes, timeline, merge, XLSX/CSV parser, Saved Filters, & `AudienceSegment` query engine (nested AND/OR, 12 operators) | High |
| **03** | Campaign Management 2.0 | Basic create + Reschedule v2 | Add 12-step wizard metadata, Clone, Pause/Resume, Folders/Tags, Calendar view, Approval workflow, Frequency cap/Quiet hours, Pre-flight validator | High |
| **04** | Template Studio 2.0 | Unlayer, Quick, Raw HTML, ZIP/Images | Add ZIP Slip/ZIP bomb limits, HTML `<script>`/`on*` sanitizer, versioning/restore, Folders, Reusable Blocks, Brand Assets, Spam/A11y/Size validator | High |
| **05** | Enterprise Execution Queue | `campaignWorker.js` 15s cron | Durable MongoDB lease queue (`DeliveryAttempt` + worker heartbeat + exponential backoff + graceful shutdown + pause/cancel guard + Redis-optional interface) | High |
| **06** | Deliverability & Compliance Center | SMTP settings only | `SenderAccount`, `SenderDomain` (DNS SPF/DKIM/DMARC check), Bounce/Complaint logging, Subscription Preferences, Deliverability Dashboard & safety pause | High |
| **07** | Advanced Tracking & Analytics | Pixel, Click, `hyperlinkStats`, `journey.js` | `CampaignEvent` scalable collection, bot/proxy/human-confidence scoring, `CampaignLink` position stats, `CampaignDailyStats` | Medium |
| **08** | Marketing Automation Engine | None | `AutomationWorkflow`, `WorkflowExecution`, visual builder UI, trigger/action/logic nodes, cron/event runner reusing campaign dispatch | Medium |
| **09** | A/B Testing Engine | None | `ABTest` model, randomized holdout split, qualified click/conversion stats + two-proportion z-test confidence check + winner rollout | Medium |
| **10** | Contact 360 & Lead Scoring | `ContactEngagementModal` + `interestRatioPct` | `LeadScore` / `LeadScoreRule`, decay, categories (`UNENGAGED..HIGH_INTENT`), Product Interest tagging, enhanced 360° UI | Medium |
| **11** | Unified Inbox & Reply Management | WhatsApp inbox only | `ReplyThread` + `ReplyMessage` synced from IMAP, threading, status (`NEW..CLOSED`), internal notes, follow-up stop rule | Medium |
| **12** | CRM, Chatbot & WhatsApp Integration | `crmWebhookService`, Gyanvi Bot, WACM/WA Web | Optional GPS in chatbot, signed outbound webhooks (`WebhookSubscription` + `WebhookDelivery` + replay protection), product attribution | Medium |
| **13** | Forms & Landing Page Builder | None | `FormDefinition`, `FormSubmission`, `LandingPage`, public `/f/:slug` & `/p/:slug`, CAPTCHA/honeypot & rate-limiting | Medium |
| **14** | Enterprise Reports & BI | Per-campaign audit + Excel | `ReportsAnalyticsPage`, Campaign Comparison, Deliverability, Segment, Conversion, Automation reports + CSV/Excel/Print PDF exports | Medium |
| **15** | Gyanvi AI Marketing Intelligence | `copilotController` stats | Modular local `gyanviAiService` (subject, preheader, spam-risk, send-time, reply intent, graceful offline fallback) | Medium |
| **16-20** | DB Opt, Security, UI/UX, Ops & Full QA | Partial indexes, basic PM2 | Tenant indexes, AuditLog, extended RBAC roles, UsageQuota, System Health & Emergency Pause ops UI, security/concurrency/load tests, full `docs/` | Critical |
