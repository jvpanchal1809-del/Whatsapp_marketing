const crypto = require("crypto");
const Company = require("../models/Company");
const { AppError } = require("../utils/helpers");

const DEFAULT_API_BASE_URL = "https://app.wacm.in/api/v1";
const WACM_REQUEST_TIMEOUT_MS = 15000;

function parseProviderJson(text) {
  // Keep large integer IDs exact; JSON.parse would round values beyond MAX_SAFE_INTEGER.
  const losslessText = text.replace(/(:\s*)(-?(?:0|[1-9]\d{15,}))(?=\s*[,}\]])/g, (match, prefix, digits) => {
    if (Number.isSafeInteger(Number(digits))) return match;
    return `${prefix}${JSON.stringify(digits)}`;
  });
  return JSON.parse(losslessText);
}

function integrationError(statusCode, message) {
  const error = new AppError(statusCode, message);
  error.expose = true;
  return error;
}

function encryptionKey() {
  const configuredKey = (process.env.WACM_CREDENTIAL_ENCRYPTION_KEY || "").trim();
  let key;
  if (/^[a-f\d]{64}$/i.test(configuredKey)) {
    key = Buffer.from(configuredKey, "hex");
  } else if (/^[a-z\d+/]+={0,2}$/i.test(configuredKey) && configuredKey.length % 4 !== 1) {
    key = Buffer.from(configuredKey, "base64");
    const canonicalBase64 = key.toString("base64").replace(/=+$/, "");
    if (canonicalBase64 !== configuredKey.replace(/=+$/, "")) key = Buffer.alloc(0);
  } else {
    key = Buffer.alloc(0);
  }

  if (key.length !== 32) {
    const error = new AppError(
      503,
      "WACM credential encryption is not configured. Set WACM_CREDENTIAL_ENCRYPTION_KEY in backend/.env (not backend/.env.example) to a generated 32-byte base64 or 64-character hex key, then restart the backend.",
    );
    error.expose = true;
    throw error;
  }
  return key;
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(encryptedToken) {
  const [encodedIv, encodedTag, encodedCiphertext] = (encryptedToken || "").split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext) {
    throw new AppError(500, "The saved WACM credential is invalid. Reconnect the WhatsApp account.");
  }

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(500, "Could not decrypt the saved WACM credential. Check the encryption key.");
  }
}

function apiBaseUrl() {
  const baseUrl = process.env.WACM_API_BASE_URL || DEFAULT_API_BASE_URL;
  let parsedUrl;
  try {
    parsedUrl = new URL(baseUrl);
  } catch (error) {
    throw new AppError(500, "WACM_API_BASE_URL must be a valid URL.");
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost" && parsedUrl.hostname !== "127.0.0.1") {
    throw new AppError(500, "WACM_API_BASE_URL must use HTTPS.");
  }
  return baseUrl.replace(/\/+$/, "");
}

async function requestWacm(token, path, { method = "GET", body, idempotencyKey } = {}) {
  const authScheme = process.env.WACM_AUTH_SCHEME === undefined ? "Bearer" : process.env.WACM_AUTH_SCHEME.trim();
  const requestUrl = `${apiBaseUrl()}/${path.replace(/^\/+/, "")}`;
  const headers = { Accept: "application/json" };
  headers.Authorization = authScheme ? `${authScheme} ${token}` : token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  let response;
  try {
    response = await fetch(requestUrl, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(WACM_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw integrationError(504, "WACM did not respond in time. Check the provider status before retrying.");
    }
    throw integrationError(502, "Could not reach WACM. Check the provider connection and try again.");
  }

  const responseText = await response.text();
  let payload = {};
  if (responseText) {
    try {
      payload = parseProviderJson(responseText);
    } catch (error) {
      throw integrationError(502, "WACM returned an unreadable response.");
    }
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw integrationError(502, "WACM rejected the API credential. Reconnect and verify the token.");
    }
    const providerMessage = typeof payload.message === "string" ? payload.message.trim() : "";
    const requestPath = `/${path.replace(/^\/+/, "")}`.split("?")[0];
    const createCampaignNotFound = response.status === 404
      && method === "POST"
      && requestPath === "/campaigns";
    const defaultMessage = createCampaignNotFound
      ? "WACM returned 404 for POST /api/v1/campaigns. Check the provider message to determine whether the route or a campaign resource was not found. No campaign was created."
      : `WACM could not complete the request (HTTP ${response.status}).`;
    const error = integrationError(502, `${defaultMessage}${providerMessage ? ` WACM: ${providerMessage.slice(0, 240)}` : ""}`);
    error.providerStatus = response.status;
    throw error;
  }
  if (payload.status === "error" || payload.success === false) {
    throw integrationError(502, "WACM rejected the request. Verify the campaign inputs and API access.");
  }
  return payload;
}

function companyToken(company) {
  const encryptedToken = company.whatsappIntegration?.wacmTokenEncrypted;
  if (!encryptedToken) throw new AppError(409, "Connect a WACM API token in WhatsApp campaign settings first.");
  return decryptToken(encryptedToken);
}

