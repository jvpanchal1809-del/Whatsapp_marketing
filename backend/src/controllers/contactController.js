const mongoose = require("mongoose");
const Company = require("../models/Company");
const Contact = require("../models/Contact");
const ContactGroup = require("../models/ContactGroup");
const Message = require("../models/Message");
const ConsentHistory = require("../models/ConsentHistory");
const User = require("../models/User");
const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignLog = require("../models/CampaignLog");
const SuppressionList = require("../models/SuppressionList");
const ContactImportJob = require("../models/ContactImportJob");
const { isRecipientSuppressed } = require("../services/suppressionService");
const { assertCampaignTransition } = require("../services/campaignStateService");
const {
  MAX_XLSX_ROWS,
  MAX_RECORDED_ERRORS,
  buildImportErrorCsv,
  inspectXlsxBuffer,
  parseXlsxContactsStream,
} = require("../services/excelImportService");
const { AppError } = require("../utils/helpers");
const { findConversationForPhone, normalizeConversationMessages } = require("../utils/wacmConversation");
const whatsappService = require("../services/whatsappService");

const MAX_IMPORT_SIZE = MAX_XLSX_ROWS;
const IMPORT_CHUNK_SIZE = 1000;
let phonePartialIndexChecked = false;

async function ensureContactsPhonePartialIndex() {
  if (phonePartialIndexChecked) return;
  try {
    const indexes = await Contact.collection.indexes();
    const phoneIdx = indexes.find((idx) => idx.name === "companyId_1_phone_1");
    const hasNonEmptyFilter = Boolean(phoneIdx?.partialFilterExpression?.phone);
    if (phoneIdx && !hasNonEmptyFilter) {
      await Contact.collection.dropIndex("companyId_1_phone_1");
      await Contact.syncIndexes();
    }
    phonePartialIndexChecked = true;
  } catch (err) {
    console.warn("Could not verify Contact phone partial index:", err.message);
  }
}

function normalizePhone(value) {
  if (typeof value !== "string") throw new AppError(400, "Every contact needs a phone number.");
  const phone = value.trim().replace(/[().\-\s]/g, "");
  const normalized = phone.startsWith("00") ? `+${phone.slice(2)}` : phone;
  const digits = normalized.replace(/\D/g, "");
  if (!normalized.startsWith("+") || !/^\+\d+$/.test(normalized) || digits.length < 7 || digits.length > 15) {
    throw new AppError(400, "Use a valid phone number with country code for every contact.");
  }
  if (digits.startsWith("91") && digits.length !== 12) {
    throw new AppError(400, "Indian mobile numbers (+91) must have exactly 10 digits after +91.");
  }
  return `+${digits}`;
}

function validateContactInput(input, { requireConsent = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AppError(400, "Contact details must be a JSON object.");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) throw new AppError(400, "Contact name is required and must be at most 120 characters.");

  const rawPhone = input.phone === undefined || input.phone === null ? "" : String(input.phone).trim();
  const isBarePrefix = /^\+?91$/.test(rawPhone);
  const phone = !rawPhone || isBarePrefix ? "" : normalizePhone(rawPhone);

  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new AppError(400, "Enter a valid contact email address.");
  }

  if (!phone && !email) {
    throw new AppError(400, "Provide at least a valid phone number or email address.");
  }
  const groupId = input.groupId === undefined || input.groupId === "" ? "" : String(input.groupId).trim();
  if (groupId.length > 120) throw new AppError(400, "Group ID must be at most 120 characters.");
  const customFields = input.customFields === undefined ? {} : input.customFields;
  if (!customFields || typeof customFields !== "object" || Array.isArray(customFields)) {
    throw new AppError(400, "Custom fields must be an object.");
  }
  const customFieldEntries = Object.entries(customFields);
  if (customFieldEntries.length > 100) throw new AppError(400, "A contact can have at most 100 custom fields.");
  const safeCustomFields = {};
  for (const [key, value] of customFieldEntries) {
    if (!/^[\p{L}\p{N}_ -]{1,80}$/u.test(key)
      || ["__proto__", "constructor", "prototype"].includes(key.toLowerCase())
      || !["string", "number", "boolean"].includes(typeof value)
      || (typeof value === "string" && value.length > 500)) {
      throw new AppError(400, "Custom field names and values must be safe, short text or scalar values.");
    }
    safeCustomFields[key] = value;
  }
  if (requireConsent && input.consentConfirmed !== true) {
    throw new AppError(400, "Confirm that every imported contact opted in to WhatsApp messages.");
  }
  const consentSource = typeof input.consentSource === "string" ? input.consentSource.trim() : "";
  if (requireConsent && (!consentSource || consentSource.length > 120)) {
    throw new AppError(400, "Record where WhatsApp consent was collected (up to 120 characters).");
  }
  return { name, phone, email, groupId, customFields: safeCustomFields, consentSource };
}

function publicContact(contact) {
  return {
    id: String(contact._id),
    name: contact.name,
    phone: contact.phone,
    email: contact.email,
    groups: contact.groups,
    tags: contact.tags,
    customFields: contact.customFields,
    consentStatus: contact.consentStatus,
    consentSource: contact.consentSource,
    consentAt: contact.consentAt,
    whatsappValid: contact.whatsappValid,
    whatsappCheckStatus: contact.whatsappCheckStatus,
    assignedAgentId: contact.assignedAgentId ? String(contact.assignedAgentId) : null,
    lifecycleStage: contact.lifecycleStage || "LEAD",
    source: contact.source || "",
    companyName: contact.companyName || "",
    designation: contact.designation || "",
    industry: contact.industry || "",
    city: contact.city || "",
    country: contact.country || "",
    timezone: contact.timezone || "",
    leadScore: contact.leadScore || 0,
    leadCategory: contact.leadCategory || "UNENGAGED",
    productInterests: contact.productInterests || [],
    subscriptionTopics: contact.subscriptionTopics || [],
    lastEngagedAt: contact.lastEngagedAt || null,
    notes: contact.notes || [],
    deletedAt: contact.deletedAt || null,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
  };
}

function contactFilter(req, { trashed = false } = {}) {
  return {
    companyId: req.companyId,
    deletedAt: trashed ? { $ne: null } : null,
    ...(req.user?.role === "AGENT" ? { assignedAgentId: req.user._id } : {}),
  };
}

async function findAccessibleContact(req, id, { includeTrashed = false } = {}) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, "Contact was not found.");
  const baseFilter = {
    _id: id,
    companyId: req.companyId,
    ...(req.user?.role === "AGENT" ? { assignedAgentId: req.user._id } : {}),
    ...(includeTrashed ? {} : { deletedAt: null }),
  };
  const contact = await Contact.findOne(baseFilter);
  if (!contact) throw new AppError(404, "Contact was not found.");
  return contact;
}

async function syncContactsToWacm(companyId, contacts, groupId) {
  if (!Array.isArray(contacts) || !contacts.length) return null;
  const syncable = contacts.filter((c) => c && c.phone && String(c.phone).trim());
  if (!syncable.length) return null;
  const body = { contacts: syncable.map(({ name, phone }) => ({ name, phone })) };
  if (groupId !== undefined && groupId !== null) {
    const strGroupId = String(groupId).trim();
    if (/^\d+$/.test(strGroupId)) {
      body.group_id = Number.parseInt(strGroupId, 10);
    } else {
      // If groupId is a string name (e.g. "dhruv"), resolve against WACM provider groups if available
      try {
        const payload = await whatsappService.requestForCompany(companyId, "groups");
        const providerList = whatsappService.collectionFrom(payload, ["groups", "items", "results"]) || [];
        const matched = providerList.find((g) => (g.name || g.title) === strGroupId);
        if (matched && matched.id && /^\d+$/.test(String(matched.id).trim())) {
          body.group_id = Number.parseInt(String(matched.id).trim(), 10);
        }
      } catch {
        // Ignore resolution error, proceed without group_id
      }
    }
  }
  try {
    return await whatsappService.requestForCompany(companyId, "contacts/bulk-sync", {
      method: "POST",
      body,
    });
  } catch (err) {
    console.warn("WACM contacts/bulk-sync skipped or non-fatal:", err.message);
    return null;
  }
}

async function list(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const isTrashed = String(req.query.trashed || "").toLowerCase() === "true";
  const filter = contactFilter(req, { trashed: isTrashed });
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { phone: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
    ];
  }
  if (["UNKNOWN", "OPTED_IN", "OPTED_OUT"].includes(req.query.consentStatus)) {
    filter.consentStatus = req.query.consentStatus;
  }
  if (["SUBSCRIBER", "LEAD", "MQL", "SQL", "OPPORTUNITY", "CUSTOMER", "EVANGELIST"].includes(req.query.lifecycleStage)) {
    filter.lifecycleStage = req.query.lifecycleStage;
  }
  if (typeof req.query.tag === "string" && req.query.tag.trim()) {
    filter.tags = req.query.tag.trim();
  }
  if (req.query.groupId && req.query.groupId !== "All groups") {
    const rawGroup = String(req.query.groupId).trim();
    const groupMatches = [rawGroup];
    try {
      if (mongoose.Types.ObjectId.isValid(rawGroup)) {
        const foundGroup = await ContactGroup.findById(rawGroup).lean();
        if (foundGroup) groupMatches.push(foundGroup.name);
      } else {
        const foundGroup = await ContactGroup.findOne({ companyId: req.companyId, name: rawGroup }).lean();
        if (foundGroup) groupMatches.push(String(foundGroup._id));
      }
    } catch (_) {}
    filter.groups = { $in: groupMatches };
  }
  if (req.query.excludeGroup) {
    const rawExclude = String(req.query.excludeGroup).trim();
    const excludeMatches = [rawExclude];
    try {
      if (mongoose.Types.ObjectId.isValid(rawExclude)) {
        const foundGroup = await ContactGroup.findById(rawExclude).lean();
        if (foundGroup) excludeMatches.push(foundGroup.name);
      } else {
        const foundGroup = await ContactGroup.findOne({ companyId: req.companyId, name: rawExclude }).lean();
        if (foundGroup) excludeMatches.push(String(foundGroup._id));
      }
    } catch (_) {}
    if (filter.groups && filter.groups.$in) {
      filter.groups = { $in: filter.groups.$in, $nin: excludeMatches };
    } else {
      filter.groups = { $nin: excludeMatches };
    }
  }

  const engagementFilter = typeof req.query.engagement === "string" ? req.query.engagement.trim().toUpperCase() : "";
  if (["INTERESTED_CLICKED", "OPENED", "UNENGAGED", "MULTI_CAMPAIGN"].includes(engagementFilter)) {
    const contactAgg = await CampaignLog.aggregate([
      { $match: { companyId: new mongoose.Types.ObjectId(req.companyId) } },
      {
        $group: {
          _id: {
            recipientId: "$recipientId",
            email: { $toLower: { $ifNull: ["$recipientEmail", ""] } },
            phone: { $ifNull: ["$recipientPhone", ""] },
          },
          campaignsCount: { $sum: 1 },
          openedCount: {
            $sum: {
              $cond: [{ $or: [{ $in: ["$status", ["OPENED", "CLICKED"]] }, { $gt: ["$openCount", 0] }] }, 1, 0],
            },
          },
          clickedCount: {
            $sum: {
              $cond: [{ $or: [{ $eq: ["$status", "CLICKED"] }, { $gt: ["$clickCount", 0] }] }, 1, 0],
            },
          },
        },
      },
    ]);

    const matchedIds = new Set();
    const matchedEmails = new Set();
    const matchedPhones = new Set();
    for (const row of contactAgg) {
      let matches = false;
      if (engagementFilter === "INTERESTED_CLICKED") matches = row.clickedCount > 0;
      else if (engagementFilter === "OPENED") matches = row.openedCount > 0;
      else if (engagementFilter === "MULTI_CAMPAIGN") matches = row.campaignsCount >= 2 && row.openedCount > 0;
      else if (engagementFilter === "UNENGAGED") matches = row.campaignsCount > 0 && row.openedCount === 0 && row.clickedCount === 0;

      if (matches) {
        if (row._id.recipientId) matchedIds.add(String(row._id.recipientId));
        if (row._id.email) matchedEmails.add(row._id.email);
        if (row._id.phone) matchedPhones.add(row._id.phone);
      }
    }

    const matchOr = [];
    if (matchedIds.size) matchOr.push({ _id: { $in: Array.from(matchedIds) } });
    if (matchedEmails.size) matchOr.push({ email: { $in: Array.from(matchedEmails) } });
    if (matchedPhones.size) matchOr.push({ phone: { $in: Array.from(matchedPhones) } });

    if (matchOr.length) {
      filter.$and = [...(filter.$and || []), { $or: matchOr }];
    } else {
      return res.json({
        success: true,
        data: { contacts: [], page, limit, total: 0, trashedCount: await Contact.countDocuments(contactFilter(req, { trashed: true })) },
      });
    }
  }

  const [contacts, total, trashedCount] = await Promise.all([
    Contact.find(filter).sort(isTrashed ? { deletedAt: -1 } : { updatedAt: -1 }).skip((page - 1) * limit).limit(limit),
    Contact.countDocuments(filter),
    Contact.countDocuments(contactFilter(req, { trashed: true })),
  ]);

  // Attach compact per-contact engagement summary for this page
  const pageContacts = contacts.map(publicContact);
  if (pageContacts.length > 0 && mongoose.connection.readyState === 1) {
    try {
      const pageIds = pageContacts.map((c) => c.id).filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
      const pageEmails = pageContacts.map((c) => (c.email || "").trim().toLowerCase()).filter(Boolean);
      const pagePhones = pageContacts.map((c) => (c.phone || "").trim()).filter(Boolean);
      const pageOr = [];
      if (pageIds.length) pageOr.push({ recipientId: { $in: pageIds } });
      if (pageEmails.length) pageOr.push({ recipientEmail: { $in: pageEmails } });
      if (pagePhones.length) pageOr.push({ recipientPhone: { $in: pagePhones } });

      if (pageOr.length) {
        const pageLogs = await CampaignLog.find({ companyId: req.companyId, $or: pageOr })
          .select("recipientId recipientEmail recipientPhone status openCount clickCount")
          .lean();

        for (const contactItem of pageContacts) {
          const emailLower = (contactItem.email || "").trim().toLowerCase();
          const phoneDigits = (contactItem.phone || "").replace(/\D/g, "");
          const matchingLogs = pageLogs.filter((l) =>
            (l.recipientId && String(l.recipientId) === contactItem.id) ||
            (emailLower && l.recipientEmail && l.recipientEmail.toLowerCase() === emailLower) ||
            (phoneDigits && l.recipientPhone && l.recipientPhone.replace(/\D/g, "") === phoneDigits)
          );
          const stats = computeContactEngagementStats(matchingLogs);
          contactItem.engagementSummary = {
            campaignsCount: stats.campaignsSent,
            openedCount: stats.campaignsOpened,
            clickedCount: stats.campaignsClicked,
            totalClicks: stats.totalHyperlinkClicks,
            interestRatioPct: stats.interestRatioPct,
            interestTier: stats.interestTier,
          };
        }
      }
    } catch (_) {}
  }

  return res.json({
    success: true,
    data: { contacts: pageContacts, page, limit, total, trashedCount },
  });
}

