# Email Deliverability & Compliance Guide

## Authentication & DNS Verification (`deliverabilityService.js`)
- Register sending domains and DKIM selectors in **Deliverability Center** (`/deliverability`).
- `verifyDomainDns` inspects live TXT/CNAME DNS records (`v=spf1`, `_dmarc`, `${selector}._domainkey`) safely without modifying external DNS configuration.

## Suppression & Preference Center
- `SuppressionList` persists blocked emails/phones globally per tenant across `UNSUBSCRIBED`, `HARD_BOUNCE`, `SPAM_COMPLAINT`, `INVALID_EMAIL`, `MANUAL_BLOCK`, `CONSENT_REVOKED`.
- Checked during audience resolution (`audienceService.js`), campaign reschedule (`campaignController.js`), contact CSV/XLSX re-import (`contactController.js`), contact merge (`mergeContacts`), and right before SMTP dispatch (`emailService.js`).
- Every campaign email includes RFC 8058 `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers wired to `/api/public/unsubscribe/:token`, alongside topic-based management at `/api/public/preferences/:token`.

## IMAP Bounce/Reply Sync & Safety Auto-Pause
- `imapSyncService.js` uses `ImapSyncState` UID checkpoints. It never classifies mailbox `\Seen` or `Trash` flags as recipient engagement or deletion. Instead, it matches actual replies via `In-Reply-To`/`References` (separating `Auto-Submitted` OOO responses) and parses DSN bounces.
- Hard bounces and complaints trigger `recordBounceAndEnforceSafety`, quarantining the address and auto-pausing active campaigns if bounce rate reaches `BOUNCE_SAFETY_THRESHOLD_PCT` (default `10%`, minimum 10 processed).
