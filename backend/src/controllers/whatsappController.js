const crypto = require("crypto");
const Contact = require("../models/Contact");
const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const { AppError } = require("../utils/helpers");
const whatsappService = require("../services/whatsappService");
const whatsappWebService = require("../services/whatsappWebService");

function requireCampaignInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "A JSON object is required.");
  }
  const { name, template_id: templateId, audience_type: audienceType = "all", group_id: groupId, contact_id: contactId } = body;
  const validId = (value) => (typeof value === "string" && value.trim().length > 0 && value.length <= 120)
    || (typeof value === "number" && Number.isFinite(value) && value > 0);
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
    throw new AppError(400, "Campaign name must be between 2 and 120 characters.");
  }
  if ((typeof templateId !== "string" && typeof templateId !== "number")
    || !String(templateId).trim() || String(templateId).length > 120) {
    throw new AppError(400, "Select an approved WhatsApp template.");
  }
  if (!["all", "group", "contact"].includes(audienceType)) {
    throw new AppError(400, "Audience type must be all, group, or contact.");
  }
  if (audienceType === "group" && !validId(groupId)) {
    throw new AppError(400, "Select a contact group.");
  }
  if (audienceType === "contact" && !validId(contactId)) {
    throw new AppError(400, "Select a contact.");
  }
  if (body.send_now !== undefined && ![true, false, 1, 0, "1", "0"].includes(body.send_now)) {
    throw new AppError(400, "send_now must be true or false.");
  }
  if (body.send_now === false || body.send_now === 0 || body.send_now === "0") {
    if (typeof body.send_time !== "string" || Number.isNaN(Date.parse(body.send_time)) || Date.parse(body.send_time) <= Date.now()) {
      throw new AppError(400, "Choose a future campaign send time.");
    }
  }
  if (body.paramvalues !== undefined && (!body.paramvalues || typeof body.paramvalues !== "object")) {
    throw new AppError(400, "Template values must be an object or array.");
  }
  if (body.parammatch !== undefined && (!body.parammatch || typeof body.parammatch !== "object")) {
    throw new AppError(400, "Template variable matching must be an object or array.");
  }
  if (body.prevent_template_duplicates !== undefined
    && ![true, false, 1, 0, "1", "0"].includes(body.prevent_template_duplicates)) {
    throw new AppError(400, "prevent_template_duplicates must be true or false.");
  }
  return {
    name: name.trim(),
    template_id: String(templateId),
    audience_type: audienceType,
    ...(audienceType === "group" ? { group_id: String(groupId) } : {}),
    ...(audienceType === "contact" ? { contact_id: String(contactId) } : {}),
    send_now: body.send_now === undefined ? 1 : (body.send_now === true || body.send_now === 1 || body.send_now === "1" ? 1 : 0),
    ...(body.send_time ? { send_time: body.send_time } : {}),
    ...(body.paramvalues !== undefined ? { paramvalues: body.paramvalues } : {}),
    ...(body.parammatch !== undefined ? { parammatch: body.parammatch } : {}),
    prevent_template_duplicates: body.prevent_template_duplicates === true
      || body.prevent_template_duplicates === 1
      || body.prevent_template_duplicates === "1",
  };
}

function requireSendInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "A JSON object is required.");
  }
  const rawPhone = typeof body.phone === "string" ? body.phone.trim().replace(/[().\-\s]/g, "") : "";
  const phone = rawPhone.startsWith("00") ? `+${rawPhone.slice(2)}` : rawPhone;
  if (!/^\+\d{7,15}$/.test(phone)) {
    throw new AppError(400, "Enter a valid recipient phone number with country code.");
  }
  if ((typeof body.campaign_id !== "string" && typeof body.campaign_id !== "number")
    || !String(body.campaign_id).trim() || String(body.campaign_id).length > 120
    || (typeof body.campaign_id === "number" && (!Number.isFinite(body.campaign_id) || body.campaign_id <= 0))) {
    throw new AppError(400, "A WACM API campaign ID is required.");
  }
  if (body.data !== undefined && (!body.data || typeof body.data !== "object" || Array.isArray(body.data))) {
    throw new AppError(400, "Campaign variables must be an object.");
  }
  return {
    phone,
    campaign_id: String(body.campaign_id),
    ...(body.data !== undefined ? { data: body.data } : {}),
  };
}