async function create(req, res) {
  const input = validateContactInput(req.body, { requireConsent: true });
  const dupConditions = [];
  if (input.phone) dupConditions.push({ phone: input.phone });
  if (input.email) dupConditions.push({ email: input.email });

  if (dupConditions.length) {
    const duplicate = await Contact.findOne({
      companyId: req.companyId,
      deletedAt: null,
      $or: dupConditions,
    }).lean();
    if (duplicate) {
      const matchedBy = input.phone && duplicate.phone === input.phone ? "phone number" : "email address";
      throw new AppError(409, `A contact with this ${matchedBy} already exists in this workspace.`);
    }
  }

  const archived = dupConditions.length
    ? await Contact.findOne({
        companyId: req.companyId,
        deletedAt: { $ne: null },
        $or: dupConditions,
      })
    : null;

  if (input.phone) {
    try {
      await syncContactsToWacm(req.companyId, [input], input.groupId);
    } catch (syncErr) {
      console.warn("WACM sync skipped during contact create:", syncErr.message);
    }
  }
  let contact;
  const now = new Date();
  if (archived) {
    archived.name = input.name;
    if (input.phone) archived.phone = input.phone;
    if (input.email) archived.email = input.email;
    archived.customFields = input.customFields;
    archived.deletedAt = null;
    archived.consentStatus = "OPTED_IN";
    archived.consentSource = input.consentSource;
    archived.consentAt = now;
    archived.whatsappValid = null;
    archived.whatsappCheckStatus = "NOT_CHECKED";
    if (input.groupId && !archived.groups.includes(input.groupId)) archived.groups.push(input.groupId);
    contact = await archived.save();
  } else {
    contact = await Contact.create({
      companyId: req.companyId,
      createdBy: req.user._id,
      name: input.name,
      phone: input.phone,
      email: input.email,
      groups: input.groupId ? [input.groupId] : [],
      customFields: input.customFields,
      consentStatus: "OPTED_IN",
      consentSource: input.consentSource,
      consentAt: now,
    });
  }
  let attachedCampaignResults = [];
  if (Array.isArray(req.body?.campaignAttachments) && req.body.campaignAttachments.length > 0) {
    attachedCampaignResults = await attachContactToCampaignsHelper({
      companyId: req.companyId,
      userId: req.user._id,
      triggeredByName: req.user?.name || req.user?.email || "",
      contact,
      attachments: req.body.campaignAttachments,
    });
  }
  return res.status(archived ? 200 : 201).json({
    success: true,
    data: { contact: publicContact(contact), attachedCampaignResults },
  });
}

function normalizeImportedPhone(rawPhone) {
  let str = typeof rawPhone === "string"
    ? rawPhone.trim()
    : (rawPhone !== undefined && rawPhone !== null ? String(rawPhone).trim() : "");
  if (/^[0-9.]+[eE][+-]?[0-9]+$/.test(str)) {
    const num = Number(str);
    if (!Number.isNaN(num)) str = Math.round(num).toString();
  }
  if (/^\d+\.0+$/.test(str)) {
    str = str.split(".")[0];
  }
  let cleanedPhone = str.replace(/[().\-\s]/g, "");
  if (!cleanedPhone) return "";
  if (cleanedPhone.startsWith("0") && !cleanedPhone.startsWith("00") && cleanedPhone.replace(/\D/g, "").length === 11) {
    cleanedPhone = cleanedPhone.replace(/^0+/, "");
  }
  const digits = cleanedPhone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return "";
  if (digits.length === 10 && !cleanedPhone.startsWith("+") && !cleanedPhone.startsWith("00")) {
    return `+91${digits}`;
  }
  if (digits.length >= 11 && digits.startsWith("91") && !cleanedPhone.startsWith("+")) {
    return `+${digits}`;
  }
  if (cleanedPhone.startsWith("00")) {
    return `+${digits.slice(2)}`;
  }
  return `+${digits}`;
}

async function prepareImportRowsAndAnalyzeDuplicates(companyId, rawContacts = [], options = {}) {
  const {
    determinedGroup = null,
    fallbackConsent = "CSV Import",
  } = options;

  const inputs = [];
  const rowErrors = [];
  const seenPhones = new Set();
  const seenEmails = new Set();
  let inFileDuplicates = 0;
  let inFileSameEmail = 0;
  let inFileSamePhone = 0;
  let inFileBothMatched = 0;
  let invalidRecords = 0;

  const pushRowError = (rowNumber, name, email, phone, reason, extra = {}) => {
    if (rowErrors.length < MAX_RECORDED_ERRORS) {
      rowErrors.push({
        sourceFile: String(extra.sourceFile || "").slice(0, 180),
        sourceSheet: String(extra.sourceSheet || "").slice(0, 120),
        rowNumber,
        importStatus: String(extra.importStatus || "FAILED"),
        name: String(name || "").slice(0, 120),
        email: String(email || "").slice(0, 254),
        phone: String(phone || "").slice(0, 40),
        reason,
      });
    }
  };

  for (let idx = 0; idx < rawContacts.length; idx++) {
    const contact = rawContacts[idx];
    const rowNumber = Number(contact?.rowNumber) || idx + 1;
    const sourceFile = contact?.sourceFile || "";
    const sourceSheet = contact?.sourceSheet || "";
    if (!contact || typeof contact !== "object") {
      invalidRecords++;
      pushRowError(rowNumber, "", "", "", "Malformed contact record", { sourceFile, sourceSheet, importStatus: "FAILED" });
      continue;
    }

    let finalGroupId = "";
    if (determinedGroup === "__NONE__") {
      finalGroupId = "";
    } else if (determinedGroup) {
      finalGroupId = determinedGroup;
    } else if (contact.groupId) {
      finalGroupId = String(contact.groupId).trim();
    }
    if (finalGroupId.length > 120) finalGroupId = finalGroupId.slice(0, 120);

    const rawEmailInput = typeof contact.email === "string" ? contact.email.trim().toLowerCase() : "";
    let email = rawEmailInput;
    let rawInvalidEmail = "";
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254)) {
      rawInvalidEmail = email;
      email = "";
    }

    const rawPhoneInput = contact.phone !== undefined && contact.phone !== null ? String(contact.phone).trim() : "";
    const cleanedPhone = rawPhoneInput ? normalizeImportedPhone(rawPhoneInput) : "";
    const rawName = typeof contact.name === "string" ? contact.name.trim() : "";

    if (rawInvalidEmail && !cleanedPhone && !rawName) {
      invalidRecords++;
      pushRowError(rowNumber, rawName, rawEmailInput, rawPhoneInput, "Invalid email address and missing phone", { sourceFile, sourceSheet, importStatus: "FAILED" });
      continue;
    }
    if (!rawName && !email && !cleanedPhone) {
      invalidRecords++;
      pushRowError(rowNumber, rawName, rawEmailInput, rawPhoneInput, rawPhoneInput ? "Invalid phone number format and missing valid email" : "Missing name, email, and phone", { sourceFile, sourceSheet, importStatus: "FAILED" });
      continue;
    }
    if (rawPhoneInput && !cleanedPhone && !email) {
      invalidRecords++;
      pushRowError(rowNumber, rawName, rawEmailInput, rawPhoneInput, "Invalid phone number format", { sourceFile, sourceSheet, importStatus: "FAILED" });
      continue;
    }
    if (rawInvalidEmail) {
      pushRowError(rowNumber, rawName, rawInvalidEmail, cleanedPhone || rawPhoneInput, "Email failed format validation; stored in customFields.raw_email", { sourceFile, sourceSheet, importStatus: "WARNING" });
    }
    if (rawPhoneInput && !cleanedPhone && email) {
      pushRowError(rowNumber, rawName, email, rawPhoneInput, "Phone number invalid and omitted; imported using email", { sourceFile, sourceSheet, importStatus: "WARNING" });
    }

    let name = rawName;
    if (!name && email) name = email.split("@")[0];
    if (!name) name = `Contact ${rowNumber}`;
    if (name.length > 120) name = name.slice(0, 120);

    // Strict Email/Phone deduplication within batch (Names are NEVER deduplicated!)
    const dupPhoneInBatch = Boolean(cleanedPhone && seenPhones.has(cleanedPhone));
    const dupEmailInBatch = Boolean(email && seenEmails.has(email));
    if (dupPhoneInBatch || dupEmailInBatch) {
      inFileDuplicates++;
      let importStatus = "SKIPPED_BOTH_MATCHED";
      let dupReason = "Duplicate email and phone in uploaded batch";
      if (dupEmailInBatch && !dupPhoneInBatch) {
        inFileSameEmail++;
        importStatus = "SKIPPED_SAME_EMAIL";
        dupReason = "Same email already appeared earlier in uploaded batch";
      } else if (!dupEmailInBatch && dupPhoneInBatch) {
        inFileSamePhone++;
        importStatus = "SKIPPED_SAME_PHONE";
        dupReason = "Same phone number already appeared earlier in uploaded batch";
      } else {
        inFileBothMatched++;
      }
      pushRowError(rowNumber, name, email, cleanedPhone, dupReason, { sourceFile, sourceSheet, importStatus });
      continue;
    }
    if (cleanedPhone) seenPhones.add(cleanedPhone);
    if (email) seenEmails.add(email);

    const safeCustomFields = {};
    if (contact.customFields && typeof contact.customFields === "object" && !Array.isArray(contact.customFields)) {
      for (const [k, v] of Object.entries(contact.customFields)) {
        if (["__proto__", "constructor", "prototype"].includes(String(k).toLowerCase())) continue;
        const safeKey = String(k).replace(/[^\p{L}\p{N}_ -]/gu, "").trim().slice(0, 80) || "extra_field";
        const safeVal = v !== undefined && v !== null ? (typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 500) : "";
        safeCustomFields[safeKey] = safeVal;
      }
    }
    if (rawInvalidEmail) {
      safeCustomFields["raw_email"] = rawInvalidEmail;
    }

    inputs.push({
      sourceFile,
      sourceSheet,
      rowNumber,
      name,
      phone: cleanedPhone || "",
      email,
      groupId: finalGroupId,
      customFields: safeCustomFields,
      consentStatus: "OPTED_IN",
      consentSource: (contact.consentSource && String(contact.consentSource).trim()) || fallbackConsent,
      consentAt: new Date(),
      consentConfirmed: true,
    });
  }

  const phones = [...new Set(inputs.map((c) => c.phone).filter(Boolean))];
  const emails = [...new Set(inputs.map((c) => c.email).filter(Boolean))];

  const existingByPhone = new Map();
  const existingByEmail = new Map();

  // Bounded chunked lookup avoids huge $in queries & excess Mongoose array allocations
  for (let i = 0; i < phones.length; i += IMPORT_CHUNK_SIZE) {
    const chunk = phones.slice(i, i + IMPORT_CHUNK_SIZE);
    const docs = await Contact.find({ companyId, phone: { $in: chunk } }).select("name phone email deletedAt consentStatus").lean();
    for (const doc of docs) {
      const prev = existingByPhone.get(doc.phone);
      if (!prev || (!doc.deletedAt && prev.deletedAt)) existingByPhone.set(doc.phone, doc);
    }
  }
  for (let i = 0; i < emails.length; i += IMPORT_CHUNK_SIZE) {
    const chunk = emails.slice(i, i + IMPORT_CHUNK_SIZE);
    const docs = await Contact.find({ companyId, email: { $in: chunk } }).select("name phone email deletedAt consentStatus").lean();
    for (const doc of docs) {
      const prev = existingByEmail.get(doc.email);
      if (!prev || (!doc.deletedAt && prev.deletedAt)) existingByEmail.set(doc.email, doc);
    }
  }

  const brandNew = [];
  const activeMatches = [];
  const trashedMatches = [];
  let dbSameEmail = 0;
  let dbSamePhone = 0;
  let dbBothMatched = 0;

  for (const c of inputs) {
    const phoneMatch = c.phone ? existingByPhone.get(c.phone) : null;
    const emailMatch = c.email ? existingByEmail.get(c.email) : null;
    const matched = (phoneMatch && !phoneMatch.deletedAt ? phoneMatch : null)
      || (emailMatch && !emailMatch.deletedAt ? emailMatch : null)
      || phoneMatch
      || emailMatch;

    if (matched && !matched.deletedAt) {
      const sameEmail = Boolean(emailMatch && !emailMatch.deletedAt);
      const samePhone = Boolean(phoneMatch && !phoneMatch.deletedAt);
      let importStatus = "SKIPPED_BOTH_MATCHED";
      let reason = "Email and phone already exist in workspace";
      if (sameEmail && !samePhone) {
        dbSameEmail++;
        importStatus = "SKIPPED_SAME_EMAIL";
        reason = "Same email already exists in workspace";
      } else if (!sameEmail && samePhone) {
        dbSamePhone++;
        importStatus = "SKIPPED_SAME_PHONE";
        reason = "Same phone number already exists in workspace";
      } else {
        dbBothMatched++;
      }
      pushRowError(c.rowNumber, c.name, c.email, c.phone, reason, {
        sourceFile: c.sourceFile,
        sourceSheet: c.sourceSheet,
        importStatus,
      });
      activeMatches.push({ contact: c, existingDoc: matched, matchReason: importStatus });
    } else if (matched && matched.deletedAt) {
      pushRowError(c.rowNumber, c.name, c.email, c.phone, "Matches a soft-deleted contact in Trash", {
        sourceFile: c.sourceFile,
        sourceSheet: c.sourceSheet,
        importStatus: "SKIPPED_TRASHED",
      });
      trashedMatches.push({ contact: c, existingDoc: matched });
    } else {
      brandNew.push(c);
    }
  }

  return {
    inputs,
    rowErrors,
    invalidRecords,
    inFileDuplicates,
    skippedSameEmail: inFileSameEmail + dbSameEmail,
    skippedSamePhone: inFileSamePhone + dbSamePhone,
    skippedBothMatched: inFileBothMatched + dbBothMatched,
    brandNew,
    activeMatches,
    trashedMatches,
  };
}

async function checkDuplicates(req, res) {
  const { contacts } = req.body || {};
  if (!Array.isArray(contacts) || contacts.length === 0 || contacts.length > MAX_IMPORT_SIZE) {
    throw new AppError(400, `Provide between 1 and ${MAX_IMPORT_SIZE} contacts to check.`);
  }

  const analysis = await prepareImportRowsAndAnalyzeDuplicates(req.companyId, contacts);
  return res.json({
    success: true,
    data: {
      totalRows: contacts.length,
      validUniqueRows: analysis.inputs.length,
      newCount: analysis.brandNew.length,
      existingCount: analysis.activeMatches.length,
      inTrashCount: analysis.trashedMatches.length,
      inFileDuplicates: analysis.inFileDuplicates,
      sampleDuplicates: analysis.activeMatches.slice(0, 8).map(({ contact, existingDoc }) => ({
        name: contact.name || existingDoc.name,
        phone: contact.phone || existingDoc.phone || "",
        email: contact.email || existingDoc.email || "",
      })),
    },
  });
}

