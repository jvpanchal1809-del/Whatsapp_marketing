# Administrator Guide

## Deliverability & Compliance (`/deliverability`)
- Add sender domains and verify live DNS TXT (`v=spf1`, `_dmarc`) and DKIM (`selector._domainkey`) records.
- Register sender accounts and inspect bounce/complaint logs (`HARD`, `SOFT`, `COMPLAINT`).
- Configure `BOUNCE_SAFETY_THRESHOLD_PCT` (default `10%`) so high-bounce campaigns pause automatically.

## Roles & Permissions
Supported roles (`User.js` & `authMiddleware.js`): `SUPER_ADMIN`, `COMPANY_OWNER`, `COMPANY_ADMIN`, `MARKETING_MANAGER`, `CAMPAIGN_APPROVER`, `ANALYST`, `READ_ONLY`, `AGENT`.

## System Ops, API Keys & Webhooks (`/ops`)
- **System Health:** Monitor MongoDB connectivity, background worker heartbeat & batch backlog (`Pending`, `Deferred Retries`, `Failed`), and SMTP health.
- **Emergency Stop:** Click **Emergency Pause Campaigns** (`POST /api/v1/ops/emergency-pause`) to halt all `PENDING`, `PROCESSING`, `QUEUED`, and `SCHEDULED` campaigns immediately; logged to `AuditLog`.
- **API Keys:** Generate tenant API keys (`gtks_live_*`). Only the SHA-256 hash (`ApiKey.keyHash`) is persisted; copy the raw secret once at creation or revoke compromised keys at any time.
- **Webhooks:** Manage HMAC-SHA256 signed event subscriptions and inspect/retry failed webhook deliveries.