function eligibleRecipientCount(preview) {
  const countFields = new Set([
    "eligible_count", "eligibleCount", "eligible_contacts", "eligibleContacts",
    "campaign_eligible_contacts", "campaignEligibleContacts",
    "recommended_sendable_contacts", "recommendedSendableContacts",
    "sendable_count", "sendableCount", "sendable", "ready_count", "readyCount",
    "ready_to_send", "readyToSend",
  ]);
  const pending = [preview];
  while (pending.length) {
    const current = pending.shift();
    if (!current || typeof current !== "object") continue;
    for (const [key, value] of Object.entries(current)) {
      if (countFields.has(key) && (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)))) {
        return Number(value);
      }
      if (value && typeof value === "object") pending.push(value);
    }
  }
  return null;
}

async function assertNoSuppressedContacts(companyId, input) {
  const suppressionFilter = {
    companyId,
    $or: [{ consentStatus: { $ne: "OPTED_IN" } }, { deletedAt: { $ne: null } }],
    ...(input.audience_type === "group" ? { groups: input.group_id } : {}),
  };
  if (await Contact.exists(suppressionFilter)) {
    throw new AppError(
      409,
      "The selected audience cannot be verified against this workspace's consent and archive records. Remove or suppress opted-out, unknown, or archived contacts in WACM before proceeding.",
    );
  }
}

async function requireApprovedTemplate(companyId, templateId) {
  const payload = await whatsappService.requestForCompany(companyId, "templates");
  const templates = whatsappService.collectionFrom(payload, ["templates", "items", "results"]);
  const selected = templates.find((template) =>
    String(template.id || template.template_id || "") === templateId);
  if (!selected) throw new AppError(400, "The selected template is not available in the connected WACM account.");
  const status = String(selected.status || selected.approval_status || selected.state || "").toLowerCase();
  if (status !== "approved" && status !== "active") {
    throw new AppError(400, "Only Meta-approved WhatsApp templates can be used in campaigns.");
  }
}

async function status(req, res) {
  const data = await whatsappService.connectionStatus(req.companyId);
  return res.json({ success: true, data });
}

async function connect(req, res) {
  const result = await whatsappService.saveConnection(req.companyId, req.body?.token);
  return res.json({ success: true, data: result });
}

async function disconnect(req, res) {
  await whatsappService.disconnect(req.companyId);
  return res.json({ success: true, data: { connected: false } });
}

async function templates(req, res) {
  let cloudTemplates = [];
  try {
    const payload = await whatsappService.requestForCompany(req.companyId, "templates");
    cloudTemplates = whatsappService.collectionFrom(payload, ["templates", "items", "results"]) || [];
  } catch (_) {}

  let localTemplates = [];
  try {
    localTemplates = await WhatsAppTemplate.find({ companyId: req.companyId, status: "APPROVED" }) || [];
  } catch (_) {}

  const seen = new Set();
  const merged = [];

  for (const t of [...localTemplates, ...cloudTemplates]) {
    const name = t.name || t.template_name;
    if (name && !seen.has(name)) {
      seen.add(name);
      merged.push({
        _id: t._id || t.id || t.template_id || name,
        id: t._id || t.id || t.template_id || name,
        name,
        category: t.category || "MARKETING",
        language: t.language || t.language_code || "en",
        status: t.status || "APPROVED",
        components: t.components || [],
        variableCount: t.variableCount !== undefined ? t.variableCount : (t.components?.find((c) => c.type === "BODY")?.text?.match(/\{\{\d+\}\}/g)?.length || 0),
      });
    }
  }

  return res.json({ success: true, data: { templates: merged } });
}

async function groups(req, res) {
  try {
    const payload = await whatsappService.requestForCompany(req.companyId, "groups");
    return res.json({ success: true, data: { groups: whatsappService.collectionFrom(payload, ["groups", "items", "results"]) } });
  } catch (err) {
    if (err.statusCode === 409 || err.message?.includes("WACM API token")) {
      return res.json({ success: true, data: { groups: [] } });
    }
    throw err;
  }
}