async function executeNormalizedContactImport(req, params) {
  const {
    contacts,
    fileType = "csv",
    filename = fileType === "xlsx" ? "excel-import.xlsx" : "csv-import.csv",
    worksheetName = "",
    headerRowIndex = 1,
    consentSource,
    groupAction,
    existingGroupId,
    newGroupName,
    groupId,
    duplicateMode = "SKIP",
    restoreTrashed = false,
  } = params;

  if (!Array.isArray(contacts) || contacts.length === 0 || contacts.length > MAX_IMPORT_SIZE) {
    throw new AppError(400, `Import between 1 and ${MAX_IMPORT_SIZE} contacts at a time.`);
  }

  let determinedGroup = null;
  if (groupAction === "NEW" && newGroupName && String(newGroupName).trim()) {
    determinedGroup = String(newGroupName).trim();
    await ContactGroup.findOneAndUpdate(
      { companyId: req.companyId, name: determinedGroup },
      { $setOnInsert: { companyId: req.companyId, name: determinedGroup, description: `Created via ${fileType.toUpperCase()} import`, color: "#2563eb" } },
      { upsert: true }
    );
  } else if (groupAction === "EXISTING" && existingGroupId) {
    let resolved = String(existingGroupId).trim();
    if (mongoose.Types.ObjectId.isValid(resolved)) {
      const found = await ContactGroup.findById(resolved).lean();
      if (found) resolved = found.name;
    }
    determinedGroup = resolved;
  } else if (groupAction === "NONE") {
    determinedGroup = "__NONE__";
  } else if (groupId) {
    determinedGroup = groupId;
  }

  await ensureContactsPhonePartialIndex();

  const fallbackConsent = typeof consentSource === "string" && consentSource.trim()
    ? consentSource.trim()
    : (fileType === "xlsx" ? "Excel Import" : "CSV Import");
  const analysis = await prepareImportRowsAndAnalyzeDuplicates(req.companyId, contacts, {
    determinedGroup,
    fallbackConsent,
  });

  if (!analysis.inputs.length) {
    throw new AppError(400, "No valid contact rows could be extracted from this spreadsheet.");
  }

  const {
    inFileDuplicates,
    skippedSameEmail = 0,
    skippedSamePhone = 0,
    skippedBothMatched = 0,
    brandNew,
    activeMatches,
    trashedMatches,
    rowErrors,
    invalidRecords,
  } = analysis;
  const shouldUpdateExisting = String(duplicateMode).toUpperCase() === "UPDATE";
  const shouldRestoreTrashed = Boolean(restoreTrashed);

  // Critical Consent Protection: Chunked SuppressionList check so re-imports never bypass unsubscribes/bounces
  const allImpEmails = [...new Set(analysis.inputs.map((c) => c.email).filter(Boolean))];
  const allImpPhones = [...new Set(analysis.inputs.map((c) => c.phone).filter(Boolean))];
  const suppressedEmails = new Set();
  const suppressedPhones = new Set();

  for (let i = 0; i < allImpEmails.length; i += IMPORT_CHUNK_SIZE) {
    const chunk = allImpEmails.slice(i, i + IMPORT_CHUNK_SIZE);
    const docs = await SuppressionList.find({ companyId: req.companyId, email: { $in: chunk } }).select("email").lean();
    for (const d of docs) if (d.email) suppressedEmails.add(d.email);
  }
  for (let i = 0; i < allImpPhones.length; i += IMPORT_CHUNK_SIZE) {
    const chunk = allImpPhones.slice(i, i + IMPORT_CHUNK_SIZE);
    const docs = await SuppressionList.find({ companyId: req.companyId, phone: { $in: chunk } }).select("phone").lean();
    for (const d of docs) if (d.phone) suppressedPhones.add(d.phone);
  }
  const isSuppressedRow = (c) => (c.email && suppressedEmails.has(c.email)) || (c.phone && suppressedPhones.has(c.phone));

  let suppressedBlockedCount = 0;
  for (const c of analysis.inputs) {
    if (isSuppressedRow(c)) {
      suppressedBlockedCount++;
      if (rowErrors.length < MAX_RECORDED_ERRORS) {
        rowErrors.push({
          rowNumber: c.rowNumber || 0,
          name: c.name,
          email: c.email,
          phone: c.phone,
          reason: "On SuppressionList — marketing consent preserved as OPTED_OUT",
        });
      }
    }
  }

  const contactsToProcess = [
    ...brandNew,
    ...(shouldUpdateExisting ? activeMatches.map((m) => m.contact) : []),
    ...(shouldRestoreTrashed ? trashedMatches.map((m) => m.contact) : []),
  ];

  // Dynamically register any new contact groups used by contacts being saved
  const uniqueGroupNames = [...new Set(contactsToProcess.map((c) => c.groupId).filter(Boolean))];
  for (const gName of uniqueGroupNames) {
    await ContactGroup.findOneAndUpdate(
      { companyId: req.companyId, name: gName },
      {
        $setOnInsert: {
          companyId: req.companyId,
          name: gName,
          description: `Created via ${fileType.toUpperCase()} import`,
          color: "#2563eb",
        },
      },
      { upsert: true }
    );
  }

  // WACM sync kept bounded for small/medium batches
  if (contactsToProcess.length <= 2000) {
    const contactsByGroup = new Map();
    for (const contact of contactsToProcess) {
      const key = contact.groupId || "";
      contactsByGroup.set(key, [...(contactsByGroup.get(key) || []), contact]);
    }
    for (const [providerGroupId, groupContacts] of contactsByGroup) {
      try {
        await syncContactsToWacm(req.companyId, groupContacts, providerGroupId);
      } catch (syncErr) {
        console.warn("WACM provider sync skipped during contact import:", syncErr.message);
      }
    }
  }

  const now = new Date();
  let updatedExistingCount = 0;

  if (shouldUpdateExisting && activeMatches.length) {
    for (let i = 0; i < activeMatches.length; i += IMPORT_CHUNK_SIZE) {
      const slice = activeMatches.slice(i, i + IMPORT_CHUNK_SIZE);
      const updateOps = slice.map(({ contact, existingDoc }) => {
        const blockedBySupp = isSuppressedRow(contact) || existingDoc.consentStatus === "OPTED_OUT";
        const setDoc = blockedBySupp
          ? { consentStatus: "OPTED_OUT" }
          : { consentStatus: "OPTED_IN", consentAt: now };
        if (contact.name) setDoc.name = contact.name;
        if (contact.email && !existingDoc.email) setDoc.email = contact.email;
        if (!blockedBySupp && contact.consentSource) setDoc.consentSource = contact.consentSource;
        if (contact.customFields && Object.keys(contact.customFields).length) {
          for (const [k, v] of Object.entries(contact.customFields)) {
            setDoc[`customFields.${k}`] = v;
          }
        }
        const updatePayload = { $set: setDoc };
        if (contact.groupId) {
          updatePayload.$addToSet = { groups: contact.groupId };
        }
        return {
          updateOne: {
            filter: { _id: existingDoc._id, companyId: req.companyId },
            update: updatePayload,
          },
        };
      });
      if (updateOps.length) {
        await Contact.bulkWrite(updateOps);
        updatedExistingCount += updateOps.length;
      }
    }
  }

  let restoredCount = 0;
  if (shouldRestoreTrashed && trashedMatches.length) {
    for (let i = 0; i < trashedMatches.length; i += IMPORT_CHUNK_SIZE) {
      const slice = trashedMatches.slice(i, i + IMPORT_CHUNK_SIZE);
      await Contact.bulkWrite(slice.map(({ contact, existingDoc }) => {
        const blockedBySupp = isSuppressedRow(contact);
        return {
          updateOne: {
            filter: { _id: existingDoc._id, companyId: req.companyId, deletedAt: { $ne: null } },
            update: {
              $set: {
                name: contact.name,
                email: contact.email,
                customFields: contact.customFields,
                consentStatus: blockedBySupp ? "OPTED_OUT" : "OPTED_IN",
                consentSource: contact.consentSource,
                ...(blockedBySupp ? {} : { consentAt: now }),
                deletedAt: null,
                whatsappValid: null,
                whatsappCheckStatus: "NOT_CHECKED",
              },
              ...(contact.groupId ? { $addToSet: { groups: contact.groupId } } : {}),
            },
          },
        };
      }));
      restoredCount += slice.length;
    }
  }

  let newlyCreatedCount = 0;
  let insertRaceDuplicates = 0;
  if (brandNew.length) {
    for (let i = 0; i < brandNew.length; i += IMPORT_CHUNK_SIZE) {
      const slice = brandNew.slice(i, i + IMPORT_CHUNK_SIZE);
      const docsToInsert = slice.map((contact) => {
        const blockedBySupp = isSuppressedRow(contact);
        return {
          companyId: req.companyId,
          createdBy: req.user._id,
          name: contact.name,
          phone: contact.phone || "",
          email: contact.email,
          groups: contact.groupId ? [contact.groupId] : [],
          customFields: contact.customFields,
          consentStatus: blockedBySupp ? "OPTED_OUT" : "OPTED_IN",
          consentSource: contact.consentSource,
          consentAt: blockedBySupp ? undefined : now,
        };
      });
      try {
        const inserted = await Contact.insertMany(docsToInsert, { ordered: false });
        newlyCreatedCount += inserted.length;
      } catch (insertErr) {
        if (insertErr?.insertedDocs) {
          newlyCreatedCount += insertErr.insertedDocs.length;
        }
        const writeErrors = Array.isArray(insertErr?.writeErrors) ? insertErr.writeErrors : [];
        const dupErrors = writeErrors.filter((we) => we?.code === 11000);
        if (dupErrors.length > 0 && writeErrors.length === dupErrors.length) {
          insertRaceDuplicates += dupErrors.length;
        } else if (insertErr?.code === 11000) {
          insertRaceDuplicates += 1;
        } else {
          throw insertErr;
        }
      }
    }
  }

  const skippedExisting = shouldUpdateExisting ? 0 : activeMatches.length;
  const skippedInTrash = shouldRestoreTrashed ? 0 : trashedMatches.length;
  const effectiveSkippedSameEmail = shouldUpdateExisting ? Math.max(0, skippedSameEmail - activeMatches.filter((m) => m.matchReason === "SKIPPED_SAME_EMAIL").length) : skippedSameEmail;
  const effectiveSkippedSamePhone = shouldUpdateExisting ? Math.max(0, skippedSamePhone - activeMatches.filter((m) => m.matchReason === "SKIPPED_SAME_PHONE").length) : skippedSamePhone;
  const effectiveSkippedBoth = shouldUpdateExisting ? Math.max(0, skippedBothMatched - activeMatches.filter((m) => m.matchReason === "SKIPPED_BOTH_MATCHED").length) : skippedBothMatched;
  const totalSkipped = inFileDuplicates + skippedExisting + skippedInTrash + insertRaceDuplicates;
  const totalProcessed = newlyCreatedCount + restoredCount + updatedExistingCount;

  const jobDoc = await ContactImportJob.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    filename: String(filename || "contacts-import").slice(0, 255),
    fileType: fileType === "xlsx" ? "xlsx" : "csv",
    worksheetName: String(worksheetName || "").slice(0, 120),
    headerRowIndex: Number(headerRowIndex) || 1,
    status: invalidRecords > 0 && totalProcessed === 0 ? "FAILED" : invalidRecords > 0 ? "PARTIAL" : "COMPLETED",
    duplicateMode: shouldUpdateExisting ? "UPDATE" : "SKIP",
    totalRows: contacts.length,
    importedCount: totalProcessed,
    newlyCreatedCount,
    updatedCount: updatedExistingCount,
    restoredCount,
    skippedDuplicateCount: skippedExisting + inFileDuplicates + insertRaceDuplicates,
    skippedSameEmailCount: effectiveSkippedSameEmail,
    skippedSamePhoneCount: effectiveSkippedSamePhone + insertRaceDuplicates,
    skippedBothMatchedCount: effectiveSkippedBoth,
    skippedInTrashCount: skippedInTrash,
    skippedSuppressedCount: suppressedBlockedCount,
    failedCount: invalidRecords,
    rowErrors,
  }).catch(() => null);

  return {
    jobId: jobDoc ? String(jobDoc._id) : null,
    imported: totalProcessed,
    newlyCreated: newlyCreatedCount,
    restored: restoredCount,
    updated: updatedExistingCount,
    skippedExisting,
    skippedSameEmail: effectiveSkippedSameEmail,
    skippedSamePhone: effectiveSkippedSamePhone + insertRaceDuplicates,
    skippedBothMatched: effectiveSkippedBoth,
    skippedInTrash,
    skippedInFile: inFileDuplicates,
    skippedSuppressed: suppressedBlockedCount,
    failed: invalidRecords,
    rowErrorsCount: rowErrors.length,
    skipped: totalSkipped,
  };
}

async function importContacts(req, res) {
  const {
    contacts,
    filename,
    consentSource,
    groupAction,
    existingGroupId,
    newGroupName,
    groupId,
    duplicateMode = "SKIP",
    restoreTrashed = false,
  } = req.body || {};

  const resultData = await executeNormalizedContactImport(req, {
    contacts,
    fileType: "csv",
    filename: filename || "csv-import.csv",
    consentSource,
    groupAction,
    existingGroupId,
    newGroupName,
    groupId,
    duplicateMode,
    restoreTrashed,
  });

  return res.status(201).json({
    success: true,
    data: resultData,
  });
}

async function inspectXlsx(req, res) {
  if (!req.file || !req.file.buffer) {
    throw new AppError(400, "Upload an .xlsx Excel file first.");
  }
  const sheetName = typeof req.body?.sheetName === "string" ? req.body.sheetName : "";
  const headerRowIndex = req.body?.headerRowIndex ? Number.parseInt(req.body.headerRowIndex, 10) : null;
  const inspected = await inspectXlsxBuffer(req.file.buffer, { sheetName, headerRowIndex });
  return res.json({ success: true, data: inspected });
}

async function importXlsx(req, res) {
  if (!req.file || !req.file.buffer) {
    throw new AppError(400, "Upload an .xlsx Excel file to import.");
  }
  const parseIdx = (v) => {
    const n = Number.parseInt(v, 10);
    return Number.isNaN(n) ? -1 : n;
  };
  let customFieldCols = [];
  if (typeof req.body?.customFieldCols === "string" && req.body.customFieldCols.trim()) {
    try {
      const parsed = JSON.parse(req.body.customFieldCols);
      if (Array.isArray(parsed)) customFieldCols = parsed.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
    } catch {}
  }

  const parsedSheet = await parseXlsxContactsStream(req.file.buffer, {
    sheetName: typeof req.body?.sheetName === "string" ? req.body.sheetName : "",
    headerRowNumber: parseIdx(req.body?.headerRowIndex) >= 1 ? parseIdx(req.body?.headerRowIndex) : 1,
    nameCol: parseIdx(req.body?.nameCol),
    phoneCol: parseIdx(req.body?.phoneCol),
    emailCol: parseIdx(req.body?.emailCol),
    groupCol: parseIdx(req.body?.groupCol),
    customFieldCols,
    consentSource: typeof req.body?.consentSource === "string" && req.body.consentSource.trim()
      ? req.body.consentSource.trim()
      : "Excel Import",
  });

  const resultData = await executeNormalizedContactImport(req, {
    contacts: parsedSheet.rows,
    fileType: "xlsx",
    filename: req.file.originalname || "contacts.xlsx",
    worksheetName: parsedSheet.sheetName,
    headerRowIndex: parseIdx(req.body?.headerRowIndex) >= 1 ? parseIdx(req.body?.headerRowIndex) : 1,
    consentSource: req.body?.consentSource,
    groupAction: req.body?.groupAction,
    existingGroupId: req.body?.existingGroupId,
    newGroupName: req.body?.newGroupName,
    groupId: req.body?.groupId,
    duplicateMode: req.body?.duplicateMode || "SKIP",
    restoreTrashed: String(req.body?.restoreTrashed || "").toLowerCase() === "true",
  });

  return res.status(201).json({ success: true, data: resultData });
}

