const mongoose = require("mongoose");
const Contact = require("../models/Contact");
const ContactGroup = require("../models/ContactGroup");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");

/**
 * Resolves a raw group identifier (ObjectId or name) to its canonical ContactGroup document.
 */
function findCanonicalGroup(groupList, rawGroup) {
  if (!rawGroup || typeof rawGroup !== "string") return null;
  const trimmed = rawGroup.trim();
  if (!trimmed) return null;

  if (mongoose.Types.ObjectId.isValid(trimmed)) {
    const byId = groupList.find((g) => String(g._id) === trimmed);
    if (byId) return byId;
  }
  const lower = trimmed.toLowerCase();
  return groupList.find((g) => String(g.name || "").trim().toLowerCase() === lower) || null;
}

/**
 * Resolves and validates which Contact Group an inbound chatbot conversation originated from.
 * Checks:
 * 1. Explicit requestedGroup (from URL ?group=... or API payload)
 * 2. CampaignLog via trackingToken (if campaign targeted a CONTACT_GROUP)
 * 3. Matched Contact's existing groups in CRM (via email or phone)
 *
 * Ensures invalid/spoofed group names are flagged rather than silently polluting Contact.groups.
 */
async function validateAndResolveConversationGroup({
  companyId,
  requestedGroup = "",
  contact = null,
  email = "",
  phone = "",
  trackingToken = "",
} = {}) {
  if (!companyId) {
    return {
      sourceGroup: requestedGroup ? String(requestedGroup).trim() : "Inbound Chatbot Leads",
      isValid: false,
      status: "MISSING_COMPANY",
      message: "Company workspace could not be identified.",
      contactMatched: false,
      contactGroups: [],
      campaignGroup: "",
    };
  }

  const companyGroups = await ContactGroup.find({ companyId }).select("_id name color").lean();

  // 1. Resolve contact if not provided
  let resolvedContact = contact;
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanPhone = typeof phone === "string" ? phone.trim() : "";

  if (!resolvedContact && cleanPhone) {
    resolvedContact = await Contact.findOne({ companyId, phone: cleanPhone, deletedAt: null });
  }
  if (!resolvedContact && cleanEmail) {
    resolvedContact = await Contact.findOne({ companyId, email: cleanEmail, deletedAt: null });
  }

  // Normalize contact's saved groups into readable names + track which are verified ContactGroups
  const rawContactGroups = Array.isArray(resolvedContact?.groups) ? resolvedContact.groups : [];
  const normalizedContactGroups = [];
  const verifiedContactGroupNames = [];

  for (const gVal of rawContactGroups) {
    if (!gVal || typeof gVal !== "string") continue;
    const canonical = findCanonicalGroup(companyGroups, gVal);
    if (canonical) {
      if (!normalizedContactGroups.includes(canonical.name)) normalizedContactGroups.push(canonical.name);
      if (!verifiedContactGroupNames.includes(canonical.name)) verifiedContactGroupNames.push(canonical.name);
    } else {
      const trimmed = gVal.trim();
      if (trimmed && !normalizedContactGroups.includes(trimmed)) normalizedContactGroups.push(trimmed);
    }
  }

  // 2. Check campaign tracking token -> audienceFilter.groupId
  let campaignGroup = "";
  if (trackingToken && typeof trackingToken === "string" && trackingToken.trim()) {
    const log = await CampaignLog.findOne({ trackingToken: trackingToken.trim() })
      .select("campaignId")
      .lean();
    if (log?.campaignId) {
      const campaign = await Campaign.findById(log.campaignId).select("audienceFilter").lean();
      if (campaign?.audienceFilter?.source === "CONTACT_GROUP" && campaign.audienceFilter.groupId) {
        const canonicalCampaignGrp = findCanonicalGroup(companyGroups, campaign.audienceFilter.groupId);
        campaignGroup = canonicalCampaignGrp ? canonicalCampaignGrp.name : String(campaign.audienceFilter.groupId).trim();
      }
    }
  }

  // 3. Validate requestedGroup (from URL or body)
  const trimmedReqGroup = typeof requestedGroup === "string" ? requestedGroup.trim() : "";
  const canonicalRequested = trimmedReqGroup ? findCanonicalGroup(companyGroups, trimmedReqGroup) : null;
  const canonicalCampaign = campaignGroup ? findCanonicalGroup(companyGroups, campaignGroup) : null;

  let sourceGroup = "";
  let isValid = false;
  let status = "UNASSIGNED_DIRECT_VISITOR";
  let message = "Direct visitor assigned to default Inbound Chatbot Leads.";

  if (trimmedReqGroup) {
    if (canonicalRequested) {
      sourceGroup = canonicalRequested.name;
      isValid = true;
      const isMember = normalizedContactGroups.some(
        (g) => g.toLowerCase() === canonicalRequested.name.toLowerCase()
      );
      if (resolvedContact && isMember) {
        status = "VERIFIED_GROUP_MEMBER";
        message = `Verified member of contact group "${canonicalRequested.name}".`;
      } else if (resolvedContact) {
        status = "VALID_GROUP_CONTACT_SYNCED";
        message = `Validated company group "${canonicalRequested.name}" linked to existing contact.`;
      } else {
        status = "VALID_COMPANY_GROUP";
        message = `Validated company group "${canonicalRequested.name}".`;
      }
    } else {
      // Requested group does NOT exist in company ContactGroup collection
      sourceGroup = trimmedReqGroup;
      isValid = false;
      status = "INVALID_GROUP";
      message = `Unrecognized group "${trimmedReqGroup}" does not match any active Contact Group.`;
    }
  } else if (campaignGroup) {
    if (canonicalCampaign) {
      sourceGroup = canonicalCampaign.name;
      isValid = true;
      status = "VERIFIED_CAMPAIGN_GROUP";
      message = `Resolved from campaign target group "${canonicalCampaign.name}".`;
    } else {
      sourceGroup = campaignGroup;
      isValid = false;
      status = "INVALID_CAMPAIGN_GROUP";
      message = `Campaign group "${campaignGroup}" was not found in active Contact Groups.`;
    }
  } else if (verifiedContactGroupNames.length > 0) {
    sourceGroup = verifiedContactGroupNames[0];
    isValid = true;
    status = "VERIFIED_EXISTING_GROUP";
    message = `Matched contact's existing group "${sourceGroup}".`;
  } else if (normalizedContactGroups.length > 0) {
    sourceGroup = normalizedContactGroups[0];
    isValid = true;
    status = "EXISTING_CONTACT_GROUP";
    message = `Matched contact's recorded group "${sourceGroup}".`;
  } else {
    sourceGroup = "Inbound Chatbot Leads";
    isValid = true;
    status = "NEW_INBOUND_GROUP";
    message = "Cold visitor assigned to Inbound Chatbot Leads.";
  }

  return {
    sourceGroup,
    isValid,
    status,
    message,
    contactMatched: Boolean(resolvedContact),
    contactName: resolvedContact?.name || "",
    contactGroups: normalizedContactGroups,
    campaignGroup,
    matchedGroupColor: canonicalRequested?.color || canonicalCampaign?.color || "#2563eb",
  };
}

module.exports = {
  findCanonicalGroup,
  validateAndResolveConversationGroup,
};
