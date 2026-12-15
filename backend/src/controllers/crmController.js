const mongoose = require("mongoose");
const Company = require("../models/Company");
const Contact = require("../models/Contact");
const CrmTask = require("../models/CrmTask");
const Lead = require("../models/Lead");
const User = require("../models/User");
const { AppError, getPublicBaseUrl } = require("../utils/helpers");
const { validateAndResolveConversationGroup } = require("../services/groupValidationService");
const { formatConversationPayload, forwardConversationToExternalCrm, resyncLeadToExternalCrm } = require("../services/crmWebhookService");

const LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"];
const TASK_STATUSES = ["OPEN", "COMPLETED", "CANCELLED"];

function text(value, field, maxLength, { required = false } = {}) {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null)) return "";
    throw new AppError(400, `${field} must be text.`);
  }
  const normalized = value.trim();
  if ((required && !normalized) || normalized.length > maxLength) {
    throw new AppError(400, `${field} is required and must be at most ${maxLength} characters.`);
  }
  return normalized;
}

function validId(value, field) {
  if (!mongoose.isValidObjectId(value)) throw new AppError(400, `${field} must be a valid ID.`);
  return value;
}

function validateLeadInput(input, { partial = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError(400, "Lead details must be a JSON object.");
  }
  const result = {};
  if (!partial || input.contactId !== undefined) result.contactId = validId(input.contactId, "Contact");
  if (!partial || input.title !== undefined) result.title = text(input.title, "Lead title", 160, { required: true });
  if (!partial || input.notes !== undefined) result.notes = text(input.notes, "Lead notes", 2000);
  if (!partial || input.stage !== undefined) {
    result.stage = input.stage === undefined && partial ? undefined : input.stage || "NEW";
    if (result.stage !== undefined && !LEAD_STAGES.includes(result.stage)) {
      throw new AppError(400, `Lead stage must be one of ${LEAD_STAGES.join(", ")}.`);
    }
  }
  if (!partial || input.value !== undefined) {
    const value = input.value === undefined ? 0 : Number(input.value);
    if (!Number.isFinite(value) || value < 0 || value > 1000000000) {
      throw new AppError(400, "Lead value must be between 0 and 1,000,000,000.");
    }
    result.value = value;
  }
  if (input.assignedAgentId !== undefined) {
    result.assignedAgentId = input.assignedAgentId === null || input.assignedAgentId === ""
      ? null
      : validId(input.assignedAgentId, "Assigned agent");
  }
  return result;
}

function validateTaskInput(input, { partial = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError(400, "Task details must be a JSON object.");
  }
  const result = {};
  if (!partial || input.title !== undefined) result.title = text(input.title, "Task title", 160, { required: true });
  if (!partial || input.notes !== undefined) result.notes = text(input.notes, "Task notes", 2000);
  if (!partial || input.leadId !== undefined) {
    result.leadId = input.leadId === null || input.leadId === "" || input.leadId === undefined
      ? null
      : validId(input.leadId, "Lead");
  }
  if (!partial || input.dueAt !== undefined) {
    if (input.dueAt === null || input.dueAt === "") result.dueAt = null;
    else if (input.dueAt === undefined) result.dueAt = null;
    else {
      result.dueAt = new Date(input.dueAt);
      if (Number.isNaN(result.dueAt.getTime())) throw new AppError(400, "Task due date must be a valid date.");
    }
  }
  if (!partial || input.status !== undefined) {
    result.status = input.status === undefined && partial ? undefined : input.status || "OPEN";
    if (result.status !== undefined && !TASK_STATUSES.includes(result.status)) {
      throw new AppError(400, `Task status must be one of ${TASK_STATUSES.join(", ")}.`);
    }
  }
  if (input.assignedAgentId !== undefined) {
    result.assignedAgentId = input.assignedAgentId === null || input.assignedAgentId === ""
      ? null
      : validId(input.assignedAgentId, "Assigned agent");
  }
  return result;
}