function autoDetectBatchColumns(headers = [], sampleRows = []) {
  const norm = headers.map((h) => String(h || "").trim().toLowerCase().replace(/[\s_\-.]+/g, ""));
  const nameKeys = ["name", "fullname", "contact", "contactname", "customer", "customername", "client", "user", "person", "lead"];
  const phoneKeys = ["phone", "phonenumber", "phoneno", "mobile", "mobilenumber", "mobileno", "contactnumber", "contactno", "whatsapp", "whatsappnumber", "tel", "telephone", "number"];
  const emailKeys = ["email", "emailaddress", "mail", "email1"];
  const groupKeys = ["group", "groupname", "groupid", "segment", "category", "list"];

  const hasPhoneData = (idx) => {
    if (idx < 0 || !sampleRows?.length) return idx >= 0;
    return sampleRows.some((r) => {
      const val = String(r[idx] || "").trim();
      if (!val || val.includes("@")) return false;
      const digits = val.replace(/\D/g, "");
      return digits.length >= 7 && digits.length <= 15;
    });
  };

  let nameCol = norm.findIndex((h) => nameKeys.includes(h));
  let phoneCol = norm.findIndex((h, idx) => phoneKeys.includes(h) && hasPhoneData(idx));
  let emailCol = norm.findIndex((h) => emailKeys.includes(h));
  const groupCol = norm.findIndex((h) => groupKeys.includes(h));

  if (emailCol < 0) {
    for (let c = 0; c < headers.length; c++) {
      if ((sampleRows || []).some((r) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(r[c] || "").trim()))) {
        emailCol = c;
        break;
      }
    }
  }
  if (phoneCol < 0) {
    for (let c = 0; c < headers.length; c++) {
      if (c === emailCol || c === nameCol) continue;
      if ((sampleRows || []).some((r) => { const d = String(r[c] || "").replace(/\D/g, ""); return d.length >= 7 && d.length <= 15; })) {
        phoneCol = c;
        break;
      }
    }
  }
  if (nameCol < 0 && phoneCol >= 0 && !hasPhoneData(phoneCol)) {
    nameCol = phoneCol;
    phoneCol = -1;
  }
  return { nameCol, phoneCol, emailCol, groupCol };
}

function parseSimpleCsvText(text = "") {
  const rows = [];
  let row = [];
  let val = "";
  let inQuotes = false;
  const clean = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { val += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else val += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(val.trim());
      val = "";
    } else if (ch === "\n" || (ch === "\r" && next === "\n")) {
      if (ch === "\r") i++;
      row.push(val.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      val = "";
    } else if (ch !== "\r") {
      val += ch;
    }
  }
  row.push(val.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

async function importXlsxBatch(req, res) {
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length) {
    throw new AppError(400, "Upload at least one .xlsx or .csv file.");
  }

  let fileConfigs = [];
  if (typeof req.body?.fileConfigs === "string" && req.body.fileConfigs.trim()) {
    try {
      const parsed = JSON.parse(req.body.fileConfigs);
      if (Array.isArray(parsed)) fileConfigs = parsed;
    } catch {}
  }

  const combinedRows = [];
  const fileNames = [];
  const sheetNames = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const cfg = fileConfigs[i] || {};
    const fname = f.originalname || `file_${i + 1}`;
    fileNames.push(fname);

    if (/\.csv$/i.test(fname)) {
      const matrix = parseSimpleCsvText(f.buffer.toString("utf8"));
      if (matrix.length < 2) continue;
      const hrIdx = Math.max(1, Number.parseInt(cfg.headerRowIndex, 10) || 1) - 1;
      const headers = matrix[hrIdx] || matrix[0];
      const dataRows = matrix.slice(hrIdx + 1);
      const detected = autoDetectBatchColumns(headers, dataRows.slice(0, 5));
      const nameCol = Number.isInteger(cfg.nameCol) && cfg.nameCol >= 0 ? cfg.nameCol : detected.nameCol;
      const phoneCol = Number.isInteger(cfg.phoneCol) && cfg.phoneCol >= 0 ? cfg.phoneCol : detected.phoneCol;
      const emailCol = Number.isInteger(cfg.emailCol) && cfg.emailCol >= 0 ? cfg.emailCol : detected.emailCol;
      const groupCol = Number.isInteger(cfg.groupCol) && cfg.groupCol >= 0 ? cfg.groupCol : detected.groupCol;
      const std = new Set([nameCol, phoneCol, emailCol, groupCol].filter((n) => n >= 0));

      dataRows.forEach((r, rIdx) => {
        const custom = {};
        headers.forEach((h, cIdx) => {
          if (!std.has(cIdx) && r[cIdx]) {
            const key = String(h || `Column ${cIdx + 1}`).replace(/[^\p{L}\p{N}_ -]/gu, "").trim().slice(0, 80);
            if (key) custom[key] = String(r[cIdx]).slice(0, 500);
          }
        });
        combinedRows.push({
          sourceFile: fname,
          sourceSheet: "CSV",
          rowNumber: hrIdx + rIdx + 2,
          name: nameCol >= 0 ? (r[nameCol] || "") : "",
          phone: phoneCol >= 0 ? (r[phoneCol] || "") : "",
          email: emailCol >= 0 ? (r[emailCol] || "") : "",
          groupId: groupCol >= 0 ? (r[groupCol] || "") : "",
          customFields: custom,
          consentConfirmed: true,
          consentSource: req.body?.consentSource || `Multi-File Import (${fname})`,
        });
      });
      sheetNames.push("CSV");
      continue;
    }

    // Native .xlsx workbook
    const inspected = await inspectXlsxBuffer(f.buffer, {
      sheetName: cfg.sheetName || "",
      headerRowIndex: cfg.headerRowIndex || null,
    });
    const detected = autoDetectBatchColumns(inspected.headers, inspected.sampleRows);
    const nameCol = Number.isInteger(cfg.nameCol) && cfg.nameCol >= -1 ? (cfg.nameCol >= 0 ? cfg.nameCol : detected.nameCol) : detected.nameCol;
    const phoneCol = Number.isInteger(cfg.phoneCol) && cfg.phoneCol >= -1 ? (cfg.phoneCol >= 0 ? cfg.phoneCol : detected.phoneCol) : detected.phoneCol;
    const emailCol = Number.isInteger(cfg.emailCol) && cfg.emailCol >= -1 ? (cfg.emailCol >= 0 ? cfg.emailCol : detected.emailCol) : detected.emailCol;
    const groupCol = Number.isInteger(cfg.groupCol) && cfg.groupCol >= -1 ? (cfg.groupCol >= 0 ? cfg.groupCol : detected.groupCol) : detected.groupCol;

    const parsedSheet = await parseXlsxContactsStream(f.buffer, {
      sheetName: cfg.sheetName || inspected.selectedSheet,
      headerRowNumber: cfg.headerRowIndex || inspected.headerRowNumber || 1,
      nameCol,
      phoneCol,
      emailCol,
      groupCol,
      consentSource: req.body?.consentSource || `Excel Import (${fname})`,
    });
    sheetNames.push(parsedSheet.sheetName);
    for (const row of parsedSheet.rows) {
      combinedRows.push({
        ...row,
        sourceFile: fname,
        sourceSheet: parsedSheet.sheetName,
      });
    }
  }

  if (!combinedRows.length) {
    throw new AppError(400, "No valid contact rows could be extracted from the uploaded files.");
  }
  if (combinedRows.length > MAX_IMPORT_SIZE) {
    throw new AppError(400, `Combined rows (${combinedRows.length}) exceed max ${MAX_IMPORT_SIZE.toLocaleString()} limit.`);
  }

  const resultData = await executeNormalizedContactImport(req, {
    contacts: combinedRows,
    fileType: "xlsx",
    filename: fileNames.join(", ").slice(0, 255),
    worksheetName: [...new Set(sheetNames)].join(", ").slice(0, 120),
    headerRowIndex: 1,
    consentSource: req.body?.consentSource || "Multi-Excel Import",
    groupAction: req.body?.groupAction,
    existingGroupId: req.body?.existingGroupId,
    newGroupName: req.body?.newGroupName,
    groupId: req.body?.groupId,
    duplicateMode: req.body?.duplicateMode || "SKIP",
    restoreTrashed: String(req.body?.restoreTrashed || "").toLowerCase() === "true",
  });

  return res.status(201).json({
    success: true,
    data: {
      ...resultData,
      filesProcessed: files.length,
    },
  });
}

async function listImportHistory(req, res) {
  const jobs = await ContactImportJob.find({ companyId: req.companyId })
    .select("-rowErrors")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return res.json({ success: true, data: { jobs } });
}

