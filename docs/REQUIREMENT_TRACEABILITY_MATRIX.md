# Requirement Traceability Matrix

Status Legend:
- `VERIFIED_WORKING` | `IMPLEMENTED_NOT_VERIFIED` | `PARTIALLY_IMPLEMENTED` | `MISSING` | `DEFECTIVE` | `EXTERNAL_DEPENDENCY_BLOCKED`

| Domain / Requirement | Status | Primary Source Files | Verification Evidence |
| :--- | :--- | :--- | :--- |
| Contact CRUD, Trash/Restore, Duplicate Skip & 360° | `VERIFIED_WORKING` | `contactController.js`, `App.jsx`, `ContactEngagementModal.jsx` | `contactController.test.js`, `phase02Segmentation.test.js` |
| Bulk Tags, Contact Merge (`OPTED_OUT` safe), Notes/Timeline | `VERIFIED_WORKING` | `contactController.js`, `App.jsx` | `phase02Segmentation.test.js` |
| CSV Contact Import & Field Mapping | `VERIFIED_WORKING` | `ImportContactsTab.jsx`, `contactController.js` | `contactController.test.js` |
| Native `.xlsx` Import & Downloadable Import Error CSV | `VERIFIED_WORKING` | `excelImportService.js`, `ContactImportJob.js`, `contactController.js`, `ImportContactsTab.jsx` | `gapClosureVerification.test.js`, `browserFunctionalAudit.mjs` |
| Dynamic Segmentation (12 Ops, Nested AND/OR, Injection Guard) | `VERIFIED_WORKING` | `segmentationService.js`, `AudienceSegment.js`, `SegmentsTab.jsx` | `phase02Segmentation.test.js` |
| Campaign State Machine, Atomic Batch Leasing & Idempotency | `VERIFIED_WORKING` | `campaignStateService.js`, `campaignWorker.js`, `emailService.js` | `phase01Stabilization.test.js`, `phase20ScaleAndSecurity.test.js` |
| Campaign Clone, Pause/Resume/Cancel, Approval, `NEW_ONLY` Reschedule | `VERIFIED_WORKING` | `campaignController.js`, `CampaignScreens.jsx`, `RescheduleCampaignModal.jsx` | `phase03Campaigns.test.js`, `campaignEngine.test.js` |
| Immutable `CampaignVersion` & Pre-Flight Validation | `VERIFIED_WORKING` | `CampaignVersion.js`, `campaignPreflightService.js` | `phase03Campaigns.test.js` |
| Campaign Folder/Tag Filter & List/Calendar View | `VERIFIED_WORKING` | `CampaignScreens.jsx`, `campaignController.js` | `phase03Campaigns.test.js`, Vite build |
| Auto-spawning Recurring Campaigns & Recipient IANA Timezones | `VERIFIED_WORKING` | `timezoneService.js`, `campaignBatchBuilder.js`, `campaignWorker.js`, `campaignController.js`, `CampaignScreens.jsx` | `gapClosureVerification.test.js` (parallel tick + DST + `SKIP_MISSED`) |
| Template Studio, Outsourced ZIP Bundle, Linter & Sandboxed Previews | `VERIFIED_WORKING` | `emailTemplateController.js`, `templateLintService.js`, `TemplatesPage.jsx` | `phase04Templates.test.js` |
| Template Fallback `{{var\|default}}` & Conditional `{{#if}}` | `VERIFIED_WORKING` | `templateService.js` | `phase20_final_audit.test.js` |
| Template Version History & Restore | `VERIFIED_WORKING` | `TemplateVersion.js`, `emailTemplateController.js`, `TemplatesPage.jsx` | `phase04Templates.test.js` |
| SMTP Error Classification, Retry Backoff & Delivery Breakdown | `VERIFIED_WORKING` | `smtpProviderService.js`, `DeliveryAttempt.js` | `phase05Execution.test.js` |
| Deliverability Center, DNS Check, Bounce Auto-Pause, Preference Center | `VERIFIED_WORKING` | `deliverabilityService.js`, `trackingRoutes.js`, `DeliverabilityCenter.jsx` | `phase06Deliverability.test.js` |
| Open/Click/VML/UTM/Conversion Tracking & Proxy/Bot Filtering | `VERIFIED_WORKING` | `trackingService.js`, `analyticsEventService.js`, `CampaignEvent.js` | `phase07TrackingAnalytics.test.js`, `phase20_final_audit.test.js` |
| Unsubscribe Persistence Across All Bypass Paths | `VERIFIED_WORKING` | `suppressionService.js`, `contactController.js`, `widgetController.js` | `phase20_final_audit.test.js` |
| Automation Workflow DAG, Cycle Guard, Loop Guard & Terminal States | `VERIFIED_WORKING` | `AutomationWorkflow.js`, `WorkflowExecution.js`, `automationEngineService.js` | `phase08_09_10.test.js`, `phase20_final_audit.test.js` |
| Visual Freehand Drag-and-Drop Workflow Canvas | `VERIFIED_WORKING` | `AutomationBuilderPage.jsx` (`@xyflow/react`), `automationController.js` | `gapClosureVerification.test.js`, `browserFunctionalAudit.mjs` |
| A/B Testing Split, 6-Step Wizard, Z-Test Confidence & Winner Rollout | `VERIFIED_WORKING` | `ABTest.js`, `abTestService.js`, `abTestController.js`, `abTestRoutes.js`, `AbTestingPage.jsx` | `phase08_09_10.test.js`, `phase20_final_audit.test.js`, `productExperienceEnhancement.test.js`, `browserFunctionalAudit.mjs` |
| Behavioral Lead Scoring & Product Intelligence | `VERIFIED_WORKING` | `LeadScoreRule.js`, `leadScoringService.js`, `intelligenceRoutes.js` | `phase08_09_10.test.js` |
| Unified Reply Inbox 2.0 (3-Panel, Threading Headers, IMAP Sync, CRM Lead Conversion) | `VERIFIED_WORKING` | `ReplyThread.js`, `unifiedInboxService.js`, `unifiedInboxRoutes.js`, `emailService.js`, `UnifiedReplyInboxPage.jsx` | `phase11_12_13.test.js`, `productExperienceEnhancement.test.js`, `browserFunctionalAudit.mjs` |
| Signed Webhook Engine (HMAC + 5m Replay Guard + SSRF Check) | `VERIFIED_WORKING` | `webhookEngineService.js`, `webhookEngineRoutes.js` | `phase11_12_13.test.js`, `phase20_final_audit.test.js` |
| CRM_Business Live Bidirectional Sync | `EXTERNAL_DEPENDENCY_BLOCKED` | `crmWebhookService.js`, `integrationHealthService.js`, `opsRoutes.js`, `AdminOpsPage.jsx` | Health/config checks + bounded retries verified; `CRM_BUSINESS_API_KEY` & `CRM_BUSINESS_BRANCH_ID` unconfigured |
| Public Lead Forms (Honeypot) & 5-Tab Studio / SEO Landing Pages | `VERIFIED_WORKING` | `FormDefinition.js`, `LandingPage.js`, `formRoutes.js`, `trackingRoutes.js`, `FormsPagesStudio.jsx` | `phase11_12_13.test.js`, `browserFunctionalAudit.mjs` |
| Enterprise Reports, Recharts Analytics & Historical SMTP Reconciliation | `VERIFIED_WORKING` | `reportsRoutes.js`, `ReportsAnalyticsPage.jsx` | `phase14_to_19.test.js`, `productExperienceEnhancement.test.js`, `browserFunctionalAudit.mjs` |
| Binary Excel (`.xlsx`) & Binary PDF Report Exports | `VERIFIED_WORKING` | `reportExportService.js`, `reportsRoutes.js`, `ReportsAnalyticsPage.jsx` | `gapClosureVerification.test.js`, `browserFunctionalAudit.mjs` |
| Gyanvi AI Studio, Status Check, Content Risk & PII Scrubbing | `VERIFIED_WORKING` | `gyanviAiService.js`, `gyanviAiRoutes.js`, `GyanviAiStudio.jsx` | `phase14_to_19.test.js`, `productExperienceEnhancement.test.js`, `browserFunctionalAudit.mjs` |
| Gyanvi AI External Core Microservice (`GYANVI_AI_CORE_URL`) | `EXTERNAL_DEPENDENCY_BLOCKED` | `gyanviAiService.js` | Microservice URL not provisioned locally |
| RBAC Extended Roles, AuditLog, API Keys, Quotas & Ops Health | `VERIFIED_WORKING` | `User.js`, `adminSecurityRoutes.js`, `opsRoutes.js`, `AdminOpsPage.jsx` | `phase14_to_19.test.js`, `phase20_final_audit.test.js` |
| Two-Factor Authentication (2FA / TOTP) | `VERIFIED_WORKING` | `totpService.js`, `authService.js`, `authRoutes.js`, `adminSecurityRoutes.js`, `SecuritySettingsPage.jsx`, `AuthPages.jsx` | `gapClosureVerification.test.js`, `browserFunctionalAudit.mjs` |
| Enterprise Idempotent Migration (`--dry-run` verified) | `VERIFIED_WORKING` | `backend/scripts/migrateEnterprise.js` | `phase14_to_19.test.js` |
| Interactive Live Browser E2E Click-Through & UI Screenshots | `VERIFIED_WORKING` | `backend/scripts/browserFunctionalAudit.mjs`, `frontend/dist`, Express `app.js` | `16/16` Playwright Chrome headless modules passed (`0` console/5xx errors; `docs/screenshots/*.png`) |
| Bounded Synthetic Performance (`100` to `100,000` Contacts) | `VERIFIED_WORKING` | `benchmark50k_100k.js`, `audienceService.js`, `suppressionService.js`, `campaignBatchBuilder.js` | `50,000` (`+140.1 MB` RSS) & `100,000` (`+135.7 MB` RSS) verified |
