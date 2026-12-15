const mongoose = require("mongoose");
const Contact = require("../models/Contact");
const ContactGroup = require("../models/ContactGroup");
const Lead = require("../models/Lead");
const AudienceSegment = require("../models/AudienceSegment");
const { buildSegmentMongoFilter, resolveSegmentContacts } = require("./segmentationService");
const { filterSuppressedRecipients } = require("./suppressionService");

async function finalizeAudience(companyId, recipients = [], exclusions = {}) {
  if (!recipients.length) return [];
  let filtered = recipients;

  const exEmails = new Set(
    (Array.isArray(exclusions?.emails) ? exclusions.emails : [])
      .map((e) => String(e || "").trim().toLowerCase())
      .filter(Boolean)
  );
  const exGroups = new Set(
    (Array.isArray(exclusions?.groupIds) ? exclusions.groupIds : [])
      .map((g) => String(g || "").trim().toLowerCase())
      .filter(Boolean)
  );

  // Resolve excluded segment contact IDs/emails if configured
  const exSegIds = Array.isArray(exclusions?.segmentIds) ? exclusions.segmentIds.filter(Boolean) : [];
  if (exSegIds.length) {
    for (const segId of exSegIds) {
      const excludedContacts = await resolveSegmentContacts(companyId, segId).catch(() => []);
      for (const c of excludedContacts) {
        if (c.email) exEmails.add(String(c.email).trim().toLowerCase());
      }
    }
  }

  if (exEmails.size || exGroups.size) {
    filtered = filtered.filter((r) => {
      if (r.email && exEmails.has(String(r.email).trim().toLowerCase())) return false;
      if (exGroups.size && Array.isArray(r.groups)) {
        const hasExGroup = r.groups.some((g) => exGroups.has(String(g).trim().toLowerCase()));
        if (hasExGroup) return false;
      }
      return true;
    });
  }

  const { eligible } = await filterSuppressedRecipients(companyId, filtered);
  return eligible;
}

/**
 * Resolves recipients dynamically based on filter and channel.
 * Ensures deduplication and channel validity.
 */
