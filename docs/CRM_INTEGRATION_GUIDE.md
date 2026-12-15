# Gyanvi Chatbot -> CRM_Business Integration Guide (Developer Documentation)

This document explains how **Whatsapp_marketing** automatically pushes every completed **Gyanvi AI Chatbot** conversation into **CRM_Business** (`https://crm.gitakshmi.com`) without modifying any code inside the `CRM_Business` repository, and how developers can configure, test, or extend external CRM integrations.

---

## 1. Architecture Overview

```text
+-----------------------------------+
| Visitor / Email Campaign / Widget |
+-----------------+-----------------+
                  |
                  v  POST /api/v1/widget/chat-lead
                  |  or POST /api/v1/crm/inbound-conversation
+-----------------+----------------------------------------+
| Whatsapp_marketing Backend (Node / Express, Port 9009)   |
|  1. Upserts Contact & Lead + saves conversationTranscript|
|  2. Calls crmWebhookService.formatConversationPayload()  |
|  3. Calls forwardConversationToExternalCrm() [non-fatal] |
+-----------------+------------------------+---------------+
                  |                        |
   (Primary)      |                        | (Optional Generic Webhook)
   Server-to-Server POST                   v
                  |              EXTERNAL_CRM_WEBHOOK_URL
                  v
+-----------------+----------------------------------------+
| CRM_Business Server (https://crm.gitakshmi.com)          |
|  POST /api/public/inquiry                                |
|  Headers: Content-Type: application/json                 |
|           x-api-key: <CRM_BUSINESS_API_KEY (Company._id)>|
|  Query:   ?apiKey=<CRM_BUSINESS_API_KEY>                 |
|                                                          |
|  -> Valid active Company?                                |
|     * Duplicate Lead (email/phone) -> Appends to notes   |
|     * New visitor                  -> Creates Inquiry    |
+----------------------------------------------------------+
```

### Why Server-to-Server Forwarding?
In `CRM_Business/server/routes/publicRoutes.js`, `publicCors` only permits `allowedHeaders: ["Content-Type"]`. Calling `POST /api/public/inquiry` directly from a browser with an `x-api-key` header fails CORS preflight. Forwarding from the **Whatsapp_marketing** Node backend (`backend/src/services/crmWebhookService.js`) bypasses browser CORS and sends both the `x-api-key` header and `?apiKey=` query parameter cleanly.

---

## 2. Quick Setup (`backend/.env`)

Open `Whatsapp_marketing/backend/.env` and configure the CRM_Business environment variables:

```env
# Live CRM_Business endpoint
CRM_BUSINESS_API_URL=https://crm.gitakshmi.com/api/public/inquiry

# Local development alternative:
# CRM_BUSINESS_API_URL=http://127.0.0.1:5000/api/public/inquiry

# REQUIRED: Active Company._id (24-char MongoDB ObjectId) from CRM_Business
CRM_BUSINESS_API_KEY=<YOUR_CRM_BUSINESS_COMPANY_OBJECT_ID>

# OPTIONAL: Route inquiries to a specific Branch._id in CRM_Business
CRM_BUSINESS_BRANCH_ID=
```

### How to Find `CRM_BUSINESS_API_KEY`
In `CRM_Business/server/controllers/publicInquiryController.js`:
```js
const apiKey = req.headers["x-api-key"] || req.query.apiKey;
const company = await Company.findOne({ _id: apiKey, status: "active" });
```
- `CRM_BUSINESS_API_KEY` **must equal the active `Company._id`** from the `CRM_Business` MongoDB `companies` collection where `status === "active"`.
- After updating `backend/.env`, **restart the `Whatsapp_marketing` backend server** (`npm start` / PM2 / IIS) so the new values take effect.

---

## 3. Trigger Points in `Whatsapp_marketing`

Every Gyanvi conversation is formatted and forwarded automatically (non-fatally, 6-second timeout) from two controllers:

1. **Chatbot Widget Submission** — `POST /api/v1/widget/chat-lead` (alias `POST /api/public/widget/chat-lead`)
   - Controller: `backend/src/controllers/widgetController.js` (`submitChatLead`)
   - Forwards `conversationPayload` via `forwardConversationToExternalCrm()` and returns `crmSyncResult` inside `data.crmSyncResult`.
2. **Direct / Inbound Conversation API** — `POST /api/v1/crm/inbound-conversation`
   - Controller: `backend/src/controllers/crmController.js` (`addInboundConversation`)
   - Also formats and forwards via `forwardConversationToExternalCrm()` and includes `crmSyncResult` in the JSON response.

---

## 4. Payload Mapping (`Whatsapp_marketing` -> `CRM_Business`)

Implemented in `backend/src/services/crmWebhookService.js` (`formatCrmBusinessInquiryPayload`):

| `CRM_Business` Field | Required? | Source in `Whatsapp_marketing` | Fallback if Empty |
| :--- | :--- | :--- | :--- |
| `name` | **Yes** | `contact.name` | `"Chatbot Visitor"` |
| `email` | **Yes** | `contact.email` (lowercased) | `"chatbot-visitor@gitakshmi.com"` |
| `phone` | **Yes** | `contact.phone` | `"+910000000000"` |
| `message` | No | Formatted summary + full `[BOT]`/`[USER]` transcript | `"User completed chatbot flow."` |
| `source` | No | `"Gyanvi Chatbot • <sourceGroup>"` or `"Gyanvi Chatbot"` | `"Gyanvi Chatbot"` |
| `website` | No | Public base URL resolved from request (`getPublicBaseUrl(req)`) | `""` |
| `city` | No | `locationObj.city` or `contact.customFields.city` or location prefix | `""` |
| `address` | No | `lead.location` / formatted browser location | `""` |
| `location` | No | `lead.location` / formatted browser location | `""` |
| `course` | No | `lead.templateName` (campaign/template name) | `"Enterprise Communication"` |
| `branchId` | No | `process.env.CRM_BUSINESS_BRANCH_ID` (sent only if non-empty) | Omitted |

