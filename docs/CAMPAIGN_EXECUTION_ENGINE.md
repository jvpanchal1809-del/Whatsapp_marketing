# Campaign Execution Engine

## Architecture
- **Scheduler vs Execution:** `campaignWorker.js` wakes every 15s, runs crash lease recovery (`recoverStuckBatches`), promotes due `SCHEDULED` campaigns, filters out campaigns in quiet hours (`isInQuietHours`), atomically claims `CampaignBatch` chunks (`findOneAndUpdate` setting `workerId` & `leaseExpiresAt`), dispatches sequentially with per-recipient throttling (`EMAIL_DELAY_MS`), and processes transient retries (`processTransientRetries`).
- **Duplicate Prevention & State Machine:** `campaignStateService.js` enforces valid lifecycle transitions (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `SCHEDULED`, `QUEUED`, `PENDING`, `PROCESSING`, `PAUSED`, `COMPLETED`, `PARTIALLY_COMPLETED`, `FAILED`, `CANCELLED`). Each email recipient has a deterministic `idempotencyKey = ${campaignId}:${runKey}:email:${email}` with a sparse unique index on `CampaignLog`. Simultaneous reschedule/launch attempts are blocked by a 30s `dispatchLockAt` lock.
- **Error Classification (`smtpProviderService.js`):**
  - `TRANSIENT` (4xx / `ECONNREFUSED`): Retried up to 3 attempts via exponential backoff (`2^attempt` minutes capped at 60m) in `DeliveryAttempt`.
  - `AMBIGUOUS_TIMEOUT` (`ETIMEDOUT` / `ESOCKETTIMEDOUT` / `ECONNRESET`): Logged as `DEFERRED` with `retryable: false` to prevent duplicate delivery when the mail server may have accepted DATA.
  - `PERMANENT` (5xx / invalid recipient): Logged as `FAILED` / `BOUNCED` with no retry.
- **Accurate Delivery Accounting:** `SMTP_ACCEPTED` is tracked separately from `CONFIRMED_DELIVERED` across `CampaignLog`, `DeliveryAttempt`, and `GET /api/v1/campaigns/:id/delivery-breakdown`.
