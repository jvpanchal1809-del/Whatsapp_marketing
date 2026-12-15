# Tracking and Analytics

## Event Architecture
- **Dual-Layer Recording:** `CampaignLog` preserves fast campaign-level counters (`openCount`, `clickCount`, `hyperlinkStats[]`) while `CampaignEvent` stores deduplicated time-series events (`10s` SHA-256 `eventHash`) and `CampaignDailyStats` aggregates daily open/click/conversion totals.
- **Confidence Classification (`analyticsEventService.js`):** Every open and click is classified into `HIGH`, `LOW_PROXY` (webmail image proxies), or `BOT_SUSPECTED` (security scanners such as Barracuda, Mimecast, Proofpoint, Safelinks, Urlscan). Bot/proxy signals do not inflate behavioral lead scores and are reported separately from `humanConfirmedOpens` in `GET /api/v1/campaigns/:id/analytics`.
- **Website Journey & UTMs:** `/api/public/track/journey.js` captures page views, link/button clicks, scroll milestones (via `IntersectionObserver`), time on page (`pagehide`), and `utm_source`, `utm_medium`, `utm_campaign`, plus `CONVERSION` events.
- **Reporting Accuracy:** Enterprise reports (`/api/v1/reports/overview`) return `null` (displayed as `N/A`) when confirmed inbox delivery webhooks are unavailable rather than fabricating zero or proxy values.