async function downloadImportErrorCsv(req, res) {
  if (!mongoose.isValidObjectId(req.params.jobId)) {
    throw new AppError(404, "Import job was not found.");
  }
  const job = await ContactImportJob.findOne({ _id: req.params.jobId, companyId: req.companyId }).lean();
  if (!job) throw new AppError(404, "Import job was not found.");
  const csv = buildImportErrorCsv(job.rowErrors || []);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="import-errors-${job._id}.csv"`);
  return res.send(csv);
}

async function update(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);
  const input = validateContactInput({
    ...req.body,
    name: req.body?.name ?? contact.name,
    phone: req.body?.phone ?? contact.phone,
    email: req.body?.email ?? contact.email,
    customFields: req.body?.customFields ?? contact.customFields,
  });
  if (contact.phone && input.phone !== contact.phone) {
    throw new AppError(409, "Phone numbers cannot be changed after WACM sync. Archive this contact and add the corrected number as a new contact.");
  }
  if (!contact.phone && input.phone) {
    const dupPhone = await Contact.findOne({ _id: { $ne: contact._id }, companyId: req.companyId, deletedAt: null, phone: input.phone }).lean();
    if (dupPhone) {
      throw new AppError(409, "A contact with this phone number already exists in this workspace.");
    }
    contact.phone = input.phone;
  }

  const requestedConsent = req.body?.consentStatus;
  if (requestedConsent !== undefined && !["OPTED_IN", "OPTED_OUT", "UNKNOWN"].includes(requestedConsent)) {
    throw new AppError(400, "Consent status must be OPTED_IN, OPTED_OUT, or UNKNOWN.");
  }
  if (req.user.role === "AGENT" && requestedConsent && requestedConsent !== contact.consentStatus) {
    throw new AppError(403, "Only a company owner can change WhatsApp consent status.");
  }
  if (requestedConsent === "OPTED_IN" && contact.consentStatus !== "OPTED_IN") {
    const consent = validateContactInput({ ...req.body, ...input, consentConfirmed: req.body?.consentConfirmed }, { requireConsent: true });
    contact.consentSource = consent.consentSource;
    contact.consentAt = new Date();
  }
  contact.name = input.name;
  contact.email = input.email;
  contact.customFields = input.customFields;
  if (input.groupId && !contact.groups.includes(input.groupId)) contact.groups.push(input.groupId);
  if (requestedConsent) contact.consentStatus = requestedConsent;
  if (requestedConsent === "OPTED_OUT" || requestedConsent === "UNKNOWN") {
    contact.consentAt = undefined;
    contact.consentSource = "";
  }
  if (input.phone) {
    try {
      await syncContactsToWacm(req.companyId, [input], input.groupId || contact.groups[0]);
    } catch (syncErr) {
      console.warn("WACM sync skipped during contact update:", syncErr.message);
    }
  }
  await contact.save();
  let attachedCampaignResults = [];
  if (Array.isArray(req.body?.campaignAttachments) && req.body.campaignAttachments.length > 0) {
    attachedCampaignResults = await attachContactToCampaignsHelper({
      companyId: req.companyId,
      userId: req.user._id,
      triggeredByName: req.user?.name || req.user?.email || "",
      contact,
      attachments: req.body.campaignAttachments,
    });
  }
  return res.json({ success: true, data: { contact: publicContact(contact), attachedCampaignResults } });
}

async function remove(req, res) {
  const permanent = String(req.query.permanent || "").toLowerCase() === "true";
  const contact = await findAccessibleContact(req, req.params.contactId, { includeTrashed: permanent });

  if (permanent) {
    await Contact.deleteOne({ _id: contact._id, companyId: req.companyId });
    return res.json({ success: true, data: { deleted: true, permanent: true } });
  }

  contact.deletedAt = new Date();
  await contact.save();
  return res.json({ success: true, data: { deleted: true, trashed: true, contact: publicContact(contact) } });
}

async function restore(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId, { includeTrashed: true });
  if (!contact.deletedAt) {
    return res.json({ success: true, data: { restored: true, contact: publicContact(contact) } });
  }

  if (contact.phone) {
    const activeConflict = await Contact.findOne({
      _id: { $ne: contact._id },
      companyId: req.companyId,
      phone: contact.phone,
      deletedAt: null,
    }).lean();
    if (activeConflict) {
      throw new AppError(409, `Cannot restore: active contact "${activeConflict.name}" already uses phone ${contact.phone}.`);
    }
  }

  contact.deletedAt = null;
  await contact.save();
  return res.json({ success: true, data: { restored: true, contact: publicContact(contact) } });
}

async function bulkDelete(req, res) {
  const { contactIds = [], permanent = false } = req.body || {};
  if (!Array.isArray(contactIds) || !contactIds.length) {
    throw new AppError(400, "Select at least one contact.");
  }
  const validIds = contactIds.filter((id) => mongoose.isValidObjectId(id));
  if (!validIds.length) {
    throw new AppError(400, "No valid contact IDs provided.");
  }

  if (permanent) {
    const resDel = await Contact.deleteMany({ _id: { $in: validIds }, companyId: req.companyId });
    return res.json({ success: true, data: { deletedCount: resDel.deletedCount || 0, permanent: true } });
  }

  const resSoft = await Contact.updateMany(
    { _id: { $in: validIds }, companyId: req.companyId, deletedAt: null },
    { $set: { deletedAt: new Date() } }
  );
  return res.json({ success: true, data: { deletedCount: resSoft.modifiedCount || 0, trashed: true } });
}

async function bulkRestore(req, res) {
  const { contactIds = [] } = req.body || {};
  if (!Array.isArray(contactIds) || !contactIds.length) {
    throw new AppError(400, "Select at least one trashed contact to restore.");
  }
  const validIds = contactIds.filter((id) => mongoose.isValidObjectId(id));
  if (!validIds.length) {
    throw new AppError(400, "No valid contact IDs provided.");
  }

  const trashedList = await Contact.find({
    _id: { $in: validIds },
    companyId: req.companyId,
    deletedAt: { $ne: null },
  });

  const phonesToCheck = trashedList.map((c) => c.phone).filter(Boolean);
  const existingActive = phonesToCheck.length
    ? await Contact.find({ companyId: req.companyId, phone: { $in: phonesToCheck }, deletedAt: null }).select("phone").lean()
    : [];
  const conflictPhones = new Set(existingActive.map((c) => c.phone));

  let restoredCount = 0;
  let skippedCount = 0;
  for (const contact of trashedList) {
    if (contact.phone && conflictPhones.has(contact.phone)) {
      skippedCount += 1;
      continue;
    }
    contact.deletedAt = null;
    await contact.save();
    if (contact.phone) conflictPhones.add(contact.phone);
    restoredCount += 1;
  }

  return res.json({
    success: true,
    data: { restoredCount, skippedCount },
  });
}

async function assign(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);
  const agentId = req.body?.agentId;
  if (agentId !== null && !mongoose.isValidObjectId(agentId)) {
    throw new AppError(400, "Choose a valid company agent or clear the assignment.");
  }
  if (agentId) {
    const agent = await User.findOne({
      _id: agentId,
      companyId: req.companyId,
      role: "AGENT",
      status: "ACTIVE",
    });
    if (!agent) throw new AppError(404, "An active agent in this company was not found.");
  }
  contact.assignedAgentId = agentId || null;
  await contact.save();
  return res.json({ success: true, data: { contact: publicContact(contact) } });
}

async function agents(req, res) {
  const agents = await User.find({
    companyId: req.companyId,
    role: "AGENT",
    status: "ACTIVE",
  }).select("name email").sort({ name: 1 });
  return res.json({
    success: true,
    data: { agents: agents.map((agent) => ({ id: String(agent._id), name: agent.name, email: agent.email })) },
  });
}

async function templates(req, res) {
  let dbTemplates = [];
  try {
    const WhatsAppTemplate = require("../models/WhatsAppTemplate");
    dbTemplates = await WhatsAppTemplate.find({
      companyId: req.companyId,
      status: { $in: ["APPROVED", "approved", "ACTIVE", "active"] },
    }).lean();
  } catch (err) {
    console.warn("Could not load local WhatsApp templates:", err.message);
  }

  let wacmTemplates = [];
  try {
    const payload = await whatsappService.requestForCompany(req.companyId, "templates");
    wacmTemplates = whatsappService.collectionFrom(payload, ["templates", "items", "results", "data"]);
  } catch (err) {
    // WACM might not be connected or has network restriction
  }

  const templateMap = new Map();

  for (const t of dbTemplates) {
    const key = `${t.name}_${t.language || "en"}`.toLowerCase();
    templateMap.set(key, {
      id: t.templateId || String(t._id),
      template_id: t.templateId,
      name: t.name,
      language: t.language || "en",
      language_code: t.language || "en",
      category: t.category || "MARKETING",
      status: t.status || "APPROVED",
      components: t.components,
      variable_count: t.variableCount !== undefined ? t.variableCount : (t.components?.find((c) => c.type === "BODY")?.text?.match(/\{\{\d+\}\}/g) || []).length,
      body: t.components?.find((c) => c.type === "BODY")?.text || "",
    });
  }

  for (const t of wacmTemplates) {
    const name = t.name || t.template_name;
    if (!name) continue;
    const lang = t.language || t.language_code || "en";
    const key = `${name}_${lang}`.toLowerCase();
    templateMap.set(key, {
      id: t.id || t.template_id || name,
      template_id: t.template_id || t.id || name,
      name,
      language: lang,
      language_code: lang,
      category: (t.category || "MARKETING").toUpperCase(),
      status: (t.status || t.approval_status || "APPROVED").toUpperCase(),
      components: t.components,
      variable_count: t.variable_count !== undefined ? t.variable_count : (t.body?.match(/\{\{\d+\}\}/g) || []).length,
      body: t.body || t.components?.find((c) => c.type === "BODY")?.text || "",
    });
  }

  const items = Array.from(templateMap.values());
  return res.json({ success: true, data: { templates: items } });
}

async function groups(req, res) {
  // 1. Fetch Local Workspace Groups
  const localGroups = await ContactGroup.find({ companyId: req.companyId }).lean();
  const distinctAssigned = await Contact.distinct("groups", { companyId: req.companyId, deletedAt: null });

  // Compute actual contact counts per group
  const memberCounts = await Contact.aggregate([
    { $match: { companyId: req.companyId, deletedAt: null } },
    { $unwind: "$groups" },
    { $group: { _id: "$groups", count: { $sum: 1 } } },
  ]);
  const countMap = {};
  for (const m of memberCounts) {
    countMap[m._id] = m.count;
  }

  const groupMap = new Map();

  // Add saved groups
  for (const g of localGroups) {
    groupMap.set(g.name, {
      id: g.name,
      name: g.name,
      description: g.description || "",
      color: g.color || "#2563eb",
      memberCount: countMap[g.name] || 0,
    });
  }

  // Add any assigned groups on contacts
  for (const name of distinctAssigned) {
    if (name && !groupMap.has(name)) {
      groupMap.set(name, {
        id: name,
        name: name,
        description: "Contact Group",
        color: "#16a34a",
        memberCount: countMap[name] || 0,
      });
    }
  }

  // 2. Fetch Provider Groups if WACM is connected
  try {
    const payload = await whatsappService.requestForCompany(req.companyId, "groups");
    const providerList = whatsappService.collectionFrom(payload, ["groups", "items", "results"]);
    for (const p of providerList) {
      const pName = p.name || p.title || p.id;
      if (pName && !groupMap.has(pName)) {
        groupMap.set(pName, {
          id: p.id || pName,
          name: pName,
          description: "WACM Provider Group",
          color: "#0284c7",
          memberCount: countMap[pName] || 0,
        });
      }
    }
  } catch (err) {
    // If WACM is not connected, local groups are still returned seamlessly!
  }

  return res.json({
    success: true,
    data: { groups: [...groupMap.values()] },
  });
}

/**
 * Delete a workspace group
 */
async function deleteGroup(req, res) {
  const name = decodeURIComponent(req.params.name || "").trim();
  if (!name) throw new AppError(400, "Group name is required.");

  await ContactGroup.deleteOne({ companyId: req.companyId, name });
  await Contact.updateMany(
    { companyId: req.companyId, groups: name },
    { $pull: { groups: name } }
  );

  return res.json({
    success: true,
    message: `Group "${name}" deleted successfully.`,
  });
}

/**
 * List tags with counts
 */
async function tags(req, res) {
  const tagCounts = await Contact.aggregate([
    { $match: { companyId: req.companyId, deletedAt: null } },
    { $unwind: "$tags" },
    { $group: { _id: "$tags", count: { $sum: 1 } } },
  ]);
  return res.json({
    success: true,
    data: {
      tags: tagCounts.map((t) => ({ name: t._id, count: t.count })),
    },
  });
}

/**
 * Create or assign a tag
 */
async function createTag(req, res) {
  const { name, contactId } = req.body;
  if (!name || typeof name !== "string" || !name.trim()) {
    throw new AppError(400, "Tag name is required.");
  }
  const cleanTag = name.trim();
  if (contactId && mongoose.Types.ObjectId.isValid(contactId)) {
    await Contact.updateOne(
      { _id: contactId, companyId: req.companyId },
      { $addToSet: { tags: cleanTag } }
    );
  }
  return res.status(201).json({
    success: true,
    data: { name: cleanTag },
    message: `Tag "${cleanTag}" created.`,
  });
}

/**
 * Create a new workspace group
 */
async function createGroup(req, res) {
  const { name, description = "", color = "#2563eb" } = req.body;
  if (!name || typeof name !== "string" || !name.trim()) {
    throw new AppError(400, "Group name is required.");
  }

  const group = await ContactGroup.findOneAndUpdate(
    { companyId: req.companyId, name: name.trim() },
    { $set: { description: description.trim(), color } },
    { upsert: true, new: true }
  );

  return res.status(201).json({
    success: true,
    data: { group },
    message: `Group "${group.name}" created successfully.`,
  });
}

/**
 * Seed initial demo contacts (including John Doe +919998543416)
 */
async function seedDemoContacts(req, res) {
  const companyId = req.companyId;

  // 1. Create default Groups
  await ContactGroup.findOneAndUpdate(
    { companyId, name: "VIP Customers" },
    { $set: { description: "High-value VIP audience", color: "#16a34a" } },
    { upsert: true }
  );
  await ContactGroup.findOneAndUpdate(
    { companyId, name: "New Inquiries" },
    { $set: { description: "Recently captured leads", color: "#2563eb" } },
    { upsert: true }
  );

  // 2. Insert demo contacts
  const demoList = [
    {
      name: "John Doe",
      phone: "+919998543416",
      email: "john.doe@example.com",
      groups: ["VIP Customers"],
      consentStatus: "OPTED_IN",
      consentSource: "Website WhatsApp Opt-in",
      whatsappValid: true,
      whatsappCheckStatus: "CONFIRMED",
    },
    {
      name: "Jane Doe",
      phone: "+919876543210",
      email: "jane.doe@example.com",
      groups: ["VIP Customers"],
      consentStatus: "OPTED_IN",
      consentSource: "Store Purchase",
      whatsappValid: true,
      whatsappCheckStatus: "CONFIRMED",
    },
    {
      name: "Jason Doe",
      phone: "+919825012345",
      email: "jason.doe@example.com",
      groups: ["New Inquiries"],
      consentStatus: "OPTED_IN",
      consentSource: "Exhibition Form",
      whatsappValid: true,
      whatsappCheckStatus: "CONFIRMED",
    },
    {
      name: "Emily Doe",
      phone: "+919712345678",
      email: "emily.doe@example.com",
      groups: ["VIP Customers"],
      consentStatus: "OPTED_IN",
      consentSource: "Customer Referral",
      whatsappValid: true,
      whatsappCheckStatus: "CONFIRMED",
    },
  ];

  for (const item of demoList) {
    await Contact.findOneAndUpdate(
      { companyId, phone: item.phone },
      {
        $set: {
          name: item.name,
          email: item.email,
          groups: item.groups,
          consentStatus: item.consentStatus,
          consentSource: item.consentSource,
          whatsappValid: item.whatsappValid,
          whatsappCheckStatus: item.whatsappCheckStatus,
          deletedAt: null,
        },
      },
      { upsert: true, new: true }
    );
  }

  const allContacts = await Contact.find({ companyId, deletedAt: null }).sort({ createdAt: -1 });

  return res.json({
    success: true,
    data: {
      message: "4 demo contacts (including John Doe +919998543416) added to VIP Customers group!",
      contacts: allContacts,
      count: allContacts.length,
    },
  });
}

async function messages(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);

  // If the contact's phone is the connected WhatsApp Web session itself (self-chat test),
  // once the message has been delivered to the phone (>2s ago), mark it as READ dynamically
  try {
    const whatsappWebService = require("../services/whatsappWebService");
    const sessionStatus = await whatsappWebService.getSessionStatus(req.companyId).catch(() => null);
    const cleanSessionPhone = (sessionStatus?.phone || "").replace(/\D/g, "");
    const cleanContactPhone = (contact.phone || "").replace(/\D/g, "");

    if (sessionStatus?.connected && cleanSessionPhone && cleanContactPhone === cleanSessionPhone) {
      const twoSecondsAgo = new Date(Date.now() - 2000);
      await Message.updateMany(
        {
          companyId: req.companyId,
          contactId: contact._id,
          direction: "OUTBOUND",
          status: { $in: ["SENT", "DELIVERED", "QUEUED"] },
          createdAt: { $lte: twoSecondsAgo },
        },
        { status: "READ" },
      );
    }
  } catch (_) {}

  const rows = await Message.find({ companyId: req.companyId, contactId: contact._id })
    .sort({ createdAt: -1 })
    .limit(200);
  rows.reverse();
  let providerMessages = [];
  let historyWarning = "";
  try {
    const conversationsPayload = await whatsappService.requestForCompany(req.companyId, "conversations");
    const conversations = whatsappService.collectionFrom(conversationsPayload, ["conversations", "items", "results"]);
    const conversation = findConversationForPhone(conversations, contact.phone);
    if (conversation) {
      const conversationId = conversation.id || conversation.conversation_id || conversation._id;
      if (conversationId !== undefined && conversationId !== null && String(conversationId).trim()) {
        const historyPayload = await whatsappService.requestForCompany(
          req.companyId,
          `conversations/${encodeURIComponent(String(conversationId))}/messages`,
        );
        providerMessages = normalizeConversationMessages(
          whatsappService.collectionFrom(historyPayload, ["messages", "items", "results"]),
          { companyId: req.companyId, contactId: contact._id },
        );
      }
    }
  } catch (error) {
    historyWarning = "Live WACM conversation history could not be loaded. Locally recorded messages are still available.";
    console.error("WACM conversation history could not be loaded", {
      companyId: String(req.companyId),
      contactId: String(contact._id),
      statusCode: Number(error.statusCode || error.status) || null,
      providerStatus: Number(error.providerStatus) || null,
    });
  }
  const providerIds = new Set(providerMessages.map((message) => message.providerMessageId));
  const mergedMessages = [
    ...providerMessages,
    ...rows.filter((message) => !message.providerMessageId || !providerIds.has(message.providerMessageId)),
  ].sort((left, right) => new Date(left.createdAt || 0) - new Date(right.createdAt || 0));
  return res.json({
    success: true,
    data: { contact: publicContact(contact), messages: mergedMessages, historyWarning },
  });
}

function whatsappReachability(payload, phone) {
  const keys = new Set([
    "is_whatsapp",
    "whatsapp_valid",
    "is_whatsapp_number",
    "whatsapp_reachable",
    "is_valid",
    "exists_on_whatsapp",
  ]);
  const pending = [payload];
  while (pending.length) {
    const current = pending.shift();
    if (!current || typeof current !== "object") continue;
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }
    const resultPhone = current.phone || current.number || current.input;
    const matchesPhone = !resultPhone
      || String(resultPhone).replace(/\D/g, "") === phone.replace(/\D/g, "");
    if (matchesPhone) {
      for (const [key, value] of Object.entries(current)) {
        if (keys.has(key.toLowerCase()) && typeof value === "boolean") return value;
        if (keys.has(key.toLowerCase()) && typeof value === "string" && ["true", "false"].includes(value.toLowerCase())) {
          return value.toLowerCase() === "true";
        }
      }
      if (String(current.check_status || "").toLowerCase() === "pending") return "pending";
    }
    pending.push(...Object.values(current));
  }
  return null;
}

async function verify(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);
  const refresh = contact.whatsappCheckStatus !== "PENDING";
  const payload = await whatsappService.requestForCompany(req.companyId, "contacts/check-phone", {
    method: "POST",
    body: { phone: contact.phone, ...(refresh ? { refresh: true } : {}) },
  });
  const reachable = whatsappReachability(payload, contact.phone);
  if (reachable === null) {
    const error = new AppError(
      502,
      "WACM's phone-check endpoint responded, but did not include a recognized reachability result. The contact remains unverified; check WACM API Logs for the response format.",
    );
    error.expose = true;
    throw error;
  }
  if (reachable === "pending") {
    contact.whatsappValid = null;
    contact.whatsappCheckStatus = "PENDING";
  } else {
    contact.whatsappValid = reachable;
    contact.whatsappCheckStatus = "COMPLETED";
  }
  await contact.save();
  return res.status(reachable === "pending" ? 202 : 200).json({
    success: true,
    data: { contact: publicContact(contact), verificationPending: reachable === "pending" },
  });
}

function templateDetails(templates, templateIdOrName) {
  const selected = templates.find((template) =>
    String(template.id || template.template_id || template.templateId || template.name) === templateIdOrName
    || String(template.name) === templateIdOrName);
  if (!selected) throw new AppError(400, "Choose an approved template available in the connected WACM account.");
  const status = String(selected.status || selected.approval_status || selected.state || "").toLowerCase();
  if (status !== "approved" && status !== "active") {
    throw new AppError(400, "Only Meta-approved WhatsApp templates can be sent.");
  }
  if (typeof selected.name !== "string" || !selected.name.trim()) {
    throw new AppError(502, "WACM did not provide the selected template's sendable name.");
  }
  return selected;
}

async function sendTemplate(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);
  if (contact.consentStatus !== "OPTED_IN") {
    throw new AppError(400, "This contact has no recorded WhatsApp opt-in. Record valid consent before sending.");
  }
  if (!contact.whatsappValid) {
    throw new AppError(400, "This contact has not been verified as WhatsApp-reachable. Verify the number before sending.");
  }
  const { templateId, language = "en", variables = [] } = req.body || {};
  if (typeof templateId !== "string" || !templateId.trim() || templateId.length > 120) {
    throw new AppError(400, "Select an approved WhatsApp template.");
  }
  if (typeof language !== "string" || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) {
    throw new AppError(400, "Use a valid WhatsApp template language code.");
  }
  if (!Array.isArray(variables) || variables.length > 20
    || variables.some((value) => typeof value !== "string" || value.length > 1024)) {
    throw new AppError(400, "Template variables must be an array of up to 20 text values.");
  }

  // 1. Gather all templates (database approved templates + WACM)
  let dbTemplates = [];
  try {
    const WhatsAppTemplate = require("../models/WhatsAppTemplate");
    dbTemplates = await WhatsAppTemplate.find({
      companyId: req.companyId,
      status: { $in: ["APPROVED", "approved", "ACTIVE", "active"] },
    }).lean();
  } catch (err) {}

  let wacmTemplates = [];
  try {
    const templatesPayload = await whatsappService.requestForCompany(req.companyId, "templates");
    wacmTemplates = whatsappService.collectionFrom(templatesPayload, ["templates", "items", "results", "data"]);
  } catch (err) {}

  const availableTemplates = [
    ...dbTemplates.map((t) => ({
      id: t.templateId || String(t._id),
      template_id: t.templateId,
      name: t.name,
      language: t.language || "en",
      language_code: t.language || "en",
      status: t.status || "APPROVED",
      components: t.components,
      variable_count: t.variableCount,
    })),
    ...wacmTemplates,
  ];

  const template = templateDetails(availableTemplates, templateId.trim());
  const name = String(template.name);
  const templateLanguage = String(template.language_code || template.language || "");
  if (/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(templateLanguage) && language !== templateLanguage) {
    throw new AppError(400, `The selected template must be sent using language ${templateLanguage}.`);
  }

  // Format the full message text with variable replacements
  let formattedText = "";
  const bodyComp = template.components?.find((c) => c.type === "BODY");
  const headerComp = template.components?.find((c) => c.type === "HEADER");
  const footerComp = template.components?.find((c) => c.type === "FOOTER");

  if (headerComp?.text) formattedText += `*${headerComp.text}*\n\n`;
  if (bodyComp?.text) {
    let text = bodyComp.text;
    variables.forEach((val, idx) => {
      text = text.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, "g"), val);
    });
    formattedText += text;
  } else {
    formattedText = `Template: ${name}${variables.length ? ` · ${variables.join(" · ")}` : ""}`;
  }
  if (footerComp?.text) formattedText += `\n\n_${footerComp.text}_`;

  const message = await Message.create({
    companyId: req.companyId,
    contactId: contact._id,
    direction: "OUTBOUND",
    type: "TEMPLATE",
    content: formattedText || `Template: ${name}${variables.length ? ` · ${variables.join(" · ")}` : ""}`,
    status: "QUEUED",
    templateName: name,
    sentBy: req.user._id,
  });

  // Check if WhatsApp Web is active for this workspace
  const whatsappWebService = require("../services/whatsappWebService");
  const webConn = await whatsappWebService.getSessionStatus(req.companyId).catch(() => ({ connected: false }));

  let sent = false;

  // Primary path A: If WhatsApp Web (QR session) is connected, send instantly to real WhatsApp!
  if (webConn.connected) {
    try {
      const result = await whatsappWebService.sendTextMessage(req.companyId, contact.phone, formattedText);
      message.providerMessageId = String(result?.messageId || `wa-web-${Date.now()}`);
      message.providerStatus = "delivered";
      if (!["DELIVERED", "READ"].includes(message.status)) {
        message.status = "SENT";
      }
      await message.save();
      sent = true;
      console.log(`✅ [SHARED INBOX DISPATCH VIA WHATSAPP WEB]: Sent template ${name} to ${contact.phone}`);
    } catch (webErr) {
      console.warn("WhatsApp Web send failed, attempting WACM fallback:", webErr.message);
    }
  }

  // Primary path B / Fallback: Send via WACM API
  if (!sent) {
    const body = {
      phone: contact.phone,
      template_name: name,
      template_language: language,
      ...(variables.length ? { variables } : {}),
    };
    try {
      const response = await whatsappService.requestForCompany(req.companyId, "messages/template", {
        method: "POST",
        body,
      });
      const result = response.data || response;
      message.status = "QUEUED";
      message.providerMessageId = String(result.message_id || result.id || result.fb_message_id || "");
      message.providerStatus = String(result.status || response.status || "").slice(0, 80);
      await message.save();
      sent = true;
      console.info("WACM template message accepted", {
        companyId: String(req.companyId),
        messageId: String(message._id),
        providerMessageId: message.providerMessageId || null,
        providerStatus: message.providerStatus || null,
        templateName: name,
        recipientLast4: contact.phone.slice(-4),
      });
    } catch (error) {
      message.status = "FAILED";
      message.error = String(error.message || "Failed to deliver WhatsApp template.").slice(0, 500);
      await message.save();
      console.error("WhatsApp template message failed", {
        companyId: String(req.companyId),
        messageId: String(message._id),
        templateName: name,
        recipientLast4: contact.phone.slice(-4),
        statusCode: Number(error.statusCode || error.status) || null,
        providerStatus: Number(error.providerStatus) || null,
      });
      throw error;
    }
  }

  contact.whatsappValid = true;
  await contact.save();
  return res.status(202).json({ success: true, data: { message } });
}

async function bulkAssignGroup(req, res) {
  const { contactIds, groupAction, existingGroupId, newGroupName } = req.body || {};
  if (!Array.isArray(contactIds) || !contactIds.length) {
    throw new AppError(400, "Select at least one contact to update.");
  }

  let targetGroup = null;
  if (groupAction === "NEW") {
    if (!newGroupName || !newGroupName.trim()) {
      throw new AppError(400, "Provide a name for the new contact group.");
    }
    const cleanName = newGroupName.trim();
    await ContactGroup.findOneAndUpdate(
      { companyId: req.companyId, name: cleanName },
      { $setOnInsert: { companyId: req.companyId, name: cleanName, description: "Created via bulk assign", color: "#2563eb" } },
      { upsert: true }
    );
    targetGroup = cleanName;
  } else if (groupAction === "EXISTING") {
    if (!existingGroupId) throw new AppError(400, "Select an existing group.");
    let resolvedName = String(existingGroupId).trim();
    if (mongoose.Types.ObjectId.isValid(resolvedName)) {
      const found = await ContactGroup.findById(resolvedName).lean();
      if (found) resolvedName = found.name;
    }
    targetGroup = resolvedName;
  } else if (groupAction === "REMOVE") {
    targetGroup = null;
  } else {
    throw new AppError(400, "Invalid group action. Use NEW, EXISTING, or REMOVE.");
  }

  const validIds = contactIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (!validIds.length) {
    throw new AppError(400, "No valid contact IDs provided.");
  }

  if (groupAction === "REMOVE") {
    await Contact.updateMany(
      { _id: { $in: validIds }, companyId: req.companyId, deletedAt: null },
      { $set: { groups: [] } }
    );
  } else {
    await Contact.updateMany(
      { _id: { $in: validIds }, companyId: req.companyId, deletedAt: null },
      { $addToSet: { groups: targetGroup } }
    );
  }

  return res.json({
    success: true,
    data: {
      updated: validIds.length,
      group: targetGroup,
      message: groupAction === "REMOVE" ? "Removed from groups" : `Assigned to ${targetGroup}`,
    },
  });
}

const DEFAULT_CUSTOM_FIELDS = [
  { key: "name", sample: "John Doe" },
  { key: "email", sample: "john.doe@example.com" },
  { key: "phone", sample: "+919876543210" },
];

async function getCustomFieldKeys(req, res) {
  const [contacts, company] = await Promise.all([
    Contact.find({ companyId: req.companyId, deletedAt: null })
      .select("name email phone customFields")
      .limit(1000)
      .lean(),
    Company.findById(req.companyId).select("customFieldDefinitions").lean(),
  ]);

  const fieldStats = {};
  for (const def of DEFAULT_CUSTOM_FIELDS) {
    fieldStats[def.key] = {
      key: def.key,
      count: 0,
      sample: def.sample,
      isDefault: true,
    };
  }

  for (const def of company?.customFieldDefinitions || []) {
    if (def?.key && !["__proto__", "constructor", "prototype"].includes(def.key.toLowerCase())) {
      if (!fieldStats[def.key]) {
        fieldStats[def.key] = {
          key: def.key,
          count: 0,
          sample: def.description || "Custom field",
          isDefined: true,
        };
      }
    }
  }

  for (const c of contacts) {
    if (c.name) fieldStats.name.count += 1;
    if (c.email) fieldStats.email.count += 1;
    if (c.phone) fieldStats.phone.count += 1;
    if (c.customFields) {
      const entries = c.customFields instanceof Map
        ? Array.from(c.customFields.entries())
        : Object.entries(c.customFields);
      for (const [k, v] of entries) {
        if (k && !["__proto__", "constructor", "prototype"].includes(k.toLowerCase())) {
          if (!fieldStats[k]) {
            fieldStats[k] = { key: k, count: 0, sample: String(v) };
          } else if (fieldStats[k].count === 0 && v) {
            fieldStats[k].sample = String(v);
          }
          fieldStats[k].count += 1;
        }
      }
    }
  }

  const defaultOrder = DEFAULT_CUSTOM_FIELDS.map((d) => d.key);
  const extraKeys = Object.keys(fieldStats).filter((k) => !defaultOrder.includes(k)).sort();
  const keys = [...defaultOrder, ...extraKeys];
  const fields = keys.map((k) => fieldStats[k]);

  return res.json({
    success: true,
    data: {
      keys,
      fields,
    },
  });
}

async function createCustomField(req, res) {
  const rawKey = typeof req.body?.key === "string" ? req.body.key.trim() : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 200) : "";
  const cleanKey = rawKey.toLowerCase().replace(/[\s-]+/g, "_").replace(/[^\w]/g, "");

  if (!cleanKey || cleanKey.length > 80 || ["__proto__", "constructor", "prototype"].includes(cleanKey.toLowerCase())) {
    throw new AppError(400, "Provide a valid custom field name (letters, numbers, or underscores).");
  }

  const company = await Company.findById(req.companyId);
  if (!company) throw new AppError(404, "Company workspace was not found.");

  const existing = (company.customFieldDefinitions || []).find((f) => f.key === cleanKey);
  if (existing) {
    throw new AppError(409, `Custom field "${cleanKey}" already exists.`);
  }

  company.customFieldDefinitions.push({ key: cleanKey, description });
  await company.save();

  return res.status(201).json({
    success: true,
    data: {
      field: {
        key: cleanKey,
        count: 0,
        sample: description || "Custom field",
        isDefined: true,
      },
    },
  });
}

async function deleteCustomField(req, res) {
  const key = decodeURIComponent(req.params.key || "").trim();
  if (!key) throw new AppError(400, "Custom field key is required.");

  await Company.findByIdAndUpdate(req.companyId, {
    $pull: { customFieldDefinitions: { key } },
  });

  return res.json({
    success: true,
    data: { deletedKey: key },
  });
}

function normalizeLogHyperlinks(log = {}) {
  if (Array.isArray(log.hyperlinkStats) && log.hyperlinkStats.length > 0) {
    return log.hyperlinkStats.map((h) => ({
      url: h.url,
      label: h.label || h.url,
      source: h.source || "email_cta",
      position: h.position || null,
      clickCount: h.clickCount || 1,
      firstClickedAt: h.firstClickedAt || null,
      lastClickedAt: h.lastClickedAt || null,
      lastDevice: h.lastDevice || "",
    }));
  }

  // Fallback aggregation from legacy clickedLinks[]
  const map = new Map();
  for (const cl of log.clickedLinks || []) {
    const url = cl.url || "";
    const label = cl.label || url;
    const key = `${url}::${label}`;
    const existing = map.get(key);
    const clickedAt = cl.clickedAt ? new Date(cl.clickedAt) : null;
    if (existing) {
      existing.clickCount += 1;
      if (clickedAt && (!existing.lastClickedAt || clickedAt > new Date(existing.lastClickedAt))) {
        existing.lastClickedAt = clickedAt;
      }
      if (cl.device) existing.lastDevice = cl.device;
    } else {
      map.set(key, {
        url,
        label,
        source: cl.source || "email_cta",
        position: cl.position || null,
        clickCount: 1,
        firstClickedAt: clickedAt,
        lastClickedAt: clickedAt,
        lastDevice: cl.device || "",
      });
    }
  }
  return Array.from(map.values());
}

function computeContactEngagementStats(logs = []) {
  const campaignsSent = logs.length;
  let emailCampaigns = 0;
  let whatsappCampaigns = 0;
  let campaignsDelivered = 0;
  let campaignsOpened = 0;
  let campaignsClicked = 0;
  let campaignsDeleted = 0;
  let campaignsFailed = 0;
  let totalOpens = 0;
  let totalHyperlinkClicks = 0;

  const hyperlinkAgg = new Map();

  for (const log of logs) {
    if (log.channel === "whatsapp") whatsappCampaigns += 1;
    else emailCampaigns += 1;

    if (log.status === "FAILED") campaignsFailed += 1;
    else if (log.status !== "PENDING") campaignsDelivered += 1;

    if (log.status === "DELETED") campaignsDeleted += 1;

    const wasClicked = log.status === "CLICKED" || (log.clickCount || 0) > 0;
    const wasOpened = wasClicked || log.status === "OPENED" || (log.openCount || 0) > 0;
    if (wasOpened) campaignsOpened += 1;
    if (wasClicked) campaignsClicked += 1;

    totalOpens += log.openCount || (wasOpened ? 1 : 0);

    const links = normalizeLogHyperlinks(log);
    const logClickSum = links.reduce((sum, item) => sum + (item.clickCount || 1), 0);
    totalHyperlinkClicks += Math.max(log.clickCount || 0, logClickSum);

    for (const link of links) {
      const key = `${link.url}::${link.label}`;
      const existing = hyperlinkAgg.get(key);
      const cId = log.campaignId ? String(log.campaignId) : String(log._id);
      if (existing) {
        existing.totalClicks += link.clickCount || 1;
        existing.campaignIds.add(cId);
        if (link.lastClickedAt && (!existing.lastClickedAt || new Date(link.lastClickedAt) > new Date(existing.lastClickedAt))) {
          existing.lastClickedAt = link.lastClickedAt;
        }
      } else {
        hyperlinkAgg.set(key, {
          url: link.url,
          label: link.label,
          source: link.source || "email_cta",
          totalClicks: link.clickCount || 1,
          campaignIds: new Set([cId]),
          lastClickedAt: link.lastClickedAt || null,
        });
      }
    }
  }

  const denom = Math.max(1, campaignsDelivered || campaignsSent);
  const openRatePct = campaignsSent ? Math.min(100, Math.round((campaignsOpened / denom) * 100)) : 0;
  const clickRatePct = campaignsSent ? Math.min(100, Math.round((campaignsClicked / denom) * 100)) : 0;

  // Interest Ratio: clicked campaigns weighted 100%, opened-only campaigns weighted 45%
  const openedOnly = Math.max(0, campaignsOpened - campaignsClicked);
  const interestRatioPct = campaignsSent
    ? Math.min(100, Math.round(((campaignsClicked * 1.0 + openedOnly * 0.45) / denom) * 100))
    : 0;

  let interestTier = "Unengaged";
  if (campaignsSent === 0) interestTier = "No Campaigns";
  else if (interestRatioPct >= 60 || campaignsClicked >= 2) interestTier = "Highly Interested";
  else if (interestRatioPct >= 25 || campaignsClicked >= 1 || campaignsOpened >= 2) interestTier = "Warm";
  else if (campaignsOpened >= 1) interestTier = "Passive";

  const topHyperlinks = Array.from(hyperlinkAgg.values())
    .map((h) => ({
      url: h.url,
      label: h.label,
      source: h.source,
      totalClicks: h.totalClicks,
      campaignsCount: h.campaignIds.size,
      lastClickedAt: h.lastClickedAt,
    }))
    .sort((a, b) => b.totalClicks - a.totalClicks);

  return {
    campaignsSent,
    campaignsDelivered,
    campaignsOpened,
    campaignsClicked,
    campaignsDeleted,
    campaignsFailed,
    emailCampaigns,
    whatsappCampaigns,
    openRatePct,
    clickRatePct,
    totalOpens,
    totalHyperlinkClicks,
    interestedCampaignsCount: campaignsClicked,
    engagedCampaignsCount: campaignsOpened,
    interestRatioPct,
    interestTier,
    topHyperlinks,
  };
}

/**
 * Per-Contact 360° Engagement Profile across all Email & WhatsApp campaigns
 * GET /api/v1/contacts/:contactId/engagement
 */
async function getEngagementProfile(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId, { includeTrashed: true });

  const orConditions = [{ recipientId: contact._id }];
  if (contact.email) {
    const cleanEmail = String(contact.email).trim().toLowerCase();
    orConditions.push({ recipientEmail: cleanEmail });
  }
  if (contact.phone) {
    const cleanPhone = String(contact.phone).trim();
    const digits = cleanPhone.replace(/\D/g, "");
    orConditions.push({ recipientPhone: cleanPhone });
    if (digits.length >= 10) {
      const last10 = digits.slice(-10);
      orConditions.push({ recipientPhone: last10 });
      orConditions.push({ recipientPhone: `+91${last10}` });
    }
  }

  const logs = await CampaignLog.find({
    companyId: req.companyId,
    $or: orConditions,
  })
    .select("-renderedHtml -clickedLinks.snapshotImage -journeyEvents.snapshotImage")
    .sort({ createdAt: -1 })
    .lean();

  const campaignIds = [...new Set(logs.map((l) => l.campaignId).filter(Boolean).map(String))];
  const campaigns = campaignIds.length
    ? await Campaign.find({ _id: { $in: campaignIds } }).select("campaignName channel status scheduledAt completedAt createdAt").lean()
    : [];
  const campaignMap = new Map(campaigns.map((c) => [String(c._id), c]));

  const summary = computeContactEngagementStats(logs);
  const campaignHistory = logs.map((l) => {
    const camp = l.campaignId ? campaignMap.get(String(l.campaignId)) : null;
    const hyperlinks = normalizeLogHyperlinks(l).sort((a, b) => (b.clickCount || 1) - (a.clickCount || 1));
    const totalClicksInCamp = Math.max(l.clickCount || 0, hyperlinks.reduce((s, h) => s + (h.clickCount || 1), 0));
    return {
      logId: String(l._id),
      campaignId: l.campaignId ? String(l.campaignId) : null,
      campaignName: camp?.campaignName || "Direct / Archived Campaign",
      channel: l.channel,
      status: l.status,
      openCount: l.openCount || 0,
      clickCount: totalClicksInCamp,
      openDevice: l.openDevice || "",
      dispatchedAt: l.dispatchedAt || l.createdAt,
      firstOpenedAt: l.firstOpenedAt || null,
      lastOpenedAt: l.lastOpenedAt || null,
      deletedAt: l.deletedAt || null,
      errorMessage: l.errorMessage || null,
      hyperlinks,
    };
  });

  const batchMatchOr = [{ "recipients.recipientId": contact._id }, { "recipients.contactId": contact._id }];
  if (contact.email) batchMatchOr.push({ "recipients.email": String(contact.email).trim().toLowerCase() });
  if (contact.phone) batchMatchOr.push({ "recipients.phone": String(contact.phone).trim() });

  const upcomingBatches = await CampaignBatch.find({
    companyId: req.companyId,
    status: { $in: ["SCHEDULED", "PENDING", "PROCESSING", "PAUSED"] },
    $or: batchMatchOr,
  })
    .sort({ scheduledFor: 1, createdAt: -1 })
    .select("campaignId runKey runLabel triggerType status scheduledFor createdAt")
    .lean();

  const upcomingCampIds = [...new Set(upcomingBatches.map((b) => String(b.campaignId)).filter(Boolean))];
  const upcomingCamps = upcomingCampIds.length
    ? await Campaign.find({ _id: { $in: upcomingCampIds }, companyId: req.companyId })
        .select("campaignName channel status scheduledAt")
        .lean()
    : [];
  const upcomingCampMap = new Map(upcomingCamps.map((c) => [String(c._id), c]));
  const upcomingScheduled = upcomingBatches.map((b) => {
    const camp = upcomingCampMap.get(String(b.campaignId));
    return {
      batchId: String(b._id),
      campaignId: String(b.campaignId),
      campaignName: camp?.campaignName || "Campaign",
      channel: camp?.channel || "email",
      runKey: b.runKey || "r1",
      runLabel: b.runLabel || "",
      triggerType: b.triggerType || "",
      status: b.status,
      scheduledFor: b.scheduledFor || camp?.scheduledAt || b.createdAt,
    };
  });

  return res.json({
    success: true,
    data: {
      contact: publicContact(contact),
      summary,
      campaignHistory,
      upcomingScheduled,
    },
  });
}

async function bulkTagContacts(req, res) {
  const { contactIds = [], tag = "", tags = [], action = "ADD" } = req.body || {};
  if (!Array.isArray(contactIds) || !contactIds.length) {
    throw new AppError(400, "Select at least one contact.");
  }
  const tagList = [
    ...(Array.isArray(tags) ? tags : []),
    ...(tag ? [tag] : []),
  ]
    .map((t) => String(t || "").trim().slice(0, 60))
    .filter(Boolean);
  if (!tagList.length) {
    throw new AppError(400, "Tag name is required.");
  }
  const validIds = contactIds.filter((id) => mongoose.isValidObjectId(id));
  if (!validIds.length) throw new AppError(400, "No valid contact IDs provided.");

  const updateOp = String(action).toUpperCase() === "REMOVE"
    ? { $pull: { tags: { $in: tagList } } }
    : { $addToSet: { tags: { $each: tagList } } };

  const result = await Contact.updateMany(
    { _id: { $in: validIds }, companyId: req.companyId, deletedAt: null },
    updateOp
  );
  return res.json({ success: true, data: { modifiedCount: result.modifiedCount || 0, tag: tagList[0], tags: tagList } });
}

async function addContactNote(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId, { includeTrashed: true });
  const raw = typeof req.body?.text === "string" ? req.body.text : (typeof req.body?.body === "string" ? req.body.body : "");
  const text = raw.trim().slice(0, 1000);
  if (!text) throw new AppError(400, "Note text is required.");

  contact.notes = contact.notes || [];
  contact.notes.push({
    text,
    authorId: req.user._id,
    authorName: req.user.name || req.user.email || "Team Member",
    createdAt: new Date(),
  });
  if (contact.notes.length > 200) contact.notes = contact.notes.slice(-200);
  await contact.save();

  return res.status(201).json({ success: true, data: { notes: contact.notes } });
}

async function mergeContacts(req, res) {
  const { primaryId, duplicateIds = [] } = req.body || {};
  if (!mongoose.isValidObjectId(primaryId) || !Array.isArray(duplicateIds) || !duplicateIds.length) {
    throw new AppError(400, "Provide a primary contact ID and at least one duplicate contact ID to merge.");
  }
  const primary = await findAccessibleContact(req, primaryId);
  const validDupIds = duplicateIds.filter((id) => mongoose.isValidObjectId(id) && String(id) !== String(primaryId));
  const duplicates = await Contact.find({ _id: { $in: validDupIds }, companyId: req.companyId, deletedAt: null });
  if (!duplicates.length) {
    throw new AppError(404, "No valid duplicate contacts found to merge.");
  }

  const now = new Date();
  for (const dup of duplicates) {
    if (!primary.email && dup.email) primary.email = dup.email;
    if (!primary.companyName && dup.companyName) primary.companyName = dup.companyName;
    if (!primary.designation && dup.designation) primary.designation = dup.designation;
    if (!primary.industry && dup.industry) primary.industry = dup.industry;
    if (!primary.city && dup.city) primary.city = dup.city;
    if (!primary.country && dup.country) primary.country = dup.country;
    // Never allow merge to override OPTED_OUT suppression
    if (dup.consentStatus === "OPTED_OUT") {
      primary.consentStatus = "OPTED_OUT";
    }
    primary.groups = Array.from(new Set([...(primary.groups || []), ...(dup.groups || [])]));
    primary.tags = Array.from(new Set([...(primary.tags || []), ...(dup.tags || [])]));
    primary.customFields = { ...(dup.customFields || {}), ...(primary.customFields || {}) };
    primary.leadScore = Math.max(primary.leadScore || 0, dup.leadScore || 0);
    if (Array.isArray(dup.notes) && dup.notes.length) {
      primary.notes = [...(primary.notes || []), ...dup.notes].slice(-200);
    }

    await CampaignLog.updateMany(
      { companyId: req.companyId, recipientId: dup._id },
      { $set: { recipientId: primary._id } }
    ).catch(() => {});

    dup.deletedAt = now;
    await dup.save();
  }

  await primary.save();
  return res.json({
    success: true,
    data: { mergedCount: duplicates.length, contact: publicContact(primary) },
  });
}

async function getContactTimeline(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId, { includeTrashed: true });
  const [consentEvents, logs] = await Promise.all([
    ConsentHistory.find({
      companyId: req.companyId,
      $or: [
        { contactId: contact._id },
        ...(contact.email ? [{ email: contact.email.toLowerCase() }] : []),
        ...(contact.phone ? [{ phone: contact.phone }] : []),
      ],
    }).sort({ recordedAt: -1 }).limit(50).lean(),
    CampaignLog.find({
      companyId: req.companyId,
      $or: [
        { recipientId: contact._id },
        ...(contact.email ? [{ recipientEmail: contact.email.toLowerCase() }] : []),
        ...(contact.phone ? [{ recipientPhone: contact.phone }] : []),
      ],
    }).select("campaignId channel status openCount clickCount dispatchedAt firstOpenedAt lastOpenedAt imapSyncMeta").sort({ createdAt: -1 }).limit(50).lean(),
  ]);

  const timeline = [
    ...consentEvents.map((e) => ({
      type: "CONSENT",
      title: `${e.action} (${e.channel})`,
      detail: e.source || e.notes || "",
      timestamp: e.recordedAt || e.createdAt,
    })),
    ...(contact.notes || []).map((n) => ({
      type: "NOTE",
      title: `Note by ${n.authorName || "Team"}`,
      detail: n.text,
      timestamp: n.createdAt,
    })),
    ...logs.map((l) => ({
      type: "CAMPAIGN",
      title: `${String(l.channel || "email").toUpperCase()} Campaign • ${l.status}`,
      detail: `Opens: ${l.openCount || 0} • Clicks: ${l.clickCount || 0}`,
      timestamp: l.lastOpenedAt || l.dispatchedAt || l.createdAt,
    })),
  ].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  return res.json({ success: true, data: { timeline } });
}

async function listGroupCampaigns(req, res) {
  const rawGroup = String(req.query.group || "").trim();
  const contactId = String(req.query.contactId || "").trim();
  if (!rawGroup) {
    return res.json({ success: true, data: { campaigns: [] } });
  }

  const orGroupConds = [{ name: rawGroup }, { name: new RegExp(`^${rawGroup.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }];
  if (mongoose.isValidObjectId(rawGroup)) {
    orGroupConds.push({ _id: rawGroup });
  }
  const groupDocs = await ContactGroup.find({ companyId: req.companyId, $or: orGroupConds }).select("_id name").lean();
  const candidateIds = new Set([rawGroup]);
  for (const g of groupDocs) {
    if (g._id) candidateIds.add(String(g._id));
    if (g.name) candidateIds.add(g.name);
  }

  const campaigns = await Campaign.find({
    companyId: req.companyId,
    status: { $nin: ["CANCELLED"] },
    "audienceFilter.source": "CONTACT_GROUP",
    "audienceFilter.groupId": { $in: Array.from(candidateIds) },
  })
    .select("campaignName channel status scheduledAt completedAt createdAt emailConfig.templateName emailConfig.subject whatsappConfig.templateName metrics.totalRecipients metrics.successCount")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  let deliveredMap = new Map();
  if (contactId && mongoose.isValidObjectId(contactId) && campaigns.length) {
    const existingLogs = await CampaignLog.find({
      companyId: req.companyId,
      campaignId: { $in: campaigns.map((c) => c._id) },
      recipientId: contactId,
    })
      .select("campaignId status dispatchedAt")
      .lean();
    for (const l of existingLogs) {
      deliveredMap.set(String(l.campaignId), { status: l.status, dispatchedAt: l.dispatchedAt });
    }
  }

  const statusRank = {
    SCHEDULED: 1,
    PENDING: 2,
    QUEUED: 2,
    PROCESSING: 3,
    COMPLETED: 4,
    PARTIALLY_COMPLETED: 5,
    PAUSED: 6,
    DRAFT: 7,
    PENDING_APPROVAL: 8,
    FAILED: 9,
  };

  const formatted = campaigns
    .map((c) => {
      const existing = deliveredMap.get(String(c._id));
      return {
        _id: String(c._id),
        campaignName: c.campaignName,
        channel: c.channel,
        status: c.status,
        scheduledAt: c.scheduledAt,
        completedAt: c.completedAt,
        createdAt: c.createdAt,
        templateName: c.emailConfig?.templateName || c.whatsappConfig?.templateName || "",
        subject: c.emailConfig?.subject || "",
        totalRecipients: c.metrics?.totalRecipients || 0,
        successCount: c.metrics?.successCount || 0,
        alreadyDelivered: Boolean(existing && ["SENT", "OPENED", "CLICKED", "PENDING"].includes(existing.status)),
        existingLogStatus: existing?.status || null,
      };
    })
    .sort((a, b) => (statusRank[a.status] || 99) - (statusRank[b.status] || 99));

  return res.json({ success: true, data: { campaigns: formatted } });
}

