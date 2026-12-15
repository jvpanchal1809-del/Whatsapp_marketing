# Security Architecture

## Authentication & Authorization
- JWT access tokens (`HS256`, issuer/audience verified in `authMiddleware.js`).
- Role-based access control supporting `SUPER_ADMIN`, `COMPANY_OWNER`, `COMPANY_ADMIN`, `MARKETING_MANAGER`, `CAMPAIGN_APPROVER`, `ANALYST`, `READ_ONLY`, `AGENT`.
- Strict tenant scoping via `req.companyId` derived server-side from verified user record (`requireCompany`), never trusting caller-supplied tenant IDs.

## Input Validation, Upload & Injection Controls
- Dynamic segmentation field/operator allowlisting in `segmentationService.js` rejects `$where`, `__proto__`, and regex DoS characters.
- Outsourced HTML & ZIP uploads (`emailTemplateController.js`, `templateLintService.js`) enforce:
  - ZIP Slip path traversal rejection (`..`, absolute `/` or drive letters, null bytes).
  - ZIP Bomb bounds (`MAX_ENTRIES = 200`, `20 MB` per entry, `50 MB` total inflated limit).
  - HTML XSS sanitization stripping `<script>`, `<iframe>`, `<object>`, `<embed>`, inline `on*=` attributes, and `javascript:`/`vbscript:` URIs.
  - Template previews rendered inside `<iframe sandbox="allow-same-origin">`.

## Tracking, Webhooks & Secrets
- Public click tracking validates HMAC-SHA256 signatures (`signTrackingLink` / `verifyTrackingLinkSignature`) or verified rendered HTML destinations, rejecting unverified open redirects with HTTP `403`.
- Public routes protected by sliding-window IP rate limiters (`rateLimitMiddleware.js`).
- Outbound webhooks signed with `X-Webhook-Timestamp` + `X-Webhook-Signature` (HMAC-SHA256), SSRF destination blocking in production, and 300s replay window verification (`verifyWebhookSignature`).
- API keys persisted strictly as SHA-256 hashes (`ApiKey.keyHash`) with prefix-only display after initial creation; SMTP passwords encrypted at rest.
- Sensitive PII redacted before Gyanvi AI topic prompts (`stripPiiForAi`).
