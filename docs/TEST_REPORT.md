# Test Report

**Test Runner:** `node --test` (`cd backend; npm test`)  
**Frontend Build:** Vite v8.3.5 (`cd frontend; npm run build`)

## Verified Results (Latest Run After Final Code Edits)
- **Backend Automated Tests:** **74 / 74 passed**, **0 failed**, **0 skipped** (total duration: `24,305.56 ms`).
- **Frontend Production Build:** **Passed** (`2,161` modules transformed, built in `1.56 s`).
- **Regression Suite (Existing Features Preserved):** Auth/RBAC (`auth.test.js`), CRM/Lead scoping (`crm.test.js`), Contacts & Trash/Duplicate/360° (`contactController.test.js`), Outsourced HTML/Journey/Reschedule (`campaignEngine.test.js`), Templates (`templateEngine.test.js`), WACM/WhatsApp Web (`wacm*.test.js`, `whatsappWebService.test.js`), IMAP parsing (`imapSyncService.test.js`).
- **Enterprise Phase Suite (`phase01`–`phase20`):**
  - `phase01Stabilization.test.js`: State machine, IMAP reply/bounce/OOO parsing, HMAC link verification, open-redirect `403` guard, RFC 8058 unsubscribe + suppression blocking across dispatch & contact re-import.
  - `phase02Segmentation.test.js`: All 12 operators, nested AND/OR groups, injection blocking (`$where`, `__proto__`), dynamic segment audience exclusion of suppressed contacts, bulk tagging, notes, timeline, and safe OPTED_OUT merge.
  - `phase03Campaigns.test.js`: Pre-flight validation, audience exclusions, cloning, approval gate, pause/resume, reschedule & immutable `CampaignVersion` history.
  - `phase04Templates.test.js`: ZIP Slip `..` traversal rejection, HTML `<script>`/`onclick`/`javascript:` XSS sanitization, lint heuristics, duplicate/version/restore.
  - `phase05Execution.test.js`: `AMBIGUOUS_TIMEOUT` non-retry classification, `TRANSIENT` backoff scheduling, `DeliveryAttempt` ledger, `SMTP_ACCEPTED` vs `CONFIRMED_DELIVERED` breakdown.
  - `phase06Deliverability.test.js`: Hard bounce suppression, `10%` bounce threshold auto-pause, public Preference Center `/api/public/preferences/:token`.
  - `phase07TrackingAnalytics.test.js`: Security bot / privacy proxy / human classification, open pixel, conversion tracking + UTMs, `CampaignDailyStats` aggregation.
  - `phase08_09_10.test.js`: Workflow DAG (`IF_ELSE`, `WAIT`, tag action, duplicate enrollment block), A/B two-proportion statistical confidence, bot-filtered behavioral scoring & product interest inference.
  - `phase11_12_13.test.js`: IMAP inbound reply thread creation, HMAC webhook signature + stale timestamp replay rejection, webhook delivery, public form honeypot rejection + contact upsert + responsive SEO landing page.
  - `phase14_to_19.test.js`: Gyanvi AI PII scrubbing & local classification, `migrateEnterprise.js --dry-run`, extended RBAC roles, SHA-256 `ApiKey`, emergency pause.
  - `phase20ScaleAndSecurity.test.js`: Cross-tenant isolation (`null` return), `AGENT` role `403` block, atomic concurrent batch claim mutex, expired-lease crash recovery (`recoverStuckBatches`).

## Measured Synthetic Performance Benchmarks (`SMTP_SIMULATE_ONLY=true`)
Executed cleanly against local MongoDB in `phase20ScaleAndSecurity.test.js` with full cleanup:

| Cohort Size | Bulk Insert Latency | Dynamic Segment Preview (`50%` match) | Audience Resolution + Suppression Filter |
| :--- | :--- | :--- | :--- |
| **100 contacts** | `170 ms` | `20 ms` (`50` matched) | `30 ms` (`100` resolved) |
| **1,000 contacts** | `1,076 ms` | `42 ms` (`500` matched) | `80 ms` (`1,000` resolved) |
| **10,000 contacts** | `9,743 ms` | `209 ms` (`5,000` matched) | `515 ms` (`10,000` resolved) |

*Note: Email dispatch in tests used `SMTP_SIMULATE_ONLY=true` (`nodemailer jsonTransport`) so no external emails were transmitted.*