function accessFilter(req) {
  return {
    companyId: req.companyId,
    archivedAt: null,
    ...(req.user?.role === "AGENT" ? { assignedAgentId: req.user._id } : {}),
  };
}

async function validateAssignee(companyId, agentId) {
  if (!agentId) return null;
  const agent = await User.findOne({
    _id: agentId,
    companyId,
    role: "AGENT",
    status: "ACTIVE",
  }).select("_id");
  if (!agent) throw new AppError(400, "Choose an active agent from this company.");
  return agent._id;
}

async function accessibleContact(req, contactId) {
  const contact = await Contact.findOne({
    _id: contactId,
    companyId: req.companyId,
    deletedAt: null,
    ...(req.user.role === "AGENT" ? { assignedAgentId: req.user._id } : {}),
  }).select("_id");
  if (!contact) throw new AppError(404, "An accessible active company contact was not found.");
  return contact._id;
}

async function accessibleLead(req, leadId) {
  if (!leadId) return null;
  const lead = await Lead.findOne({
    _id: leadId,
    companyId: req.companyId,
    archivedAt: null,
    ...(req.user.role === "AGENT" ? { assignedAgentId: req.user._id } : {}),
  }).select("_id");
  if (!lead) throw new AppError(404, "An accessible active company lead was not found.");
  return lead._id;
}

async function listLeads(req, res) {
  const leads = await Lead.find(accessFilter(req))
    .sort({ updatedAt: -1 })
    .limit(200)
    .populate("contactId", "name phone email groups")
    .populate("assignedAgentId", "name");
  return res.json({ success: true, data: { leads } });
}

/**
 * Fetch Gyanvi chatbot conversations formatted for External CRM synchronization & Role-Based Panel
 * GET /api/v1/crm/conversations?since=ISO_DATE&group=...&stage=...&interest=...&search=...&limit=100
 */