async function resolveAudience(companyId, filter = {}, channel = "email") {
  const source = filter.source || "ALL_CONTACTS";

  // 1. Manual Recipient List
  if (source === "MANUAL") {
    let list = Array.isArray(filter.manualList) ? filter.manualList : [];
    if (!list.length && typeof filter.manualText === "string" && filter.manualText.trim()) {
      const lines = filter.manualText.split(/\r?\n/).filter((l) => l.trim());
      list = lines.map((line) => {
        const parts = line.split(",").map((p) => p.trim());
        if (parts.length === 1) {
          const val = parts[0];
          return val.includes("@")
            ? { name: "Customer", email: val, phone: "" }
            : { name: "Customer", email: "", phone: val };
        }
        return {
          name: parts[0] || "Customer",
          email: parts[1] || "",
          phone: parts[2] || "",
        };
      });
    }

    const validRecipients = [];
    const seen = new Set();

    for (const item of list) {
      let rawEmail = "";
      let rawPhone = "";
      let rawName = "Customer";

      if (typeof item === "string") {
        const trimmed = item.trim();
        if (trimmed.includes("@")) {
          rawEmail = trimmed;
        } else {
          rawPhone = trimmed;
        }
      } else if (item && typeof item === "object") {
        if (item.email && typeof item.email === "string" && item.email.includes("@")) {
          rawEmail = item.email.trim();
        } else if (item.name && typeof item.name === "string" && item.name.includes("@")) {
          // If email was put in the name field
          rawEmail = item.name.trim();
        }

        if (item.phone && typeof item.phone === "string") {
          rawPhone = item.phone.trim();
        } else if (item.name && typeof item.name === "string" && /^\+?\d{7,15}$/.test(item.name.trim())) {
          rawPhone = item.name.trim();
        }

        if (item.name && typeof item.name === "string" && !item.name.includes("@")) {
          rawName = item.name.trim();
        } else if (rawEmail) {
          rawName = rawEmail.split("@")[0];
        }
      }

      let email = rawEmail.toLowerCase();
      let phone = rawPhone.replace(/[()\-\s]/g, "");
      const name = rawName;

      // Smart Indian 10-digit / international phone normalization
      if (phone) {
        const digits = phone.replace(/\D/g, "");
        if (digits.length === 10 && !phone.startsWith("+") && !phone.startsWith("00")) {
          phone = `+91${digits}`;
        } else if (digits.length >= 11 && digits.startsWith("91") && !phone.startsWith("+")) {
          phone = `+${digits}`;
        } else if (!phone.startsWith("+") && !phone.startsWith("00") && digits.length >= 7) {
          phone = `+${digits}`;
        }
      }

      let key = null;
      if (channel === "email" && email.includes("@")) {
        key = `email:${email}`;
      } else if (channel === "whatsapp" && /^\+?\d{7,15}$/.test(phone)) {
        key = `phone:${phone}`;
      } else if (channel === "both" && (email.includes("@") || /^\+?\d{7,15}$/.test(phone))) {
        key = `both:${email || phone}`;
      }

      if (key && !seen.has(key)) {
        seen.add(key);
        validRecipients.push({
          recipientId: null,
          name,
          email,
          phone,
          customFields: {},
        });
      }
    }
    return finalizeAudience(companyId, validRecipients, filter.exclusions);
  }

  // 2. CRM Leads Source
  if (source === "LEADS") {
    const leadQuery = { companyId, archivedAt: null };
    if (filter.leadStage) {
      leadQuery.stage = String(filter.leadStage).toUpperCase();
    }
    const leads = await Lead.find(leadQuery).select("contactId stage").lean();
    const contactIds = [...new Set(leads.map((l) => String(l.contactId)))];

    if (!contactIds.length) return [];

    const contactQuery = {
      _id: { $in: contactIds },
      companyId,
      deletedAt: null,
    };
    if (filter.consentRequired) {
      contactQuery.consentStatus = "OPTED_IN";
    }
    applyChannelFilters(contactQuery, channel);

    const companyGroups = await ContactGroup.find({ companyId }).select("_id name").lean();
    const deduped = await streamDeduplicateContacts(contactQuery, channel, companyGroups);
    return finalizeAudience(companyId, deduped, filter.exclusions);
  }

  // 2B. Dynamic Segment Source
  if (source === "DYNAMIC_SEGMENT" && filter.segmentId) {
    const segment = await AudienceSegment.findOne({ _id: filter.segmentId, companyId }).lean();
    if (!segment) return [];
    const segQuery = buildSegmentMongoFilter(companyId, segment);
    if (filter.consentRequired !== false) {
      segQuery.consentStatus = "OPTED_IN";
    }
    applyChannelFilters(segQuery, channel);
    const companyGroups = await ContactGroup.find({ companyId }).select("_id name").lean();
    const deduped = await streamDeduplicateContacts(segQuery, channel, companyGroups, segment.name);
    return finalizeAudience(companyId, deduped, filter.exclusions);
  }

  // 2C. Selected Individual Contacts (No Group Required)
  if (source === "SELECTED_CONTACTS") {
    const rawIds = Array.isArray(filter.contactIds)
      ? filter.contactIds
      : typeof filter.contactIds === "string"
        ? filter.contactIds.split(",").map((s) => s.trim())
        : [];
    const validIds = [...new Set(rawIds.filter((id) => mongoose.isValidObjectId(id)))];
    if (!validIds.length) return [];

    const selectedQuery = {
      _id: { $in: validIds },
      companyId,
      deletedAt: null,
    };
    if (filter.consentRequired) {
      selectedQuery.consentStatus = "OPTED_IN";
    }
    applyChannelFilters(selectedQuery, channel);
    const companyGroups = await ContactGroup.find({ companyId }).select("_id name").lean();
    const deduped = await streamDeduplicateContacts(selectedQuery, channel, companyGroups);
    return finalizeAudience(companyId, deduped, filter.exclusions);
  }

  // 3. Contact Group or All Contacts
  const contactQuery = { companyId, deletedAt: null };
  let targetGroupName = "";

  if (source === "CONTACT_GROUP" && filter.groupId) {
    const targetGroupKeys = [filter.groupId];
    if (mongoose.Types.ObjectId.isValid(filter.groupId)) {
      const foundGroup = await ContactGroup.findById(filter.groupId).lean();
      if (foundGroup) {
        targetGroupKeys.push(foundGroup.name);
        targetGroupName = foundGroup.name;
      }
    } else {
      const foundGroup = await ContactGroup.findOne({ companyId, name: filter.groupId }).lean();
      if (foundGroup) {
        targetGroupKeys.push(String(foundGroup._id));
        targetGroupName = foundGroup.name;
      } else {
        targetGroupName = String(filter.groupId).trim();
      }
    }
    contactQuery.groups = { $in: targetGroupKeys };
  }

  if (filter.consentRequired) {
    contactQuery.consentStatus = "OPTED_IN";
  }

  applyChannelFilters(contactQuery, channel);

  const companyGroups = await ContactGroup.find({ companyId }).select("_id name").lean();
  const deduped = await streamDeduplicateContacts(contactQuery, channel, companyGroups, targetGroupName);
  return finalizeAudience(companyId, deduped, filter.exclusions);
}

