# Database Migration Plan (Phase 00)

## Principles
1. **Zero Data Loss:** Never drop or overwrite existing `Campaign`, `CampaignBatch`, `CampaignLog`, `Contact`, `EmailTemplate`, `Lead`, or `User` records.
2. **Additive Schema Evolution:** New fields use safe defaults; legacy documents remain queryable.
3. **Reversible & Idempotent Migrations:** Provided via `backend/scripts/migrateEnterprise.js` supporting `--dry-run`, `--phase`, and `--verify`.

## Planned Collection & Schema Changes

| Collection | Change Type | Backward Compatibility | Rollback Strategy |
| :--- | :--- | :--- | :--- |
| `campaigns` | Expand `status` enum (`PENDING_APPROVAL`, `APPROVED`, `QUEUED`, `PAUSED`, `PARTIALLY_COMPLETED`), add `folder`, `tags`, `approval`, `sendingPolicy`, `currentVersion`, `dispatchLockAt` | Existing 7 statuses remain valid | Drop added optional fields only if required; status enum remains superset |
| `campaignbatches` | Add `workerId`, `leaseExpiresAt`, `attemptCount`, `runKey` | Existing batches without leases are recovered automatically | Clear lease fields |
| `campaignlogs` | Add `deliveryState`, `humanConfidence`, `idempotencyKey` (sparse unique), `imapSyncMeta`, compound tenant indexes | Legacy `status` continues driving all existing dashboards | Drop sparse index `campaignId_1_idempotencyKey_1` |
| `contacts` | Add `lifecycleStage`, `source`, `companyName`, `designation`, `industry`, `city`, `country`, `tags`, `notes`, `leadScore` | Defaults smoothly for existing records | Optional fields ignored by old code |
| `suppressionlists` | New tenant-scoped collection `(companyId, email)` unique, persistent across Contact delete/restore/re-import | Seeded idempotently from any existing `OPTED_OUT` contacts | Reversible collection drop if needed before go-live |
| `campaignlinks`, `campaignevents`, `deliveryattempts`, `campaigndailystats` | New scalable tracking & queue audit collections | Legacy `clickedLinks` / `hyperlinkStats` on `CampaignLog` remain readable | Dual-read adapter falls back to `CampaignLog` |
| `senderaccounts`, `senderdomains`, `bounceevents`, `complaintevents`, `consenthistories`, `subscriptionpreferences` | Deliverability & compliance collections | Falls back to `Company.smtpConfig` / `.env` SMTP | Non-destructive |
| `audiencesegments`, `automationworkflows`, `workflowexecutions`, `abtests`, `leadscores`, `replythreads`, `replymessages`, `formdefinitions`, `formsubmissions`, `landingpages`, `webhooksubscriptions`, `webhookdeliveries`, `auditlogs`, `usagequotas` | New modular enterprise collections | Purely additive | Purely additive |

## Dry-Run & Verification Execution
- Every index creation is declared in Mongoose schemas with `{ background: true }` and validated cleanly against `process.env.MONGO_URI` in a non-destructive dry run before writing migration records.
