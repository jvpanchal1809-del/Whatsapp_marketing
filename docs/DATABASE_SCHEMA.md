# Database Schema

MongoDB collections retained and extended cleanly with backward-compatible fields and tenant-scoped indexes (`companyId`):

## Existing Extended Collections
- **`Contact`**: Added `lifecycleStage`, `source`, `companyName`, `designation`, `industry`, `city`, `country`, `subscriptionTopics`, `productInterests`, `leadScore`, `leadCategory`, `lastEngagedAt`, `notes[]`.
- **`Campaign`**: Expanded lifecycle `status` enum, `runVersion`, `currentVersion`, `dispatchLockAt`, `objective`, `folder`, `tags[]`, `approval`, `audienceFilter.exclusions`, `quietHours`, `frequencyCap`, `recurrence`, `metrics.suppressedCount`.
- **`CampaignBatch`**: Added `runKey`, `workerId`, `leaseExpiresAt` for atomic batch claiming and crash recovery.
- **`CampaignLog`**: Added `deliveryState`, `idempotencyKey` (sparse unique `{ campaignId: 1, idempotencyKey: 1 }`), `runKey`, `campaignVersion`, `humanConfidence`, `unsubscribedAt`, `imapSyncMeta`; expanded `journeyEvents.eventType` with `FORM_SUBMIT`, `CONVERSION`.
- **`EmailTemplate`**: Added `folder`, `currentVersion`, `approvalStatus`.
- **`User`**: Preserved existing roles (`SUPER_ADMIN`, `COMPANY_OWNER`, `COMPANY_ADMIN`, `AGENT`) and extended with `MARKETING_MANAGER`, `CAMPAIGN_APPROVER`, `ANALYST`, `READ_ONLY`.

## New Enterprise Collections
- `SuppressionList` (`{ companyId, email, phone, reason, source, suppressedAt }`)
- `ConsentHistory`, `SubscriptionPreference`
- `AudienceSegment` (nested AND/OR groups)
- `CampaignVersion`, `TemplateVersion`
- `DeliveryAttempt` (`{ campaignId, logId, status, errorCategory, retryable, nextRetryAt }`)
- `SenderDomain`, `SenderAccount`, `BounceEvent`, `ImapSyncState`
- `CampaignEvent` (`eventHash` dedup, UTM & conversion fields), `CampaignDailyStats`
- `AutomationWorkflow`, `WorkflowExecution`
- `ABTest`
- `LeadScoreRule`
- `ReplyThread`, `ReplyMessage`
- `WebhookSubscription`, `WebhookDelivery`
- `FormDefinition`, `FormSubmission`, `LandingPage`
- `AuditLog`, `UsageQuota`, `ApiKey`
