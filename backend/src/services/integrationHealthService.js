const AuditLog = require("../models/AuditLog");
const WebhookDelivery = require("../models/WebhookDelivery");
const { checkSmtpProviderHealth } = require("./smtpProviderService");

function isSafeHttpUrl(raw = "") {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

async function pingEndpointWithRetry(url, headers = {}, timeoutMs = 3500, maxRetries = 2) {
  let lastError = "";
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { method: "GET", headers, signal: controller.signal });
      clearTimeout(timer);
      return { reachable: true, httpStatus: resp.status, ok: resp.ok || resp.status < 500, attempts: attempt };
    } catch (err) {
      clearTimeout(timer);
      lastError = err?.name === "AbortError" ? `Timed out after ${timeoutMs}ms` : (err?.message || "Network error");
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  }
  return { reachable: false, httpStatus: null, ok: false, error: lastError, attempts: maxRetries };
}

async function getIntegrationsReadinessStatus(companyId) {
  const crmUrl = (process.env.CRM_BUSINESS_API_URL || "").trim();
  const crmKey = (process.env.CRM_BUSINESS_API_KEY || "").trim();
  const crmBranchId = (process.env.CRM_BUSINESS_BRANCH_ID || "").trim();
  const crmMissing = [];
  if (!crmUrl) crmMissing.push("CRM_BUSINESS_API_URL");
  if (!crmKey) crmMissing.push("CRM_BUSINESS_API_KEY");
  if (!crmBranchId) crmMissing.push("CRM_BUSINESS_BRANCH_ID");

  const aiCoreUrl = (process.env.GYANVI_AI_CORE_URL || "").trim();
  const aiToken = (process.env.GYANVI_AI_SERVICE_TOKEN || "").trim();
  const aiMissing = [];
  if (!aiCoreUrl) aiMissing.push("GYANVI_AI_CORE_URL");

  const imapConfigured = Boolean(
    (process.env.IMAP_USER && process.env.IMAP_PASS) ||
    (process.env.IMAP_ACCOUNTS && process.env.IMAP_ACCOUNTS !== "[]")
  );

  const [smtpHealth, recentIntegrationLogs, recentWebhookDeliveries] = await Promise.all([
    checkSmtpProviderHealth().catch(() => ({ configured: false, verified: false })),
    companyId
      ? AuditLog.find({
          companyId,
          action: { $in: ["INTEGRATION_HEALTH_CHECK", "CRM_SYNC_SUCCESS", "CRM_SYNC_FAILED"] },
        })
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
      : [],
    companyId
      ? WebhookDelivery.find({ companyId }).sort({ createdAt: -1 }).limit(10).lean()
      : [],
  ]);

  return {
    crmBusiness: {
      key: "crm_business",
      name: "CRM_Business Lead Sync",
      status: crmMissing.length === 0 ? "CONFIGURED" : "DISCONNECTED",
      classification: crmMissing.length === 0 ? "READY_FOR_PING" : "EXTERNAL_DEPENDENCY_BLOCKED",
      endpointHost: isSafeHttpUrl(crmUrl) ? new URL(crmUrl).origin : "",
      hasApiKey: Boolean(crmKey),
      hasBranchId: Boolean(crmBranchId),
      missingEnvVars: crmMissing,
      instructions: "Set CRM_BUSINESS_API_URL, CRM_BUSINESS_API_KEY (CRM Company ID), and CRM_BUSINESS_BRANCH_ID in backend/.env, then restart backend and click Test Connection.",
    },
    gyanviAi: {
      key: "gyanvi_ai",
      name: "Gyanvi AI Marketing Intelligence",
      status: aiCoreUrl ? "CONFIGURED_REMOTE" : "LOCAL_FALLBACK",
      modeLabel: aiCoreUrl ? "Remote Gyanvi AI Core + Local Fallback" : "Local Deterministic Rules Engine (Core Unconfigured)",
      endpointHost: isSafeHttpUrl(aiCoreUrl) ? new URL(aiCoreUrl).origin : "",
      hasServiceToken: Boolean(aiToken),
      missingEnvVars: aiMissing,
      instructions: "Platform runs cleanly via local deterministic rules. To connect self-hosted Gyanvi AI Core, set GYANVI_AI_CORE_URL and GYANVI_AI_SERVICE_TOKEN in backend/.env.",
    },
    smtp: {
      key: "smtp",
      name: "Email SMTP Dispatch",
      status: smtpHealth.configured ? (smtpHealth.verified ? "CONNECTED" : "CONFIGURED") : "DISCONNECTED",
      host: process.env.SMTP_HOST || "",
      port: Number(process.env.SMTP_PORT || 587),
      verified: Boolean(smtpHealth.verified),
      simulateOnly: process.env.SMTP_SIMULATE_ONLY === "true",
      missingEnvVars: smtpHealth.configured ? [] : ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"],
    },
    imap: {
      key: "imap",
      name: "IMAP Reply & Bounce Sync",
      status: imapConfigured ? "CONFIGURED" : "DISCONNECTED",
      host: process.env.IMAP_HOST || "",
      missingEnvVars: imapConfigured ? [] : ["IMAP_HOST", "IMAP_USER", "IMAP_PASS"],
    },
    recentLogs: recentIntegrationLogs,
    recentWebhookDeliveries,
  };
}