function tokenFingerprint(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function providerCompanyId(profile) {
  const pending = [profile];
  for (let depth = 0; depth < 4 && pending.length; depth += 1) {
    const current = pending.shift();
    if (!current || typeof current !== "object" || Array.isArray(current)) continue;
    const value = current.company_id || current.companyId || current.company?.id;
    if (value !== undefined && value !== null && String(value).trim()) return String(value);
    pending.push(current.data, current.user, current.company, current.profile);
  }
  return null;
}

async function saveConnection(companyId, token) {
  if (typeof token !== "string" || token.trim().length < 8 || token.trim().length > 4096) {
    throw new AppError(400, "A valid WACM API token is required.");
  }
  const company = await Company.findById(companyId).select("+whatsappIntegration.wacmTokenEncrypted");
  if (!company) throw new AppError(404, "Company workspace was not found.");

  const normalizedToken = token.trim();
  const encryptedToken = encryptToken(normalizedToken);
  const profile = await requestWacm(normalizedToken, "me");
  const accountCompanyId = providerCompanyId(profile);
  const fingerprint = tokenFingerprint(normalizedToken);
  const duplicateConditions = [{
    "whatsappIntegration.wacmTokenFingerprint": fingerprint,
  }];
  if (accountCompanyId) {
    duplicateConditions.push({ "whatsappIntegration.wacmCompanyId": accountCompanyId });
  }
  const alreadyLinked = await Company.exists({
    _id: { $ne: company._id },
    $or: duplicateConditions,
  });
  if (alreadyLinked) {
    throw integrationError(409, "This WACM account or API token is already connected to another workspace.");
  }
  company.whatsappIntegration = {
    wacmTokenEncrypted: encryptedToken,
    ...(accountCompanyId ? { wacmCompanyId: accountCompanyId } : {}),
    wacmTokenFingerprint: fingerprint,
    wacmConfiguredAt: new Date(),
  };
  try {
    await company.save();
  } catch (error) {
    if (error.code === 11000) {
      throw integrationError(409, "This WACM account or API token is already connected to another workspace.");
    }
    throw error;
  }
  return {
    connected: true,
    configuredAt: company.whatsappIntegration.wacmConfiguredAt,
  };
}

async function connectionStatus(companyId) {
  const company = await Company.findById(companyId).select("whatsappIntegration.wacmConfiguredAt");
  if (!company) throw new AppError(404, "Company workspace was not found.");
  return {
    connected: Boolean(company.whatsappIntegration?.wacmConfiguredAt),
    configuredAt: company.whatsappIntegration?.wacmConfiguredAt || null,
  };
}

async function disconnect(companyId) {
  const company = await Company.findById(companyId).select("+whatsappIntegration.wacmTokenEncrypted");
  if (!company) throw new AppError(404, "Company workspace was not found.");
  company.whatsappIntegration = undefined;
  await company.save();
}

async function requestForCompany(companyId, path, options) {
  const company = await Company.findById(companyId).select("+whatsappIntegration.wacmTokenEncrypted");
  if (!company) throw new AppError(404, "Company workspace was not found.");
  return requestWacm(companyToken(company), path, options);
}

async function previewAudience(companyId, input) {
  try {
    const payload = await requestForCompany(companyId, "campaigns/audience-preview", {
      method: "POST",
      body: input,
    });
    return { payload, source: "audience-preview" };
  } catch (error) {
    if (error.providerStatus !== 404 || input.audience_type !== "group") throw error;
    const groupId = encodeURIComponent(input.group_id);
    try {
      const payload = await requestForCompany(companyId, `groups/${groupId}/preflight`);
      return { payload, source: "group-preflight" };
    } catch (fallbackError) {
      if (fallbackError.providerStatus !== 404) throw fallbackError;
      const notFound = integrationError(
        502,
        "WACM returned HTTP 404 for both audience preview and group preflight. Confirm the group ID exists in this WACM account, check Developer → API Logs, and ask WACM support to enable these documented endpoints. No campaign was sent.",
      );
      notFound.providerStatus = 404;
      throw notFound;
    }
  }
}

function collectionFrom(payload, keys) {
  let value = payload;
  for (let depth = 0; depth < 3 && value && !Array.isArray(value); depth += 1) {
    const key = keys.find((candidate) => Array.isArray(value[candidate]));
    if (key) return value[key];
    value = value.data;
  }
  return Array.isArray(value) ? value : [];
}

function normalizeCampaign(campaign, channel) {
  const count = (...keys) => {
    const value = keys.map((key) => campaign[key]).find((item) => item !== undefined && item !== null);
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const rawStatus = String(campaign.status || campaign.state || "Queued");
  const statusKey = rawStatus.toLowerCase();
  const status = statusKey.includes("fail") ? "Failed"
    : statusKey.includes("schedul") || statusKey.includes("queue") ? "Scheduled"
      : statusKey.includes("process") || statusKey.includes("sending") || statusKey.includes("active") ? "Sending"
        : statusKey.includes("complete") || statusKey === "sent" ? "Completed"
          : statusKey === "draft" ? "Draft" : rawStatus;
  const campaignType = String(campaign.type || campaign.campaign_type || "").toLowerCase();
  return {
    id: String(campaign.id || campaign.campaign_id || campaign._id || ""),
    name: String(campaign.name || campaign.campaign_name || "WhatsApp campaign"),
    audience: String(campaign.audience_name || campaign.group_name || campaign.audience_type || "WhatsApp contacts"),
    sent: campaign.created_at || campaign.send_time || campaign.sent_at || "",
    reached: count("total_recipients", "recipients_count", "sent_count", "total"),
    delivered: count("delivered_count", "delivered"),
    readCount: count("read_count", "read"),
    failed: count("failed_count", "failed"),
    status,
    channel: campaignType === "api" ? "API" : channel,
    template: campaign.template_name || campaign.template?.name || "",
  };
}

module.exports = {
  collectionFrom,
  connectionStatus,
  decryptToken,
  disconnect,
  encryptToken,
  normalizeCampaign,
  previewAudience,
  providerCompanyId,
  requestForCompany,
  requestWacm,
  saveConnection,
  tokenFingerprint,
};