async function campaigns(req, res) {
  const type = req.query.type;
  if (type && !["regular", "api", "bot"].includes(type)) {
    throw new AppError(400, "Campaign type must be regular, api, or bot.");
  }
  const query = new URLSearchParams({ page: "1", limit: "100" });
  if (type) query.set("type", type);
  const payload = await whatsappService.requestForCompany(req.companyId, `campaigns?${query}`);
  const items = whatsappService.collectionFrom(payload, ["campaigns", "items", "results"]);
  const channel = type === "api" ? "API" : "WhatsApp";
  return res.json({ success: true, data: { campaigns: items.map((item) => whatsappService.normalizeCampaign(item, channel)) } });
}

async function audiencePreview(req, res) {
  const input = requireCampaignInput({ ...req.body, name: req.body?.name || "Audience preview" });
  await assertNoSuppressedContacts(req.companyId, input);
  const { payload, source } = await whatsappService.previewAudience(req.companyId, input);
  const preview = payload.data || payload;
  const eligibleCount = eligibleRecipientCount(preview);
  return res.json({ success: true, data: { preview, eligibleCount, source } });
}

async function createCampaign(req, res) {
  const input = requireCampaignInput(req.body);
  await assertNoSuppressedContacts(req.companyId, input);
  await requireApprovedTemplate(req.companyId, input.template_id);
  const { payload: audiencePreview, source } = await whatsappService.previewAudience(req.companyId, input);
  const preview = audiencePreview.data || audiencePreview;
  const eligibleCount = eligibleRecipientCount(preview);
  if (eligibleCount === null) {
    throw new AppError(502, `WACM ${source} did not return an eligible-recipient count. Campaign was not created.`);
  }
  if (eligibleCount === 0) {
    throw new AppError(400, "WACM found no eligible recipients. Campaign was not created.");
  }
  const requestedKey = req.get("Idempotency-Key");
  if (requestedKey && (requestedKey.length < 8 || requestedKey.length > 128 || /[\r\n]/.test(requestedKey))) {
    throw new AppError(400, "Idempotency-Key must be between 8 and 128 characters.");
  }
  const payload = await whatsappService.requestForCompany(req.companyId, "campaigns", {
    method: "POST",
    body: input,
    idempotencyKey: requestedKey || crypto.randomUUID(),
  });
  return res.status(201).json({
    success: true,
    data: { campaign: whatsappService.normalizeCampaign(payload.data || payload, "WhatsApp") },
  });
}

async function deleteCampaign(req, res) {
  const campaignId = req.params.campaignId;
  if (!campaignId || campaignId.length > 120) throw new AppError(400, "A valid WACM campaign ID is required.");
  const payload = await whatsappService.requestForCompany(
    req.companyId,
    `campaigns/${encodeURIComponent(campaignId)}`,
    { method: "DELETE" },
  );
  return res.json({ success: true, data: { result: payload.data || payload } });
}

async function sendApiCampaign(req, res) {
  const input = requireSendInput(req.body);
  const contact = await Contact.findOne({
    companyId: req.companyId,
    phone: input.phone,
    deletedAt: null,
  });
  if (!contact || contact.consentStatus !== "OPTED_IN" || contact.whatsappValid !== true) {
    throw new AppError(
      400,
      "API campaign sends require a workspace contact with recorded opt-in and verified WhatsApp reachability.",
    );
  }
  const payload = await whatsappService.requestForCompany(req.companyId, "campaigns/send", {
    method: "POST",
    body: input,
  });
  return res.status(202).json({ success: true, data: { result: payload.data || payload } });
}

async function webStatus(req, res) {
  const data = await whatsappWebService.getSessionStatus(req.companyId);
  return res.json({ success: true, data });
}

async function webDisconnect(req, res) {
  const data = await whatsappWebService.disconnectSession(req.companyId);
  return res.json({ success: true, data });
}

async function webSendTest(req, res) {
  const { phone, message } = req.body || {};
  if (!phone) {
    throw new AppError(400, "Recipient phone number is required.");
  }
  const text = message || "Hello! This is a test message from Gitakshmi WhatsApp Marketing.";
  const result = await whatsappWebService.sendTextMessage(req.companyId, phone, text);
  return res.json({ success: true, data: result });
}

module.exports = {
  audiencePreview,
  campaigns,
  connect,
  createCampaign,
  deleteCampaign,
  disconnect,
  groups,
  eligibleRecipientCount,
  requireCampaignInput,
  requireSendInput,
  sendApiCampaign,
  status,
  templates,
  webStatus,
  webDisconnect,
  webSendTest,
};