async function attachContactToCampaignsHelper({
  companyId,
  userId = null,
  triggeredByName = "",
  contact = null,
  contacts = null,
  attachments = [],
}) {
  const contactList = Array.isArray(contacts) && contacts.length ? contacts : (contact ? [contact] : []);
  if (!contactList.length || !Array.isArray(attachments) || !attachments.length) return [];

  const results = [];

  for (const item of attachments.slice(0, 25)) {
    const campaignId = String(item?.campaignId || "").trim();
    const rawAction = String(item?.action || "JOIN_SCHEDULE").trim().toUpperCase();
    if (!campaignId || !mongoose.isValidObjectId(campaignId)) continue;

    const campaign = await Campaign.findOne({ _id: campaignId, companyId });
    if (!campaign || campaign.status === "CANCELLED") {
      results.push({ campaignId, status: "SKIPPED_NOT_FOUND", message: "Campaign not found or cancelled." });
      continue;
    }

    const targetGroupId = campaign.audienceFilter?.groupId;
    const eligibleRecipients = [];
    let skippedCount = 0;
    let firstSkipReason = "";

    for (const cDoc of contactList) {
      const cleanEmail = String(cDoc.email || "").trim().toLowerCase();
      const cleanPhone = String(cDoc.phone || "").trim();
      const suppressionRes = await isRecipientSuppressed(companyId, { email: cleanEmail, phone: cleanPhone }).catch(() => ({ suppressed: false }));
      if (cDoc.consentStatus === "OPTED_OUT" || Boolean(suppressionRes?.suppressed)) {
        skippedCount++;
        if (!firstSkipReason) firstSkipReason = "Contact is unsubscribed or suppressed.";
        continue;
      }
      if (campaign.channel === "email" && !cleanEmail) {
        skippedCount++;
        if (!firstSkipReason) firstSkipReason = "Contact has no email address for this Email campaign.";
        continue;
      }
      if (campaign.channel === "whatsapp" && !cleanPhone) {
        skippedCount++;
        if (!firstSkipReason) firstSkipReason = "Contact has no phone number for this WhatsApp campaign.";
        continue;
      }

      const logOr = [{ recipientId: cDoc._id }];
      if (cleanEmail) logOr.push({ recipientEmail: cleanEmail });
      if (cleanPhone) logOr.push({ recipientPhone: cleanPhone });
      const existingLog = await CampaignLog.findOne({
        campaignId: campaign._id,
        $or: logOr,
        status: { $in: ["SENT", "OPENED", "CLICKED", "PENDING"] },
      })
        .select("status")
        .lean();
      if (existingLog) {
        skippedCount++;
        if (!firstSkipReason) firstSkipReason = `Already has status ${existingLog.status} in this campaign.`;
        continue;
      }

      if (targetGroupId && !cDoc.groups?.includes(targetGroupId)) {
        cDoc.groups = [...(cDoc.groups || []), targetGroupId];
        await cDoc.save();
      }

      eligibleRecipients.push({
        recipientId: cDoc._id,
        contactId: cDoc._id,
        name: cDoc.name,
        email: cleanEmail,
        phone: cleanPhone,
        timezone: cDoc.timezone || "",
        customFields: cDoc.customFields || {},
      });
    }

    if (!eligibleRecipients.length) {
      results.push({
        campaignId,
        campaignName: campaign.campaignName,
        status: "SKIPPED",
        skippedCount,
        message: firstSkipReason || "No eligible contacts selected for this campaign.",
      });
      continue;
    }

    if (["DRAFT", "PENDING_APPROVAL"].includes(campaign.status) || rawAction === "INCLUDE_IN_AUDIENCE") {
      results.push({
        campaignId,
        campaignName: campaign.campaignName,
        action: "INCLUDE_IN_AUDIENCE",
        status: "INCLUDED",
        addedCount: eligibleRecipients.length,
        skippedCount,
        message: `Included ${eligibleRecipients.length} contact(s) in campaign group audience for launch.`,
      });
      continue;
    }

    let action = rawAction;
    if (!["JOIN_SCHEDULE", "SEND_NOW", "SCHEDULE"].includes(action)) {
      action = ["COMPLETED", "PARTIALLY_COMPLETED", "FAILED"].includes(campaign.status) ? "SEND_NOW" : "JOIN_SCHEDULE";
    }

    let scheduledFor = new Date();
    let batchStatus = "PENDING";
    let triggerType = "NEW_CONTACT_SEND_NOW";

    if (action === "SCHEDULE") {
      const parsedWhen = item?.scheduledAt ? new Date(item.scheduledAt) : null;
      if (!parsedWhen || Number.isNaN(parsedWhen.getTime()) || parsedWhen.getTime() <= Date.now()) {
        results.push({
          campaignId,
          campaignName: campaign.campaignName,
          action: "SCHEDULE",
          status: "SKIPPED_INVALID_DATE",
          message: "Scheduled date/time must be in the future.",
        });
        continue;
      }
      if (["COMPLETED", "PARTIALLY_COMPLETED", "FAILED", "PAUSED"].includes(campaign.status)) {
        assertCampaignTransition(campaign.status, "SCHEDULED");
        campaign.status = "SCHEDULED";
        if (!campaign.scheduledAt || parsedWhen < campaign.scheduledAt) {
          campaign.scheduledAt = parsedWhen;
        }
      }
      scheduledFor = parsedWhen;
      batchStatus = "SCHEDULED";
      triggerType = "NEW_CONTACT_SCHEDULE";
    } else if (action === "SEND_NOW") {
      if (["COMPLETED", "PARTIALLY_COMPLETED", "FAILED", "PAUSED"].includes(campaign.status)) {
        assertCampaignTransition(campaign.status, "PENDING");
        campaign.status = "PENDING";
      }
      scheduledFor = new Date();
      batchStatus = "PENDING";
      triggerType = "NEW_CONTACT_SEND_NOW";
    } else {
      // JOIN_SCHEDULE
      scheduledFor = campaign.status === "SCHEDULED" ? (campaign.scheduledAt || new Date()) : new Date();
      batchStatus = campaign.status === "SCHEDULED" ? "SCHEDULED" : "PENDING";
      if (campaign.status === "PAUSED") {
        assertCampaignTransition("PAUSED", "SCHEDULED");
        campaign.status = "SCHEDULED";
      }
      triggerType = "NEW_CONTACT_JOIN_SCHEDULE";
    }

    const maxBatchDoc = await CampaignBatch.findOne({ campaignId: campaign._id }).sort({ batchNumber: -1 }).select("batchNumber").lean();
    let nextBatchNumber = (maxBatchDoc?.batchNumber || 0) + 1;
    if (!Array.isArray(campaign.scheduleHistory)) campaign.scheduleHistory = [];
    if (campaign.scheduleHistory.length === 0) {
      campaign.scheduleHistory.push({
        runNumber: 1,
        runKey: "r1",
        triggerType: "INITIAL_LAUNCH",
        runLabel: "Initial Launch",
        recipientMode: "ALL",
        templateName: campaign.emailConfig?.templateName || campaign.whatsappConfig?.templateName || "",
        subject: campaign.emailConfig?.subject || "",
        recipientCount: campaign.metrics?.totalRecipients || 0,
        scheduledFor: campaign.scheduledAt || campaign.createdAt,
        executedAt: campaign.startedAt || campaign.createdAt,
        triggeredBy: campaign.createdBy || null,
        notes: "Original campaign run",
        createdAt: campaign.createdAt,
      });
    }

    const runNumber = campaign.scheduleHistory.length + 1;
    const uniqueRunKey = `r${campaign.runVersion || 1}-attach-${runNumber}-${Date.now()}`;
    const countLabel = eligibleRecipients.length === 1
      ? (eligibleRecipients[0].name || eligibleRecipients[0].phone || eligibleRecipients[0].email)
      : `${eligibleRecipients.length} New Contacts`;
    const actionLabel = action === "SCHEDULE"
      ? `Scheduled (${countLabel})`
      : action === "SEND_NOW"
        ? `Direct Send (${countLabel})`
        : `Joined Schedule (${countLabel})`;
    const runLabel = `Run #${runNumber} • ${actionLabel}`;
    const resolvedTmpl = campaign.emailConfig?.templateName || campaign.whatsappConfig?.templateName || "";
    const resolvedSubj = campaign.emailConfig?.subject || "";

    const batchDocs = [];
    for (let idx = 0; idx < eligibleRecipients.length; idx += 50) {
      batchDocs.push({
        campaignId: campaign._id,
        companyId,
        batchNumber: nextBatchNumber++,
        runKey: uniqueRunKey,
        triggerType,
        runLabel,
        triggeredByName,
        templateName: resolvedTmpl,
        subjectSnapshot: resolvedSubj,
        recipients: eligibleRecipients.slice(idx, idx + 50),
        status: batchStatus,
        scheduledFor,
      });
    }
    await CampaignBatch.insertMany(batchDocs, { ordered: false });

    campaign.scheduleHistory.push({
      runNumber,
      runKey: uniqueRunKey,
      triggerType,
      runLabel,
      recipientMode: "NEW_ONLY",
      templateName: resolvedTmpl,
      subject: resolvedSubj,
      recipientCount: eligibleRecipients.length,
      scheduledFor,
      executedAt: batchStatus === "PENDING" ? new Date() : null,
      triggeredBy: userId || campaign.createdBy || null,
      triggeredByName,
      notes: eligibleRecipients.slice(0, 5).map((r) => r.phone || r.email || r.name).join(", ")
        + (eligibleRecipients.length > 5 ? ` (+${eligibleRecipients.length - 5} more)` : ""),
      createdAt: new Date(),
    });

    campaign.metrics.totalRecipients = (campaign.metrics?.totalRecipients || 0) + eligibleRecipients.length;
    await campaign.save();

    results.push({
      campaignId,
      campaignName: campaign.campaignName,
      runKey: uniqueRunKey,
      runNumber,
      action,
      status: action === "SCHEDULE" ? "SCHEDULED" : (batchStatus === "SCHEDULED" ? "JOINED_SCHEDULE" : "QUEUED_NOW"),
      addedCount: eligibleRecipients.length,
      skippedCount,
      scheduledFor,
      recipients: eligibleRecipients.map((r) => ({ name: r.name, phone: r.phone, email: r.email })),
      message: action === "SCHEDULE"
        ? `${eligibleRecipients.length} contact(s) scheduled for ${scheduledFor.toLocaleString()}.`
        : action === "SEND_NOW"
          ? `${eligibleRecipients.length} contact(s) queued for immediate delivery.`
          : batchStatus === "SCHEDULED"
            ? `${eligibleRecipients.length} contact(s) joined schedule (${scheduledFor.toLocaleString()}).`
            : `${eligibleRecipients.length} contact(s) joined active campaign run.`,
    });
  }

  return results;
}