async function listConversations(req, res) {
  const { since, group, stage, interest, search, limit = 100 } = req.query;
  const filter = {
    ...accessFilter(req),
    $or: [
      { "conversationTranscript.0": { $exists: true } },
      { templateName: { $ne: "" } },
      { sourceGroup: { $ne: "" } },
      { chatInterest: { $ne: "" } },
    ],
  };

  if (since) {
    const parsedSince = new Date(since);
    if (!Number.isNaN(parsedSince.getTime())) {
      filter.updatedAt = { $gte: parsedSince };
    }
  }
  if (group && typeof group === "string" && group.trim()) {
    filter.sourceGroup = { $regex: new RegExp(`^${group.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") };
  }
  if (stage && typeof stage === "string" && stage.trim()) {
    filter.stage = stage.trim().toUpperCase();
  }
  if (interest && typeof interest === "string" && interest.trim()) {
    filter.chatInterest = interest.trim().toUpperCase();
  }

  const maxLimit = Math.min(500, Math.max(1, parseInt(limit, 10) || 100));
  const leads = await Lead.find(filter)
    .sort({ createdAt: -1 })
    .limit(maxLimit)
    .populate("contactId", "name phone email groups")
    .populate("assignedAgentId", "name email")
    .lean();

  let conversations = leads.map((lead) =>
    formatConversationPayload({
      lead,
      contact: lead.contactId || {},
    })
  );

  if (search && typeof search === "string" && search.trim()) {
    const q = search.trim().toLowerCase();
    conversations = conversations.filter((item) =>
      [
        item.customer?.name,
        item.customer?.email,
        item.customer?.phone,
        item.location,
        item.city,
        item.templateName,
        item.sourceGroup,
        item.notes,
        item.assignedAgent?.name,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    );
  }

  return res.json({
    success: true,
    data: {
      count: conversations.length,
      roleScope: req.user?.role || "EXTERNAL_API",
      conversations,
    },
  });
}

async function createLead(req, res) {
  const input = validateLeadInput(req.body);
  input.contactId = await accessibleContact(req, input.contactId);
  input.assignedAgentId = req.user.role === "AGENT"
    ? req.user._id
    : await validateAssignee(req.companyId, input.assignedAgentId);
  const lead = await Lead.create({
    ...input,
    companyId: req.companyId,
    createdBy: req.user._id,
  });
  await lead.populate([{ path: "contactId", select: "name phone email" }, { path: "assignedAgentId", select: "name" }]);
  return res.status(201).json({ success: true, data: { lead } });
}

async function updateLead(req, res) {
  if (!mongoose.isValidObjectId(req.params.leadId)) throw new AppError(404, "Lead was not found.");
  const lead = await Lead.findOne({
    _id: req.params.leadId,
    ...accessFilter(req),
  });
  if (!lead) throw new AppError(404, "Lead was not found.");
  const input = validateLeadInput(req.body, { partial: true });
  if (input.contactId) input.contactId = await accessibleContact(req, input.contactId);
  if (req.user.role === "AGENT" && input.assignedAgentId !== undefined) {
    throw new AppError(403, "Agents cannot reassign leads.");
  }
  if (input.assignedAgentId !== undefined) {
    input.assignedAgentId = await validateAssignee(req.companyId, input.assignedAgentId);
  }
  Object.assign(lead, input);
  await lead.save();
  await lead.populate([{ path: "contactId", select: "name phone email" }, { path: "assignedAgentId", select: "name" }]);
  return res.json({ success: true, data: { lead } });
}

async function archiveLead(req, res) {
  if (!mongoose.isValidObjectId(req.params.leadId)) throw new AppError(404, "Lead was not found.");
  const lead = await Lead.findOneAndUpdate(
    { _id: req.params.leadId, companyId: req.companyId, archivedAt: null },
    { $set: { archivedAt: new Date() } },
    { new: true },
  );
  if (!lead) throw new AppError(404, "Lead was not found.");
  return res.json({ success: true, data: { archived: true } });
}

async function listTasks(req, res) {
  const tasks = await CrmTask.find(accessFilter(req))
    .sort({ status: 1, dueAt: 1, createdAt: -1 })
    .limit(300)
    .populate({ path: "leadId", select: "title stage", populate: { path: "contactId", select: "name phone" } })
    .populate("assignedAgentId", "name");
  return res.json({ success: true, data: { tasks } });
}

async function createTask(req, res) {
  const input = validateTaskInput(req.body);
  input.leadId = await accessibleLead(req, input.leadId);
  input.assignedAgentId = req.user.role === "AGENT"
    ? req.user._id
    : await validateAssignee(req.companyId, input.assignedAgentId);
  const task = await CrmTask.create({
    ...input,
    companyId: req.companyId,
    createdBy: req.user._id,
  });
  await task.populate([{ path: "leadId", select: "title stage" }, { path: "assignedAgentId", select: "name" }]);
  return res.status(201).json({ success: true, data: { task } });
}

async function updateTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.taskId)) throw new AppError(404, "Task was not found.");
  const task = await CrmTask.findOne({ _id: req.params.taskId, ...accessFilter(req) });
  if (!task) throw new AppError(404, "Task was not found.");
  const input = validateTaskInput(req.body, { partial: true });
  if (input.leadId !== undefined) input.leadId = await accessibleLead(req, input.leadId);
  if (req.user.role === "AGENT" && input.assignedAgentId !== undefined) {
    throw new AppError(403, "Agents cannot reassign tasks.");
  }
  if (input.assignedAgentId !== undefined) {
    input.assignedAgentId = await validateAssignee(req.companyId, input.assignedAgentId);
  }
  Object.assign(task, input);
  await task.save();
  await task.populate([{ path: "leadId", select: "title stage" }, { path: "assignedAgentId", select: "name" }]);
  return res.json({ success: true, data: { task } });
}

async function archiveTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.taskId)) throw new AppError(404, "Task was not found.");
  const task = await CrmTask.findOneAndUpdate(
    { _id: req.params.taskId, companyId: req.companyId, archivedAt: null },
    { $set: { archivedAt: new Date() } },
    { new: true },
  );
  if (!task) throw new AppError(404, "Task was not found.");
  return res.json({ success: true, data: { archived: true } });
}

async function agents(req, res) {
  const agents = await User.find({ companyId: req.companyId, role: "AGENT", status: "ACTIVE" })
    .select("name email")
    .sort({ name: 1 });
  return res.json({ success: true, data: { agents: agents.map((agent) => ({ id: String(agent._id), name: agent.name, email: agent.email })) } });
}

/**
 * Log or update inbound conversation directly into CRM
 */
async function addInboundConversation(req, res) {
  const {
    name,
    email = "",
    phone = "",
    templateName = "",
    group = "",
    groupId = "",
    sourceGroup: reqSourceGroup = "",
    trackingToken = "",
    interest = "YES",
    location = "",
    chatSessionId = "",
    conversation = [],
    notes = "",
    companyId: inputCompanyId,
  } = req.body;

  if (!name || typeof name !== "string" || !name.trim()) {
    throw new AppError(400, "Contact name is required.");
  }

  let companyId = req.companyId || inputCompanyId;
  if (!companyId || !mongoose.isValidObjectId(companyId)) {
    const defaultCompany = await Company.findOne({ name: "gitakshmi" }) || await Company.findOne({});
    companyId = defaultCompany?._id;
  }

  if (!companyId) {
    throw new AppError(404, "No active company found to record conversation.");
  }

  const ownerUser = await User.findOne({ companyId, role: { $in: ["COMPANY_OWNER", "COMPANY_ADMIN"] } }) ||
                    await User.findOne({ companyId });
  const assignedUserId = req.user?._id || ownerUser?._id;

  const cleanEmail = email ? email.trim().toLowerCase() : "";
  const rawPhoneStr = phone ? String(phone).trim() : "";
  const compactPhone = rawPhoneStr.replace(/[().\-\s]/g, "");
  const cleanPhone = !compactPhone
    ? ""
    : compactPhone.startsWith("+")
      ? compactPhone
      : /^\d{10}$/.test(compactPhone)
        ? `+91${compactPhone}`
        : /^\d{7,15}$/.test(compactPhone)
          ? `+${compactPhone}`
          : rawPhoneStr;

  // 1. Contact upsert + Group Validation
  let contact = null;
  if (cleanPhone) contact = await Contact.findOne({ companyId, phone: cleanPhone, deletedAt: null });
  if (!contact && cleanEmail) contact = await Contact.findOne({ companyId, email: cleanEmail, deletedAt: null });

  const groupValidation = await validateAndResolveConversationGroup({
    companyId,
    requestedGroup: group || groupId || reqSourceGroup || "",
    contact,
    email: cleanEmail,
    phone: cleanPhone,
    trackingToken,
  });

  const syncedGroups = Array.isArray(groupValidation.contactGroups) ? [...groupValidation.contactGroups] : [];
  if (
    groupValidation.isValid &&
    groupValidation.sourceGroup &&
    !syncedGroups.some((g) => g.toLowerCase() === groupValidation.sourceGroup.toLowerCase())
  ) {
    syncedGroups.push(groupValidation.sourceGroup);
  }

  const customFields = {
    ...(contact?.customFields || {}),
    location: location || contact?.customFields?.location || "",
    lastInboundTemplate: templateName,
    chatInterest: interest,
    sourceGroup: groupValidation.sourceGroup,
    groupValidated: groupValidation.isValid,
    groupValidationStatus: groupValidation.status,
    lastChatAt: new Date().toISOString(),
  };

  if (contact) {
    if (!contact.createdBy) contact.createdBy = assignedUserId;
    if (!contact.assignedAgentId) contact.assignedAgentId = assignedUserId;
    contact.name = name.trim();
    if (cleanEmail && !contact.email) contact.email = cleanEmail;
    if (cleanPhone && contact.phone !== cleanPhone) {
      const phoneConflict = await Contact.findOne({
        companyId,
        phone: cleanPhone,
        deletedAt: null,
        _id: { $ne: contact._id },
      })
        .select("_id")
        .lean();
      if (!phoneConflict) {
        if (contact.phone && !/^\+9199000\d{5}$/.test(contact.phone)) {
          customFields.previousPhone = contact.phone;
        }
        contact.phone = cleanPhone;
      } else {
        customFields.submittedChatPhone = cleanPhone;
      }
    }
    if (cleanPhone || contact.phone) contact.whatsappValid = true;
    if (contact.consentStatus !== "OPTED_OUT") {
      contact.consentStatus = "OPTED_IN";
    }
    contact.customFields = customFields;
    if (
      groupValidation.isValid &&
      groupValidation.sourceGroup &&
      groupValidation.status !== "NEW_INBOUND_GROUP" &&
      !contact.groups.some((g) => String(g).toLowerCase() === groupValidation.sourceGroup.toLowerCase())
    ) {
      contact.groups.push(groupValidation.sourceGroup);
    }
    await contact.save();
  } else {
    const initialGroups = groupValidation.isValid && groupValidation.sourceGroup
      ? [groupValidation.sourceGroup]
      : ["Inbound Chatbot Leads"];
    contact = await Contact.create({
      companyId,
      createdBy: assignedUserId,
      assignedAgentId: assignedUserId,
      name: name.trim(),
      email: cleanEmail,
      phone: cleanPhone || "",
      groups: initialGroups,
      tags: ["Chatbot Lead", ...(templateName ? [templateName] : [])],
      customFields,
      consentStatus: "OPTED_IN",
      consentSource: "Direct Inbound Conversation",
      whatsappValid: Boolean(cleanPhone),
      whatsappCheckStatus: cleanPhone ? "COMPLETED" : "UNVERIFIED",
    });
  }

  // 2. Lead upsert by chatSessionId with conversation transcript & group validation
  const upperInt = String(interest).trim().toUpperCase();
  const isInterested = upperInt === "YES" || String(interest).toLowerCase().includes("yes");
  const isNotInterested = upperInt === "NO" || upperInt === "NOT_INTERESTED" || String(interest).toLowerCase().includes("not right now");
  const isPartial = upperInt === "IN_PROGRESS";
  const leadStage = isInterested ? "QUALIFIED" : isNotInterested ? "LOST" : "CONTACTED";
  const leadValue = isInterested ? 45000 : isNotInterested ? 0 : 25000;

  if (contact.consentStatus !== "OPTED_OUT" && (isNotInterested || isPartial) && contact.consentSource === "Direct Inbound Conversation") {
    contact.consentStatus = "UNKNOWN";
    await contact.save().catch(() => {});
  }

  const transcriptText = Array.isArray(conversation) && conversation.length > 0
    ? conversation.map((c) => `[${(c.sender || "user").toUpperCase()}]: ${c.text || ""}`).join("\n")
    : "Direct conversation logged to CRM.";

  const parsedTranscript = Array.isArray(conversation) ? conversation.map((c) => ({
    sender: c.sender || "user",
    text: c.text || "",
    timestamp: c.timestamp ? new Date(c.timestamp) : new Date(),
  })) : [];

  const groupBadgeText = `${groupValidation.sourceGroup} (${groupValidation.isValid ? "Verified" : "Unverified"}: ${groupValidation.status})`;
  const cleanSessionId = typeof chatSessionId === "string" ? chatSessionId.trim().slice(0, 120) : "";
  let lead = cleanSessionId
    ? await Lead.findOne({ companyId, chatSessionId: cleanSessionId, archivedAt: null })
    : null;

  if (lead) {
    lead.contactId = contact._id;
    lead.stage = leadStage;
    lead.value = leadValue;
    lead.location = location || lead.location || "";
    lead.templateName = templateName || lead.templateName || "";
    lead.chatInterest = interest || lead.chatInterest || "";
    if (parsedTranscript.length >= (lead.conversationTranscript?.length || 0)) {
      lead.conversationTranscript = parsedTranscript;
    }
    lead.notes = `👥 Source Group: ${groupBadgeText}\n📍 Location: ${location || "Browser Verified"}\nOrigin: ${templateName || "Inbound Chat"}\nInterest: ${interest}\nNotes: ${notes}\n\n--- Transcript ---\n${transcriptText}`;
    await lead.save();
  } else {
    lead = await Lead.create({
      companyId,
      contactId: contact._id,
      chatSessionId: cleanSessionId,
      title: `Inbound Chat: ${name.trim()} - ${templateName || "Inquiry"}`,
      stage: leadStage,
      value: leadValue,
      location: location || "",
      templateName: templateName || "",
      sourceGroup: groupValidation.sourceGroup,
      groupValidated: groupValidation.isValid,
      groupValidationStatus: groupValidation.status,
      contactGroups: syncedGroups.length ? syncedGroups : (contact.groups || []),
      chatInterest: interest || "",
      conversationTranscript: parsedTranscript,
      notes: `👥 Source Group: ${groupBadgeText}\n📍 Location: ${location || "Browser Verified"}\nOrigin: ${templateName || "Inbound Chat"}\nInterest: ${interest}\nNotes: ${notes}\n\n--- Transcript ---\n${transcriptText}`,
      assignedAgentId: assignedUserId,
      createdBy: assignedUserId,
    });
  }

  const conversationPayload = formatConversationPayload({
    lead,
    contact,
    groupValidation,
    websiteUrl: getPublicBaseUrl(req),
  });
  const crmSyncResult = await forwardConversationToExternalCrm(conversationPayload).catch((err) => ({
    crmBusiness: { forwarded: false, status: "FAILED", error: err.message },
  }));

  const crmBiz = crmSyncResult?.crmBusiness;
  lead.externalCrmSync = {
    status: crmBiz?.forwarded
      ? "SYNCED"
      : crmBiz?.status === "DISCONNECTED"
        ? "DISCONNECTED"
        : "FAILED",
    syncedAt: crmBiz?.forwarded ? new Date() : lead.externalCrmSync?.syncedAt || null,
    externalInquiryId: String(crmBiz?.data?.data?._id || lead.externalCrmSync?.externalInquiryId || ""),
    externalLeadId: String(crmBiz?.data?.leadId || lead.externalCrmSync?.externalLeadId || ""),
    lastError: crmBiz?.forwarded ? "" : String(crmBiz?.error || crmBiz?.reason || "").slice(0, 300),
    attempts: (lead.externalCrmSync?.attempts || 0) + (crmBiz?.attempts || 1),
  };
  await lead.save().catch(() => {});

  return res.status(201).json({
    success: true,
    message: "Inbound conversation, group validation, and lead recorded in CRM successfully.",
    data: {
      leadId: lead._id,
      contactId: contact._id,
      groupValidation,
      lead,
      externalCrmSync: lead.externalCrmSync,
      conversationPayload,
      crmSyncResult,
    },
  });
}

async function retryConversationCrmSync(req, res) {
  if (!mongoose.isValidObjectId(req.params.leadId)) throw new AppError(404, "Conversation record not found.");
  const lead = await Lead.findOne({ _id: req.params.leadId, ...accessFilter(req) })
    .populate("contactId", "name phone email groups customFields")
    .populate("assignedAgentId", "name email")
    .populate("companyId", "name");
  if (!lead) throw new AppError(404, "Conversation record not found.");

  const out = await resyncLeadToExternalCrm(lead, getPublicBaseUrl(req));
  return res.json({
    success: true,
    data: {
      leadId: String(lead._id),
      externalCrmSync: out?.externalCrmSync || lead.externalCrmSync,
      crmSyncResult: out?.syncResult || null,
    },
  });
}

module.exports = {
  accessFilter,
  addInboundConversation,
  agents,
  archiveLead,
  archiveTask,
  createLead,
  createTask,
  listConversations,
  retryConversationCrmSync,
  listLeads,
  listTasks,
  updateLead,
  updateTask,
  validateLeadInput,
  validateTaskInput,
};
