# Deployment Guide

## Runtime & Infrastructure Requirements
- **Node.js:** `>= 20` (tested on Node test runner + Vite v8.3.5).
- **Database:** MongoDB (`MONGO_URI` configured in `backend/.env`).
- **Process Architecture (`ecosystem.config.js`):** Runs via PM2 in `fork` mode with `instances: 1` (`max_memory_restart: "1G"`) because Baileys WhatsApp Web sessions and in-process cron loops share local socket/session state. Reverse proxy configured in `nginx.conf` serving Express static assets (`frontend/dist`) and `/api/*`.

## Key Environment Variables (`backend/.env`)
- `PORT` (default `9009`), `MONGO_URI`, `JWT_ACCESS_SECRET`
- `TRACKING_BASE_URL` / `BACKEND_URL` (public domain URL used for email pixels, tracking links, unsubscribe headers)
- `TRACKING_SIGNING_SECRET` (optional dedicated HMAC secret; falls back securely to derived server key if unset)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_REPLY_TO`
- `IMAP_HOST`, `IMAP_PORT`, `IMAP_SECURE`, `IMAP_USER`, `IMAP_PASS`, `IMAP_ACCOUNTS`
- `BOUNCE_SAFETY_THRESHOLD_PCT` (default `10`)
- `EMAIL_DELAY_MS` (default `800`), `MAX_CONCURRENT_BATCHES` (default `3`)
- `GYANVI_AI_CORE_URL`, `GYANVI_AI_SERVICE_TOKEN` (optional internal self-hosted AI service)

## Build, Migration & Safe Startup Steps
1. **Database Backup:** Take a full `mongodump` snapshot of the target database before running migrations or schema updates.
2. **Dry-Run Enterprise Migration:**
   ```powershell
   cd backend
   node scripts/migrateEnterprise.js --dry-run
   ```
3. **Apply Enterprise Migration (after backup & approval):**
   ```powershell
   cd backend
   node scripts/migrateEnterprise.js
   ```
4. **Build Frontend Bundle:**
   ```powershell
   cd frontend
   npm run build
   ```
5. **Verify Health Endpoint:** Query `GET /api/v1/ops/health` (authenticated admin) or `GET /api/v1/health` to confirm `databaseConnected: true`, worker heartbeat, and SMTP mode.

## Rollback Instructions
- Restore MongoDB from pre-migration `mongodump`.
- New fields (`currentVersion`, `folder`, `tags`, `deliveryState`, `humanConfidence`) are additive and backward-compatible; existing collections continue operating cleanly if older application code is rolled back.