/**
 * Counts audience size using fast DB countDocuments where possible without retaining full arrays in memory
 */
async function countAudience(companyId, filter = {}, channel = "email") {
  const source = filter.source || "ALL_CONTACTS";
  if (source === "MANUAL" || (filter.exclusions && ((filter.exclusions.emails || []).length || (filter.exclusions.groupIds || []).length || (filter.exclusions.segmentIds || []).length))) {
    const list = await resolveAudience(companyId, filter, channel);
    return list.length;
  }

  let countQuery = null;
  if (source === "ALL_CONTACTS") {
    countQuery = { companyId, deletedAt: null };
  } else if (source === "CONTACT_GROUP" && filter.groupId) {
    const targetGroupKeys = [filter.groupId];
    if (mongoose.Types.ObjectId.isValid(filter.groupId)) {
      const fg = await ContactGroup.findById(filter.groupId).select("name").lean();
      if (fg) targetGroupKeys.push(fg.name);
    } else {
      const fg = await ContactGroup.findOne({ companyId, name: filter.groupId }).select("_id").lean();
      if (fg) targetGroupKeys.push(String(fg._id));
    }
    countQuery = { companyId, deletedAt: null, groups: { $in: targetGroupKeys } };
  } else if (source === "DYNAMIC_SEGMENT" && filter.segmentId) {
    const segment = await AudienceSegment.findOne({ _id: filter.segmentId, companyId }).lean();
    if (!segment) return 0;
    countQuery = buildSegmentMongoFilter(companyId, segment);
  } else if (source === "SELECTED_CONTACTS") {
    const rawIds = Array.isArray(filter.contactIds)
      ? filter.contactIds
      : typeof filter.contactIds === "string"
        ? filter.contactIds.split(",").map((s) => s.trim())
        : [];
    const validIds = [...new Set(rawIds.filter((id) => mongoose.isValidObjectId(id)))];
    if (!validIds.length) return 0;
    countQuery = { _id: { $in: validIds }, companyId, deletedAt: null };
  }

  if (!countQuery) {
    const list = await resolveAudience(companyId, filter, channel);
    return list.length;
  }

  if (filter.consentRequired !== false && !["ALL_CONTACTS", "CONTACT_GROUP", "SELECTED_CONTACTS"].includes(source)) {
    countQuery.consentStatus = "OPTED_IN";
  } else if (["ALL_CONTACTS", "CONTACT_GROUP", "SELECTED_CONTACTS"].includes(source) && filter.consentRequired) {
    countQuery.consentStatus = "OPTED_IN";
  }
  applyChannelFilters(countQuery, channel);
  return Contact.countDocuments(countQuery);
}