async function attachCampaigns(req, res) {
  const contact = await findAccessibleContact(req, req.params.contactId);
  const attachments = Array.isArray(req.body?.campaignAttachments) ? req.body.campaignAttachments : [];
  if (!attachments.length) {
    throw new AppError(400, "Select at least one campaign to attach.");
  }
  const results = await attachContactToCampaignsHelper({
    companyId: req.companyId,
    userId: req.user._id,
    triggeredByName: req.user?.name || req.user?.email || "",
    contact,
    attachments,
  });
  return res.json({ success: true, data: { contact: publicContact(contact), attachedCampaignResults: results } });
}

async function bulkAttachCampaigns(req, res) {
  const contactIds = Array.isArray(req.body?.contactIds) ? req.body.contactIds.filter((id) => mongoose.isValidObjectId(id)) : [];
  const attachments = Array.isArray(req.body?.campaignAttachments) ? req.body.campaignAttachments : [];
  if (!contactIds.length) throw new AppError(400, "Select at least one contact.");
  if (!attachments.length) throw new AppError(400, "Select at least one campaign to attach.");

  const contacts = await Contact.find({
    _id: { $in: contactIds.slice(0, 500) },
    companyId: req.companyId,
    deletedAt: null,
  });
  if (!contacts.length) throw new AppError(404, "No matching active contacts found.");

  const results = await attachContactToCampaignsHelper({
    companyId: req.companyId,
    userId: req.user._id,
    triggeredByName: req.user?.name || req.user?.email || "",
    contacts,
    attachments,
  });
  return res.json({
    success: true,
    data: {
      selectedContactsCount: contacts.length,
      attachedCampaignResults: results,
    },
  });
}

module.exports = {
  addContactNote,
  agents,
  assign,
  attachCampaigns,
  bulkAttachCampaigns,
  bulkAssignGroup,
  bulkDelete,
  bulkRestore,
  bulkTagContacts,
  checkDuplicates,
  create,
  createCustomField,
  createGroup,
  createTag,
  deleteCustomField,
  deleteGroup,
  downloadImportErrorCsv,
  getContactTimeline,
  getCustomFieldKeys,
  getEngagementProfile,
  groups,
  importContacts,
  importXlsx,
  importXlsxBatch,
  inspectXlsx,
  list,
  listGroupCampaigns,
  listImportHistory,
  mergeContacts,
  messages,
  normalizePhone,
  remove,
  restore,
  seedDemoContacts,
  sendTemplate,
  syncContactsToWacm,
  tags,
  templateDetails,
  templates,
  update,
  validateContactInput,
  verify,
  whatsappReachability,
};
