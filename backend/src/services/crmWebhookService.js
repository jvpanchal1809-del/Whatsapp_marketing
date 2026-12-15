/**
 * Formats a Lead + Contact record into a standardized Gyanvi CRM Conversation payload.
 */
function formatConversationPayload({ lead, contact, groupValidation = null, locationObj = null, websiteUrl = "" }) {
  const resolvedLocation = lead?.location || locationObj?.formatted || "";
  const resolvedCity = locationObj?.city
    || contact?.customFields?.city
    || (resolvedLocation && !resolvedLocation.includes("Verified") ? resolvedLocation.split(",")[0].trim() : "");

  const populatedAgent =
    lead?.assignedAgentId && typeof lead.assignedAgentId === "object" && lead.assignedAgentId.name !== undefined
      ? {
          id: String(lead.assignedAgentId._id),
          name: lead.assignedAgentId.name || "",
          email: lead.assignedAgentId.email || "",
        }
      : null;

  const populatedCompany =
    lead?.companyId && typeof lead.companyId === "object" && lead.companyId.name !== undefined
      ? {
          id: String(lead.companyId._id),
          name: lead.companyId.name || "",
        }
      : null;

  return {
    event: "gyanvi.conversation.recorded",
    leadId: lead?._id ? String(lead._id) : "",
    contactId: contact?._id ? String(contact._id) : "",
    title: lead?.title || "",
    customer: {
      name: contact?.name || "",
      email: contact?.email || "",
      phone: contact?.phone || "",
      groups: Array.isArray(lead?.contactGroups) && lead.contactGroups.length
        ? lead.contactGroups
        : (Array.isArray(contact?.groups) ? contact.groups : []),
    },
    assignedAgent: populatedAgent,
    company: populatedCompany,
    sourceGroup: lead?.sourceGroup || groupValidation?.sourceGroup || "",
    groupValidated: Boolean(lead?.groupValidated ?? groupValidation?.isValid),
    groupValidationStatus: lead?.groupValidationStatus || groupValidation?.status || "",
    templateName: lead?.templateName || "",
    interest: lead?.chatInterest || "",
    stage: lead?.stage || "NEW",
    value: Number(lead?.value || 0),
    chatSessionId: lead?.chatSessionId || "",
    externalCrmSync: lead?.externalCrmSync || { status: "PENDING" },
    location: resolvedLocation,
    city: resolvedCity,
    website: websiteUrl || "",
    notes: lead?.notes || "",
    conversationTranscript: Array.isArray(lead?.conversationTranscript)
      ? lead.conversationTranscript.map((m) => ({
          sender: m.sender || "user",
          text: m.text || "",
          timestamp: m.timestamp || null,
        }))
      : [],
    createdAt: lead?.createdAt || new Date().toISOString(),
    updatedAt: lead?.updatedAt || new Date().toISOString(),
  };
}

/**
 * Formats Gyanvi conversation payload strictly for CRM_Business:
 * POST /api/public/inquiry (or /api/public/external/inquiries/single)
 * Required in CRM_Business: name, email, phone + x-api-key (CRM_Business Company._id)
 */