function applyChannelFilters(query, channel) {
  if (channel === "email") {
    query.email = { $exists: true, $ne: "", $regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ };
  } else if (channel === "whatsapp") {
    query.phone = { $exists: true, $ne: "", $regex: /^\+?\d{7,15}$/ };
  } else if (channel === "both") {
    const channelOr = [
      { email: { $exists: true, $ne: "", $regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ } },
      { phone: { $exists: true, $ne: "", $regex: /^\+?\d{7,15}$/ } },
    ];
    if (query.$or) {
      query.$and = [...(query.$and || []), { $or: query.$or }, { $or: channelOr }];
      delete query.$or;
    } else {
      query.$or = channelOr;
    }
  }
}

function resolveRecipientGroups(rawGroups = [], companyGroups = [], preferredGroup = "") {
  const groupNameById = new Map(companyGroups.map((g) => [String(g._id), g.name]));
  const normalized = [];

  if (preferredGroup) {
    normalized.push(preferredGroup);
  }
  for (const g of rawGroups) {
    if (!g || typeof g !== "string") continue;
    const mapped = groupNameById.get(g.trim()) || g.trim();
    if (mapped && !normalized.includes(mapped)) {
      normalized.push(mapped);
    }
  }
  return normalized;
}

const EMPTY_GROUPS = Object.freeze([]);
const EMPTY_CUSTOM = Object.freeze({});

async function streamDeduplicateContacts(query, channel, companyGroups = [], preferredGroup = "") {
  const seen = new Set();
  const deduped = [];
  const groupNameById = new Map(companyGroups.map((g) => [String(g._id), g.name]));
  const cursor = Contact.find(query)
    .select("_id name email phone timezone groups customFields")
    .lean()
    .cursor({ batchSize: 1000 });

  for await (const c of cursor) {
    const email = (c.email || "").trim().toLowerCase();
    const phone = (c.phone || "").trim();
    const key = channel === "email" ? `e:${email}` : channel === "whatsapp" ? `p:${phone}` : `b:${email || phone}`;

    if (key && !seen.has(key)) {
      seen.add(key);
      const mappedGroups = (!c.groups?.length && !preferredGroup)
        ? EMPTY_GROUPS
        : resolveRecipientGroupsWithMap(c.groups || [], groupNameById, preferredGroup);
      const cf = c.customFields && typeof c.customFields === "object"
        ? (c.customFields instanceof Map ? Object.fromEntries(c.customFields) : c.customFields)
        : null;
      const hasCf = cf && Object.keys(cf).length > 0;
      deduped.push({
        recipientId: c._id,
        name: c.name || "Customer",
        email,
        phone,
        timezone: c.timezone || "",
        groups: mappedGroups,
        customFields: hasCf ? cf : EMPTY_CUSTOM,
      });
    }
  }
  return deduped;
}

function resolveRecipientGroupsWithMap(rawGroups = [], groupNameById, preferredGroup = "") {
  if ((!rawGroups || !rawGroups.length) && !preferredGroup) return [];
  const normalized = [];
  if (preferredGroup) normalized.push(preferredGroup);
  for (const g of rawGroups) {
    if (!g || typeof g !== "string") continue;
    const mapped = groupNameById.get(g.trim()) || g.trim();
    if (mapped && !normalized.includes(mapped)) normalized.push(mapped);
  }
  return normalized;
}

function deduplicateContacts(contacts, channel, companyGroups = [], preferredGroup = "") {
  const seen = new Set();
  const deduped = [];
  const groupNameById = new Map(companyGroups.map((g) => [String(g._id), g.name]));

  for (const c of contacts) {
    const email = (c.email || "").trim().toLowerCase();
    const phone = (c.phone || "").trim();
    const key = channel === "email" ? `e:${email}` : channel === "whatsapp" ? `p:${phone}` : `b:${email || phone}`;

    if (key && !seen.has(key)) {
      seen.add(key);
      deduped.push({
        recipientId: c._id,
        name: c.name || "Customer",
        email,
        phone,
        timezone: c.timezone || "",
        groups: resolveRecipientGroupsWithMap(c.groups || [], groupNameById, preferredGroup),
        customFields: c.customFields instanceof Map ? Object.fromEntries(c.customFields) : c.customFields || {},
      });
    }
  }

  return deduped;
}

module.exports = {
  resolveAudience,
  countAudience,
};
