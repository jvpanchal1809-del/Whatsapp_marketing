# Gitakshmi WhatsApp Business Suite

A responsive React and Vite frontend for Gitakshmi. Authentication, company-scoped contacts, WACM template lookup, outbound approved-template messages, WhatsApp campaigns, dashboard counts, and company CRM leads/tasks use the backend. Reports, commerce, AI, and unconnected Super Admin modules are marked as previews and do not show fabricated operational records.

The root route opens the login UI, with signup at `/signup`. Signup creates a company owner and company workspace; Facebook login remains a placeholder. The existing workspace screens are preserved behind client-side auth/role checks.

## Development

```sh
npm install
npm run dev
```

## Validation

```sh
npm run lint
npm run build
```

## API configuration

The shared Axios client in `src/api/client.js` uses `http://localhost:5000/api/v1` by default, keeps access tokens in memory, and sends credentials for HttpOnly refresh cookies. Set `VITE_API_BASE_URL` in the frontend environment to point it at the backend API. Set the backend `CLIENT_URL` to the exact frontend origin.

Company owners, company admins, and agents see role-appropriate navigation. Company owners can create agents and company admins; company admins can create agents. WACM credentials can only be connected or disconnected by the company owner, while company admins can use the configured messaging features. Contact and CRM access is scoped to the signed-in company; agents only see records assigned to them. Backend role checks remain authoritative, and frontend route checks are not a security boundary.

Platform overview counts and the company directory/status controls are backed by platform data and restricted to Super Admin. Other Super Admin sections (plans/credits, Apps catalog, platform settings, and support) are data-free placeholders because the workflow reference marks those panels as inferred.

## Live dashboard and platform operations

The company dashboard reads company-scoped contact, outbound-message-ledger, lead, and task counts from `/api/v1/company/dashboard`. It does not report delivery/read rates because delivery callbacks are not integrated. Export downloads the currently selected live counts as CSV.

The Inbox retrieves WACM's documented `/conversations` list and `/conversations/{id}/messages` timeline on contact selection. The app maps provider conversations to existing company contacts by phone number and merges provider history with its own outbound ledger. It does not yet poll continuously or ingest webhook callbacks.

Super Admin can view platform totals and search companies; blocking a company prevents its members from using protected APIs, and reactivation restores access. Billing, subscription, plan, and credit ledgers are not implemented, so the directory does not show invented plan or usage values.

CRM leads and tasks are stored in MongoDB. Leads link to an active company contact and can be moved through New, Contacted, Qualified, Won, and Lost. Tasks may link to a lead and have due dates and Open, Completed, or Cancelled status. Company owners/admins can view company records and assign them to active agents; agents only list and update records assigned to them. Agents must already have access to the linked contact when creating a lead.

## CRM leads and tasks

The CRM screen stores leads and follow-up tasks in MongoDB. Leads link to an active company contact and can be moved through New, Contacted, Qualified, Won, and Lost. Tasks may link to a lead and have due dates and Open, Completed, or Cancelled status. Company owners can view company records and assign them to active agents; agents only list and update records assigned to them. Agents must already have access to the linked contact when creating a lead.

## WACM WhatsApp campaigns

1. Configure `WACM_CREDENTIAL_ENCRYPTION_KEY` in the backend environment with a randomly generated 32-byte key. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
2. Set `WACM_API_BASE_URL` to the WACM API base (defaults to `https://app.wacm.in/api/v1`). `WACM_AUTH_SCHEME` defaults to `Bearer`; if the WACM account requires a raw token in `Authorization`, set it to an empty value.
3. Sign in as a company owner and open Campaigns → WhatsApp setup. Save the WACM API token; the backend verifies it with WACM `/me` and stores it encrypted in that company's record.
4. Create campaigns with WACM-approved templates and eligible company contacts/groups. Sends are queued asynchronously by WACM. API campaign definitions are created in WACM, then this app can trigger one recipient via the documented `/campaigns/send` endpoint.

Never put the WACM token in frontend environment variables or browser code. The WACM encryption key must remain stable and backed up; losing it makes saved company tokens unreadable.

To try the campaign screens without WACM or sending a WhatsApp message, open Campaigns and choose **Try safe demo**. Demo templates, audiences, previews, and results are simulated in frontend memory only and disappear when the page is reloaded.

## Contacts and messaging limits

- Add or import contacts only after collecting WhatsApp opt-in. The app records the consent source and requires an explicit confirmation; phone numbers must include `+` and the country code. It does not guess a default country code yet.
- CSV import requires `name` and `phone`; `email` is optional, `wacm_group_id` can assign an existing WACM group, and other columns are stored as contact custom fields. Imports are limited to 500 records per request.
- Contacts and outbound message records are stored in MongoDB with company scoping. Creating/importing contacts also syncs them to the connected WACM account. Reachability checks use WACM's non-probing check endpoint; a number is not marked reachable unless WACM returns an explicit result.
- Campaign preview/creation refuses audiences with unknown, opted-out, or archived contacts tracked by this app. API-triggered campaign sends require a locally recorded opt-in and explicit WACM reachability result.
- The Inbox loads WACM's documented conversation and message history when a saved contact is selected, merges it with this app's outbound message ledger, and can send approved templates. It is not real-time: reopen a contact to fetch recent history. If WACM history is unavailable, the UI shows a warning and keeps locally recorded messages visible. Outbound entries show WACM's response status and message reference for lookup in WACM API Logs; `QUEUED` confirms API acceptance only, not delivery. Free-form replies are disabled until the app can reliably enforce WhatsApp's 24-hour service window. Automatic inbound synchronization, delivery/read callbacks, and real-time notifications remain pending.
- Create and submit templates in WACM/Meta. This app reads provider templates and displays their statuses; it does not create or submit templates.