### Example Outbound JSON Sent to `POST https://crm.gitakshmi.com/api/public/inquiry`

```json
{
  "name": "Jayesh Panchal",
  "email": "jayesh.panchal@gitakshmi.com",
  "phone": "+918511044595",
  "message": "[Gyanvi AI Chatbot Conversation]\nCampaign / Template: Webinar & Free Demo Booking\nSource Group: Enterprise Applications (Verified: VERIFIED)\nInterest: YES\nLocation: Ahmedabad, Gujarat\n\n--- Conversation Transcript ---\n[BOT]: Hi Jayesh! How can I help?\n[USER]: Want a demo for CRM sync.",
  "source": "Gyanvi Chatbot • Enterprise Applications",
  "website": "https://campaigns.gitakshmi.com",
  "city": "Ahmedabad",
  "address": "Ahmedabad, Gujarat",
  "location": "Ahmedabad, Gujarat",
  "course": "Webinar & Free Demo Booking"
}
```

### Expected `CRM_Business` Responses

- **`201 Created`** — New `Inquiry` created (`status: "Open"`):
  ```json
  { "success": true, "message": "Inquiry received successfully.", "data": { "_id": "...", "status": "Open" } }
  ```
- **`200 OK`** — Existing non-deleted `Lead` matched by `email` or `phone` for that `companyId`; inquiry details appended to `existingLead.notes`:
  ```json
  { "success": true, "message": "Lead updated with new inquiry details.", "leadId": "...", "isUpdate": true }
  ```
- **`401 Unauthorized`** — Missing `x-api-key` / `apiKey`.
- **`400 Bad Request`** — Missing `name`, `email`, or `phone`.
- **`404 Not Found`** — `Company not found or inactive.` (check `CRM_BUSINESS_API_KEY` matches an active `Company._id`).

---

## 5. Additional Integration Options (Webhook & Pull API)

### Option A: Generic External Webhook (Push)
If you also want to push the full structured `conversationPayload` JSON (with `conversationTranscript` array, `groupValidationStatus`, `stage`, `value`) to another system or middleware (Zapier/n8n/custom CRM), set in `backend/.env`:

```env
EXTERNAL_CRM_WEBHOOK_URL=https://your-other-crm.example.com/webhooks/gyanvi
EXTERNAL_CRM_WEBHOOK_SECRET=your_shared_secret
```
Headers sent: `Content-Type: application/json`, `x-crm-webhook-secret`, and `x-api-key`.

### Option B: Pull Conversations via REST API
Another CRM or sync worker can pull stored Gyanvi conversations from `Whatsapp_marketing`:

- **Endpoint:** `GET /api/v1/crm/conversations?since=2026-12-01T00:00:00Z&limit=100`
- **Optional filters:** `since` (ISO date), `group`, `stage` (`NEW`, `CONTACTED`, `QUALIFIED`, `WON`, `LOST`), `limit` (1–500, default `100`)
- **Auth:** Either a user `Authorization: Bearer <JWT>` OR configure `EXTERNAL_CRM_API_KEY` in `backend/.env` and pass `x-api-key: <EXTERNAL_CRM_API_KEY>` (with optional `?companyId=<id>`).

---

## 6. Developer Testing & Troubleshooting

### 1. Test `CRM_Business` Endpoint Reachability
Verify the live `CRM_Business` public route responds (without an API key, it should return `401`, confirming routing and SSL work):
```bash
curl -i -X POST https://crm.gitakshmi.com/api/public/inquiry \
  -H "Content-Type: application/json" \
  -d "{}"
```
Expected: `HTTP/1.1 401` with `{"success":false,"message":"Missing x-api-key."}`.

### 2. Test Live Lead Forwarding Using Your Active `Company._id`
```bash
curl -i -X POST "https://crm.gitakshmi.com/api/public/inquiry" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <YOUR_ACTIVE_COMPANY_ID>" \
  -d '{
    "name": "Test Integration Lead",
    "email": "test.integration@example.com",
    "phone": "+919999999999",
    "source": "Gyanvi Chatbot",
    "message": "Integration verification test"
  }'
```

### 3. Check `Whatsapp_marketing` Backend Logs
- **Success:**
  `✓ [CRM_BUSINESS SYNC] Conversation (<leadId>) delivered to https://crm.gitakshmi.com/api/public/inquiry (New Inquiry <id>)`
- **Inactive/Invalid Company Key (`404`):**
  `⚠️ [CRM_BUSINESS SYNC] HTTP 404 from ...: Company not found or inactive.` -> Verify `CRM_BUSINESS_API_KEY` in `backend/.env` equals an `active` `Company._id` in `CRM_Business`.
- **Missing Key:**
  `crmSyncResult.crmBusiness.reason`: `"CRM_BUSINESS_API_KEY (CRM_Business Company ID) not configured in backend/.env"`.
- **Network / Timeout (6000ms):**
  Non-fatal — the lead and email still save in `Whatsapp_marketing`, and `⚠️ [CRM_BUSINESS SYNC] Error reaching ...` is logged.