async function testIntegrationConnection(integrationKey, companyId, actor = null) {
  const readiness = await getIntegrationsReadinessStatus(companyId);
  let testResult = { key: integrationKey, status: "DISCONNECTED", ok: false, detail: "" };

  if (integrationKey === "crm_business") {
    const url = (process.env.CRM_BUSINESS_API_URL || "").trim();
    const apiKey = (process.env.CRM_BUSINESS_API_KEY || "").trim();
    if (!url || !apiKey || !process.env.CRM_BUSINESS_BRANCH_ID) {
      testResult = {
        key: "crm_business",
        status: "DISCONNECTED",
        ok: false,
        missingEnvVars: readiness.crmBusiness.missingEnvVars,
        detail: `Disconnected: missing required configuration (${readiness.crmBusiness.missingEnvVars.join(", ")}).`,
      };
    } else if (!isSafeHttpUrl(url)) {
      testResult = { key: "crm_business", status: "DISCONNECTED", ok: false, detail: "Invalid CRM_BUSINESS_API_URL." };
    } else {
      const originHealthUrl = `${new URL(url).origin}/api/health`;
      const ping = await pingEndpointWithRetry(originHealthUrl, { "x-api-key": apiKey }, 4000, 2);
      testResult = {
        key: "crm_business",
        status: ping.ok ? "CONNECTED" : "UNREACHABLE",
        ok: ping.ok,
        httpStatus: ping.httpStatus,
        attempts: ping.attempts,
        detail: ping.ok
          ? `CRM_Business endpoint responded cleanly (HTTP ${ping.httpStatus}).`
          : `CRM_Business unreachable (${ping.error || `HTTP ${ping.httpStatus}`}).`,
      };
    }
  } else if (integrationKey === "gyanvi_ai") {
    const aiUrl = (process.env.GYANVI_AI_CORE_URL || "").trim();
    if (!aiUrl || !isSafeHttpUrl(aiUrl)) {
      testResult = {
        key: "gyanvi_ai",
        status: "LOCAL_FALLBACK",
        ok: true,
        missingEnvVars: ["GYANVI_AI_CORE_URL"],
        detail: "GYANVI_AI_CORE_URL is not configured. Operating safely in Local Deterministic Fallback mode.",
      };
    } else {
      const healthUrl = `${aiUrl.replace(/\/+$/, "")}/health`;
      const headers = process.env.GYANVI_AI_SERVICE_TOKEN
        ? { Authorization: `Bearer ${process.env.GYANVI_AI_SERVICE_TOKEN}` }
        : {};
      const ping = await pingEndpointWithRetry(healthUrl, headers, 3500, 2);
      testResult = {
        key: "gyanvi_ai",
        status: ping.ok ? "CONNECTED" : "UNREACHABLE_USING_FALLBACK",
        ok: ping.ok,
        httpStatus: ping.httpStatus,
        attempts: ping.attempts,
        detail: ping.ok
          ? `Connected to self-hosted Gyanvi AI Core (HTTP ${ping.httpStatus}).`
          : `Gyanvi AI Core unreachable (${ping.error || `HTTP ${ping.httpStatus}`}); local deterministic fallback remains active.`,
      };
    }
  } else if (integrationKey === "smtp") {
    const smtp = await checkSmtpProviderHealth();
    testResult = {
      key: "smtp",
      status: smtp.verified ? "CONNECTED" : (smtp.configured ? "UNVERIFIED" : "DISCONNECTED"),
      ok: Boolean(smtp.verified),
      detail: smtp.verified ? "SMTP transporter verified successfully." : (smtp.error || "SMTP credentials missing or unverified."),
    };
  }

  if (companyId) {
    await AuditLog.create({
      companyId,
      actorId: actor?._id || null,
      actorEmail: actor?.email || "system",
      actorRole: actor?.role || "COMPANY_ADMIN",
      action: "INTEGRATION_HEALTH_CHECK",
      resourceType: "Integration",
      resourceId: integrationKey,
      details: `${testResult.key}: ${testResult.status} — ${testResult.detail}`.slice(0, 400),
    }).catch(() => {});
  }

  return testResult;
}

module.exports = {
  getIntegrationsReadinessStatus,
  testIntegrationConnection,
  pingEndpointWithRetry,
};