function formatCrmBusinessInquiryPayload(conversationPayload) {
  const customer = conversationPayload.customer || {};
  const transcriptLines = Array.isArray(conversationPayload.conversationTranscript) && conversationPayload.conversationTranscript.length > 0
    ? conversationPayload.conversationTranscript
        .map((m) => `[${String(m.sender || "user").toUpperCase()}]: ${m.text || ""}`)
        .join("\n")
    : "User completed chatbot flow.";

  const groupBadge = conversationPayload.sourceGroup
    ? `${conversationPayload.sourceGroup} (${conversationPayload.groupValidated ? "Verified" : "Unverified"}${conversationPayload.groupValidationStatus ? `: ${conversationPayload.groupValidationStatus}` : ""})`
    : "Direct Visitor";

  const rawInterest = String(conversationPayload.interest || "").trim().toUpperCase();
  const isInterested = rawInterest === "YES" || rawInterest.includes("YES");
  const isNotInterested = rawInterest === "NO" || rawInterest === "NOT_INTERESTED" || rawInterest.includes("NOT");
  const isPartial = rawInterest === "IN_PROGRESS";
  const interestLabel = isInterested
    ? "INTERESTED"
    : isNotInterested
      ? "NOT_INTERESTED"
      : isPartial
        ? "IN_PROGRESS"
        : rawInterest || "NEED_DETAILS";

  const formattedMessage = [
    "[Gyanvi AI Chatbot Conversation]",
    `Interest Verdict: ${interestLabel}`,
    `Campaign / Template: ${conversationPayload.templateName || "Direct Inquiry"}`,
    `Source Group: ${groupBadge}`,
    `Stage: ${conversationPayload.stage || "NEW"}`,
    `Location: ${conversationPayload.location || "Browser Verified"}`,
    "",
    "--- Conversation Transcript ---",
    transcriptLines,
  ].join("\n");

  const body = {
    name: (customer.name || "Chatbot Visitor").trim(),
    email: (customer.email || "chatbot-visitor@gitakshmi.com").trim().toLowerCase(),
    phone: (customer.phone || "+910000000000").trim(),
    message: formattedMessage,
    source: conversationPayload.sourceGroup
      ? `Gyanvi Chatbot • ${interestLabel} • ${conversationPayload.sourceGroup}`
      : `Gyanvi Chatbot • ${interestLabel}`,
    website: conversationPayload.website || "",
    city: conversationPayload.city || "",
    address: conversationPayload.location || "",
    location: conversationPayload.location || "",
    course: `${conversationPayload.templateName || "Enterprise Communication"} [${interestLabel}]`,
  };

  const branchId = (process.env.CRM_BUSINESS_BRANCH_ID || "").trim();
  if (branchId) {
    body.branchId = branchId;
  }

  return body;
}

const AuditLog = require("../models/AuditLog");

/**
 * Pushes a single HTTP JSON POST with bounded timeout and retry backoff on 5xx / transient network errors.
 */
async function postJsonWithTimeout(url, headers, body, timeoutMs = 5000, maxAttempts = 2) {
  let lastResult = { ok: false, status: 0, data: null, raw: "Request failed", attempts: 0 };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await response.text().catch(() => "");
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch {}
      lastResult = { ok: response.ok, status: response.status, data: json, raw: text, attempts: attempt };
      if (response.ok || response.status < 500) {
        return lastResult;
      }
    } catch (err) {
      clearTimeout(timer);
      lastResult = {
        ok: false,
        status: 0,
        data: null,
        raw: err?.name === "AbortError" ? `Timeout after ${timeoutMs}ms` : (err?.message || "Network error"),
        attempts: attempt,
      };
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
  return lastResult;
}

/**
 * Forwards every Gyanvi chatbot conversation to:
 * 1) CRM_Business (/api/public/inquiry with x-api-key = Company._id)
 * 2) Optional generic EXTERNAL_CRM_WEBHOOK_URL
 */
