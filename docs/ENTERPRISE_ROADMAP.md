# Enterprise Marketing Automation Roadmap (Phases 00–20)

Sequential, backward-compatible modular monolith execution roadmap preserving all existing features:

1. **Phase 00 — Audit & Baseline Protection:** Complete repository audit, gap analysis, migration plan, persistent tracker (`VERIFIED` before moving forward).
2. **Phase 01 — Core Stabilization & Critical Fixes:**
   - Campaign state machine & transition validator
   - Atomic `CampaignBatch` leasing, per-recipient delivery idempotency (`DeliveryAttempt` / `CampaignLog` unique dispatch key), simultaneous `Send Now` lock
   - Fix `imapSyncService.js` misclassification, add UID checkpoints, `Message-ID`/`In-Reply-To`/`References` reply & bounce/OOO detection
   - Signed tracking links + `CampaignLink` server-side lookup + public rate limiting + optional consent-based GPS in Chatbot
   - Global `SuppressionList` + RFC 8058 One-Click Unsubscribe + dispatch-time blocking
3. **Phase 02 — Contact Management 2.0 & Segmentation:** Dynamic `AudienceSegment` engine (12 operators, nested AND/OR), bulk tags/merge, lifecycle stages, notes, CSV/XLSX parser, saved filters.
4. **Phase 03 — Campaign Management 2.0:** Extended wizard metadata, cloning, pause/resume, folders/tags, calendar view, approvals, pre-flight validation gate, frequency capping & quiet hours, immutable version snapshot for reschedules.
5. **Phase 04 — Template Studio 2.0:** ZIP Slip/bomb & HTML XSS sanitizer, `TemplateVersion` history/restore, reusable blocks, folders, pre-send spam/a11y/size validator.
6. **Phase 05 — Enterprise Execution Engine:** Durable MongoDB lease queue (`CampaignBatch` + `DeliveryAttempt` + backoff/retries + health heartbeat + graceful shutdown + SMTP provider abstraction & health check).
7. **Phase 06 — Deliverability & Compliance Center:** `SenderAccount`, `SenderDomain` (DNS SPF/DKIM/DMARC verification), `BounceEvent`, `ComplaintEvent`, `ConsentHistory`, `SubscriptionPreference`, safety auto-pause & dashboard.
8. **Phase 07 — Advanced Tracking & Analytics:** Scalable `CampaignEvent` & `CampaignDailyStats`, human-confidence / proxy / bot filtering, enhanced `journey.js` (UTMs, batching, forms/conversions).
9. **Phase 08 — Marketing Automation Engine:** `AutomationWorkflow`, `WorkflowExecution`, visual node builder UI, triggers/actions/logic loops, persistent scheduler/event runner.
10. **Phase 09 — A/B Testing Engine:** `ABTest` model, mutually exclusive split, qualified CTR/conversion stats + Z-test confidence guard + automatic/manual winner rollout.
11. **Phase 10 — Contact 360° & Behavioral Lead Scoring:** `LeadScore` + `LeadScoreRule`, decay, `UNENGAGED..HIGH_INTENT`, Product Interest categorization.
12. **Phase 11 — Unified Inbox & Reply Management:** `ReplyThread` + `ReplyMessage`, IMAP reply ingestion, status workflow, notes, follow-up stop-on-reply.
13. **Phase 12 — CRM, Chatbot & Omnichannel Integration:** Signed webhooks (`WebhookSubscription`, `WebhookDelivery`), idempotent CRM sync, optional chatbot GPS & dynamic inquiries.
14. **Phase 13 — Forms & Landing Page Builder:** `FormDefinition`, `FormSubmission`, `LandingPage` + public endpoints + abuse protection.
15. **Phase 14 — Enterprise Reports & BI:** Server-side aggregated cross-campaign, comparison, deliverability, segment, automation & attribution reports + CSV/Excel/PDF exports.
16. **Phase 15 — Gyanvi AI Intelligence:** Local self-hosted `gyanviAiService` with fallback, subject/content/risk/send-time/intent tools.
17. **Phase 16 — Database Optimization & Migrations:** Compound tenant indexes, `dry-run` idempotent migration CLI, bounded arrays.
18. **Phase 17 — Enterprise Security & Admin:** Extended granular RBAC permissions, `AuditLog`, API key & encrypted credentials, `UsageQuota`, XSS/NoSQL/SSRF/rate-limit hardening.
19. **Phase 18 — Enterprise UI/UX & Sidebar Integration:** Cohesive SaaS workspace navigation + reusable table controls across new modules.
20. **Phase 19 — Monitoring, Ops & Deployment Readiness:** `/api/v1/ops/health`, queue/worker/SMTP/IMAP status, emergency pause, failed-job retry, updated deployment & rollback guides.
21. **Phase 20 — Complete Verification & Documentation Suite:** Unit, integration, security, concurrency, synthetic load (`100` -> `10,000+`), E2E acceptance suite, and all 14 `docs/*.md` deliverables.
