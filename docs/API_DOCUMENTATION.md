# API Documentation

All authenticated routes require `Authorization: Bearer <JWT>` and state-changing browser requests enforce `verifyClientOrigin`. Public routes under `/api/public` are rate-limited (`300 req/min`).

## Contacts & Segmentation (`/api/v1/contacts`)
- `GET /` — Paginated list (`?search=`, `?consentStatus=`, `?groupId=`, `?lifecycleStage=`, `?engagement=`, `?trashed=true`)
- `POST /bulk-tag`, `POST /merge`, `POST /:contactId/notes`, `GET /:contactId/timeline`, `GET /:contactId/engagement`
- `GET /segments`, `POST /segments`, `POST /segments/preview`, `DELETE /segments/:segmentId`
- `GET /suppression`, `POST /suppression`, `DELETE /suppression/:id`

## Campaigns & A/B Testing (`/api/v1/campaigns`, `/api/v1/ab-tests`)
- `GET /`, `POST /create`, `POST /validate`, `GET /compare?ids=...`
- `GET /:id`, `GET /:id/delivery-breakdown`, `GET /:id/analytics`, `GET /:id/versions`
- `POST /:id/clone`, `POST /:id/request-approval`, `POST /:id/approve`, `POST /:id/validate`
- `PUT /:id/pause`, `PUT /:id/resume`, `PUT /:id/cancel`, `PUT /:id/reschedule`
- `/api/v1/ab-tests`: `GET /`, `POST /`, `POST /:id/evaluate`, `POST /:id/select-winner`, `DELETE /:id`

## Templates (`/api/v1/email-templates`)
- `GET /`, `POST /`, `PUT /:id`, `DELETE /:id`, `POST /:id/duplicate`, `GET /:id/versions`, `POST /:id/restore/:versionNumber`, `POST /lint`, `POST /import-bundle`, `POST /upload-images`, `POST /:id/share`

## Deliverability, Automation, Inbox, Forms & BI
- `/api/v1/deliverability`: `GET /overview`, `/domains`, `POST /domains/:id/verify`, `/accounts`, `/bounces`
- `/api/v1/automation`: `GET /`, `POST /`, `PUT /:id`, `POST /:id/clone`, `POST /:id/enroll`, `GET /:id/executions`
- `/api/v1/intelligence`: `GET/POST /scoring-rules`, `GET /leaderboard`
- `/api/v1/email-inbox`: `GET /threads`, `GET /threads/:id`, `PUT /threads/:id/status`, `POST /threads/:id/notes`, `POST /threads/:id/reply`
- `/api/v1/webhooks`: `GET/POST/DELETE /`, `GET /deliveries`, `POST /deliveries/:deliveryId/retry`
- `/api/v1/lead-forms`: `/forms`, `/forms/:id/submissions`, `/landing-pages`
- `/api/v1/reports`: `GET /overview`, `GET /campaigns`, `GET /export.csv`
- `/api/v1/ai`: `POST /subject-suggestions`, `POST /content-risk`, `POST /reply-intent`, `GET /send-time-recommendation`
- `/api/v1/admin`: `GET /audit-logs`, `GET/POST/DELETE /api-keys`, `GET /quotas`
- `/api/v1/ops`: `GET /health`, `POST /emergency-pause`, `POST /retry-deferred`

## Public Tracking, Unsubscribe & Forms (`/api/public`)
- `GET /track/open/:token`, `GET /track/click`, `POST /track/event`, `GET /track/journey.js`
- `GET|POST /unsubscribe/:token`, `GET|POST /preferences/:token`
- `GET /forms/:slug`, `POST /forms/:slug/submit`, `GET /pages/:slug`