async function forwardConversationToExternalCrm(payload) {
  const results = { crmBusiness: null, webhook: null };
  const logCompanyId = payload?.company?.id || null;

  // 1. Direct CRM_Business Integration
  const crmBizUrl = (process.env.CRM_BUSINESS_API_URL || "").trim();
  const crmBizApiKey = (process.env.CRM_BUSINESS_API_KEY || "").trim();
  const crmBizBranchId = (process.env.CRM_BUSINESS_BRANCH_ID || "").trim();

  if (crmBizUrl && crmBizApiKey) {
    try {
      const crmBody = formatCrmBusinessInquiryPayload(payload);
      const targetUrl = crmBizUrl.includes("apiKey=")
        ? crmBizUrl
        : `${crmBizUrl}${crmBizUrl.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(crmBizApiKey)}`;

      const res = await postJsonWithTimeout(targetUrl, { "x-api-key": crmBizApiKey }, crmBody, 5000, 2);
      if (res.ok) {
        console.log(
          `✓ [CRM_BUSINESS SYNC] Conversation (${payload.leadId || crmBody.email}) delivered to ${crmBizUrl}`,
          res.data?.isUpdate ? `(Updated Lead ${res.data.leadId})` : `(New Inquiry ${res.data?.data?._id || ""})`
        );
        results.crmBusiness = { forwarded: true, status: res.status, attempts: res.attempts, data: res.data };
        if (logCompanyId) {
          await AuditLog.create({
            companyId: logCompanyId,
            action: "CRM_SYNC_SUCCESS",
            resourceType: "Lead",
            resourceId: String(payload.leadId || ""),
            details: `Synced chatbot lead to CRM_Business (HTTP ${res.status}, attempts=${res.attempts})`,
          }).catch(() => {});
        }
      } else {
        console.warn(`⚠️ [CRM_BUSINESS SYNC] HTTP ${res.status} from ${crmBizUrl}:`, res.data?.message || res.raw);
        results.crmBusiness = { forwarded: false, status: res.status, attempts: res.attempts, error: res.data?.message || res.raw };
        if (logCompanyId) {
          await AuditLog.create({
            companyId: logCompanyId,
            action: "CRM_SYNC_FAILED",
            resourceType: "Lead",
            resourceId: String(payload.leadId || ""),
            details: `CRM_Business sync failed after ${res.attempts} attempt(s): ${res.data?.message || res.raw}`.slice(0, 300),
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn(`⚠️ [CRM_BUSINESS SYNC] Error reaching ${crmBizUrl}:`, err.message);
      results.crmBusiness = { forwarded: false, error: err.message };
    }
  } else {
    results.crmBusiness = {
      forwarded: false,
      status: "DISCONNECTED",
      reason: !crmBizApiKey
        ? "CRM_BUSINESS_API_KEY not configured in backend/.env"
        : (!crmBizBranchId ? "CRM_BUSINESS_BRANCH_ID not configured in backend/.env" : "CRM_BUSINESS_API_URL not configured"),
    };
  }

  // 2. Generic External CRM Webhook
  const webhookUrl = (process.env.EXTERNAL_CRM_WEBHOOK_URL || "").trim();
  if (webhookUrl) {
    try {
      const headers = {};
      const secret = (process.env.EXTERNAL_CRM_WEBHOOK_SECRET || process.env.EXTERNAL_CRM_API_KEY || "").trim();
      if (secret) {
        headers["x-crm-webhook-secret"] = secret;
        headers["x-api-key"] = secret;
      }

      const res = await postJsonWithTimeout(webhookUrl, headers, payload, 5000, 2);
      if (res.ok) {
        console.log(`✓ [EXTERNAL CRM WEBHOOK] Forwarded Gyanvi conversation (${payload.leadId}) to ${webhookUrl}`);
        results.webhook = { forwarded: true, status: res.status, attempts: res.attempts };
      } else {
        console.warn(`⚠️ [EXTERNAL CRM WEBHOOK] HTTP ${res.status} from ${webhookUrl}`);
        results.webhook = { forwarded: false, status: res.status, attempts: res.attempts };
      }
    } catch (err) {
      console.warn(`⚠️ [EXTERNAL CRM WEBHOOK] Failed to forward to ${webhookUrl}:`, err.message);
      results.webhook = { forwarded: false, error: err.message };
    }
  }

  return results;
}

module.exports = {
  formatConversationPayload,
  formatCrmBusinessInquiryPayload,
  forwardConversationToExternalCrm,
  async resyncLeadToExternalCrm(leadDoc, websiteUrl = "") {
    if (!leadDoc) return null;
    const payload = formatConversationPayload({
      lead: leadDoc,
      contact: leadDoc.contactId || {},
      websiteUrl,
    });
    const syncResult = await forwardConversationToExternalCrm(payload);
    const crmBiz = syncResult?.crmBusiness;
    leadDoc.externalCrmSync = {
      status: crmBiz?.forwarded
        ? "SYNCED"
        : crmBiz?.status === "DISCONNECTED"
          ? "DISCONNECTED"
          : "FAILED",
      syncedAt: crmBiz?.forwarded ? new Date() : leadDoc.externalCrmSync?.syncedAt || null,
      externalInquiryId: String(crmBiz?.data?.data?._id || leadDoc.externalCrmSync?.externalInquiryId || ""),
      externalLeadId: String(crmBiz?.data?.leadId || leadDoc.externalCrmSync?.externalLeadId || ""),
      lastError: crmBiz?.forwarded ? "" : String(crmBiz?.error || crmBiz?.reason || "").slice(0, 300),
      attempts: (leadDoc.externalCrmSync?.attempts || 0) + (crmBiz?.attempts || 1),
    };
    await leadDoc.save().catch(() => {});
    return { payload, syncResult, externalCrmSync: leadDoc.externalCrmSync };
  },
};
