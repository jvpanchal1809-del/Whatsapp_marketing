const mongoose = require("mongoose");
const Company = require("../models/Company");
const User = require("../models/User");
const Contact = require("../models/Contact");
const Lead = require("../models/Lead");
const CrmTask = require("../models/CrmTask");
const Message = require("../models/Message");
const EmailTemplate = require("../models/EmailTemplate");
const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");
const { parseDeviceFromUserAgent, recordHyperlinkClick } = require("../services/trackingService");
const { sendTransactionalEmail } = require("../services/emailService");
const { validateAndResolveConversationGroup } = require("../services/groupValidationService");
const { formatConversationPayload, forwardConversationToExternalCrm } = require("../services/crmWebhookService");
const { getPublicBaseUrl } = require("../utils/helpers");

async function recordChatbotTokenEngagement(trackingToken, req, { clickedUrl = "", templateName = "" } = {}) {
  const cleanToken = String(trackingToken || "").trim();
  if (!cleanToken) return null;

  const ua = String(req.get?.("user-agent") || "");
  if (/barracuda|mimecast|proofpoint|curl|wget|python-requests|headlesschrome|phantomjs|slurp|crawler|spider|scanner|bot\b|zohosecurity|antispam|urlscan|safelinks|mailscanner/i.test(ua)) {
    return null;
  }

  const log = await CampaignLog.findOne({ trackingToken: cleanToken });
  if (!log || log.status === "PENDING") return null;

  const now = new Date();
  const device = parseDeviceFromUserAgent(ua);
  const isFirstOpen = (log.openCount || 0) === 0;
  const isFirstClick = (log.clickCount || 0) === 0;

  if (isFirstOpen) {
    log.openCount = 1;
    log.firstOpenedAt = log.firstOpenedAt || now;
  }
  log.lastOpenedAt = now;
  log.openUserAgent = log.openUserAgent || ua.slice(0, 500);
  log.openDevice = log.openDevice || device;
  log.openIp = log.openIp || req.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || req.ip || "";

  const recentEmailClick = (log.clickedLinks || []).some((cl) => {
    const tDiff = cl.clickedAt ? now.getTime() - new Date(cl.clickedAt).getTime() : Infinity;
    return (cl.source === "email_cta" || cl.source === "whatsapp_cta") && tDiff >= 0 && tDiff <= 15000;
  });

  if (isFirstClick || (clickedUrl && !recentEmailClick)) {
    if (isFirstClick) {
      log.clickCount = (log.clickCount || 0) + 1;
    }
    if (log.status !== "DELETED") {
      log.status = "CLICKED";
    }
    if (clickedUrl && !recentEmailClick && !(log.clickedLinks || []).some((cl) => cl.url === clickedUrl && cl.source === "chatbot_open")) {
      const openLabel = `Chatbot Opened (${templateName || "Direct"})`.slice(0, 120);
      recordHyperlinkClick(log, {
        url: clickedUrl,
        label: openLabel,
        source: "chatbot_open",
        pageUrl: clickedUrl,
        device,
        clickedAt: now,
      });
    }
  } else if (log.status === "SENT") {
    log.status = "OPENED";
  }

  log.journeyEvents = log.journeyEvents || [];
  log.journeyEvents.push({
    eventType: "CHATBOT_OPEN",
    source: "chatbot_open",
    pageUrl: clickedUrl || `/chat${templateName ? `?tmpl=${encodeURIComponent(templateName)}` : ""}`,
    pageTitle: `Gyanvi Chatbot • ${templateName || "Direct"}`,
    label: `Opened Chatbot (${templateName || "Direct"})`,
    device,
    timestamp: now,
  });
  if (log.journeyEvents.length > 100) {
    log.journeyEvents = log.journeyEvents.slice(-100);
  }

  await log.save();

  const incUpdate = {};
  if (isFirstOpen) incUpdate["metrics.openCount"] = 1;
  if (isFirstClick) incUpdate["metrics.clickCount"] = 1;
  if (Object.keys(incUpdate).length > 0 && log.campaignId) {
    await Campaign.findByIdAndUpdate(log.campaignId, { $inc: incUpdate }).catch(() => {});
  }
  if (log.recipientId) {
    await Lead.updateMany(
      { companyId: log.companyId, contactId: log.recipientId },
      { lastEmailStatus: "clicked", lastEmailOpenedAt: now, $inc: { emailOpenCount: isFirstOpen ? 1 : 0 } }
    ).catch(() => {});
  }

  return log;
}

async function resolveCompanyRecord(companyId) {
  let targetCompany = null;
  if (companyId && mongoose.Types.ObjectId.isValid(companyId)) {
    targetCompany = await Company.findById(companyId).select("name email phone").lean();
  }
  if (!targetCompany) {
    targetCompany = await Company.findOne({ name: "gitakshmi" }).select("name email phone").lean() ||
                    await Company.findOne({}).select("name email phone").lean();
  }
  return targetCompany;
}

/**
 * Public Endpoint: Get Chatbot Widget Configuration + Group Validation
 */
async function getWidgetConfig(req, res) {
  try {
    const {
      companyId,
      templateName,
      group = "",
      groupId = "",
      email = "",
      phone = "",
      t = "",
      trackingToken = "",
    } = req.query;

    const targetCompany = await resolveCompanyRecord(companyId);

    let resolvedTemplate = null;
    if (templateName && targetCompany) {
      const escapedTmpl = templateName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      resolvedTemplate = await EmailTemplate.findOne({
        companyId: targetCompany._id,
        name: { $regex: new RegExp(`^${escapedTmpl}$`, "i") },
      }).select("name category subject previewText").lean();

      if (!resolvedTemplate) {
        const keywords = templateName.trim().split(/\s+/).filter((w) => w.length >= 3);
        if (keywords.length > 0) {
          const allEmailTmpls = await EmailTemplate.find({ companyId: targetCompany._id })
            .select("name category subject previewText")
            .lean();
          resolvedTemplate = allEmailTmpls.find((item) => {
            const lower = (item.name || "").toLowerCase();
            return keywords.every((kw) => lower.includes(kw.toLowerCase()));
          }) || null;
        }
      }

      if (!resolvedTemplate) {
        resolvedTemplate = await WhatsAppTemplate.findOne({
          companyId: targetCompany._id,
          name: { $regex: new RegExp(`^${escapedTmpl}$`, "i") },
        }).select("name category").lean();
      }
    }

    const activeToken = t || trackingToken || "";
    if (activeToken) {
      await recordChatbotTokenEngagement(activeToken, req, {
        clickedUrl: `/chat${templateName ? `?tmpl=${encodeURIComponent(templateName)}` : ""}`,
        templateName,
      }).catch(() => {});
    }

    const groupValidation = await validateAndResolveConversationGroup({
      companyId: targetCompany?._id,
      requestedGroup: group || groupId || "",
      email,
      phone,
      trackingToken: activeToken,
    });

    // Calculate greeting strictly using Indian Standard Time (IST - Asia/Kolkata, UTC+5:30)
    const now = new Date();
    const istHourStr = now.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false, hour: "numeric" });
    const istHour = parseInt(istHourStr, 10);

    let teaserGreeting = "Good Evening! • Gyanvi";
    if (istHour >= 4 && istHour < 12) {
      teaserGreeting = "Good Morning! • Gyanvi";
    } else if (istHour >= 12 && istHour < 17) {
      teaserGreeting = "Good Afternoon! • Gyanvi";
    }

    return res.json({
      success: true,
      data: {
        company: targetCompany ? { id: targetCompany._id, name: targetCompany.name } : null,
        bot: {
          name: "Gyanvi",
          title: "Gitakshmi AI Lead Assistant",
          greeting: teaserGreeting,
          teaserText: "Looking for Enterprise Solutions? Let's discuss your project!",
        },
        template: resolvedTemplate,
        groupValidation,
      },
    });
  } catch (err) {
    console.error("Widget config error:", err);
    return res.status(500).json({ success: false, message: "Failed to load widget config." });
  }
}

/**
 * Public Endpoint: Validate Contact Group for Inbound Chatbot Session
 */
async function validateWidgetGroup(req, res) {
  try {
    const {
      companyId,
      group = "",
      groupId = "",
      sourceGroup = "",
      email = "",
      phone = "",
      trackingToken = "",
    } = req.body || {};

    const targetCompany = await resolveCompanyRecord(companyId);
    const groupValidation = await validateAndResolveConversationGroup({
      companyId: targetCompany?._id,
      requestedGroup: group || groupId || sourceGroup || "",
      email,
      phone,
      trackingToken,
    });

    return res.json({
      success: true,
      data: { groupValidation },
    });
  } catch (err) {
    console.error("Widget group validation error:", err);
    return res.status(500).json({ success: false, message: "Failed to validate contact group." });
  }
}

/**
 * Public Endpoint: Ingest Inbound Lead from Chatbot Widget
 * Accepts user response from Email / WhatsApp button tracking click
 * Includes Browser Geolocation + Automatic Confirmation & Admin Emails
 */
async function submitChatLead(req, res) {
  try {
    const {
      name,
      email,
      phone,
      templateName = "",
      campaignId = null,
      trackingToken = "",
      group = "",
      groupId = "",
      sourceGroup: reqSourceGroup = "",
      interest = "YES", // "YES", "NO", "NEED_DETAILS", "IN_PROGRESS", or custom text
      notes = "",
      chatSessionId = "",
      companyId: reqCompanyId,
      conversation = [],
      location = null, // { latitude, longitude, city, state, country, formatted }
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: "Full name is required." });
    }
    if (!email || !email.trim()) {
      return res.status(400).json({ success: false, message: "Valid email is required." });
    }

    // 1. Resolve Company
    let targetCompany = null;
    if (reqCompanyId && mongoose.Types.ObjectId.isValid(reqCompanyId)) {
      targetCompany = await Company.findById(reqCompanyId);
    }
    if (!targetCompany) {
      targetCompany = await Company.findOne({ name: "gitakshmi" }) || await Company.findOne({});
    }
    if (!targetCompany) {
      return res.status(404).json({ success: false, message: "Active company not found." });
    }

    const companyId = targetCompany._id;

    // 2. Resolve Agent/Owner to assign lead & task
    const ownerUser = await User.findOne({ companyId, role: { $in: ["COMPANY_OWNER", "COMPANY_ADMIN"] } }) ||
                      await User.findOne({ companyId });
    const assignedUserId = ownerUser?._id;
    const adminEmail = ownerUser?.email || "tech@gitakshmi.com";

    // 3. Extract and normalize location & IP address (Area, City, State, Country)
    const clientIp = req.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || req.ip || "127.0.0.1";
    const structuredLocParts = [];
    const seenLoc = new Set();
    for (const part of [location?.area, location?.city, location?.state, location?.country]) {
      const cleanPart = typeof part === "string" ? part.trim() : "";
      if (cleanPart && !seenLoc.has(cleanPart.toLowerCase())) {
        seenLoc.add(cleanPart.toLowerCase());
        structuredLocParts.push(cleanPart);
      }
    }
    const locationString = (location?.formatted && String(location.formatted).trim()) ||
      structuredLocParts.join(", ") ||
      "Location Verified (Browser)";

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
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
    const cleanTemplate = templateName ? templateName.trim() : "";
    const cleanSessionId = typeof chatSessionId === "string" ? chatSessionId.trim().slice(0, 120) : "";
    const upperInterest = String(interest || "").trim().toUpperCase();
    const isInterested = upperInterest === "YES" || String(interest || "").toLowerCase().includes("yes");
    const isNotInterested = upperInterest === "NO" || upperInterest === "NOT_INTERESTED" || String(interest || "").toLowerCase().includes("not right now");
    const isPartialCheckpoint = upperInterest === "IN_PROGRESS";

    // 4. Find or Create Contact in CRM + Validate Source Group
    let contact = null;
    if (cleanPhone) {
      contact = await Contact.findOne({ companyId, phone: cleanPhone, deletedAt: null });
    }
    if (!contact && cleanEmail) {
      contact = await Contact.findOne({ companyId, email: cleanEmail, deletedAt: null });
    }

    const groupValidation = await validateAndResolveConversationGroup({
      companyId,
      requestedGroup: group || groupId || reqSourceGroup || "",
      contact,
      email: cleanEmail,
      phone: cleanPhone,
      trackingToken,
    });

    const existingCustomFields = contact?.customFields || {};
    const updatedCustomFields = {
      ...existingCustomFields,
      lastInboundTemplate: cleanTemplate || existingCustomFields.lastInboundTemplate || "Chatbot Direct",
      chatInterest: interest,
      sourceGroup: groupValidation.sourceGroup,
      groupValidated: groupValidation.isValid,
      groupValidationStatus: groupValidation.status,
      lastChatAt: new Date().toISOString(),
      location: locationString,
      area: location?.area || existingCustomFields.area || "",
      city: location?.city || existingCustomFields.city || "",
      state: location?.state || existingCustomFields.state || "",
      country: location?.country || existingCustomFields.country || "",
      coordinates: location?.latitude && location?.longitude ? `${location.latitude}, ${location.longitude}` : (existingCustomFields.coordinates || ""),
      clientIp,
    };

    const syncedGroups = Array.isArray(groupValidation.contactGroups) ? [...groupValidation.contactGroups] : [];
    if (
      groupValidation.isValid &&
      groupValidation.sourceGroup &&
      !syncedGroups.some((g) => g.toLowerCase() === groupValidation.sourceGroup.toLowerCase())
    ) {
      syncedGroups.push(groupValidation.sourceGroup);
    }

    if (contact) {
      contact.name = cleanName;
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
            updatedCustomFields.previousPhone = contact.phone;
          }
          contact.phone = cleanPhone;
        } else {
          updatedCustomFields.submittedChatPhone = cleanPhone;
        }
      }
      if (cleanPhone || contact.phone) contact.whatsappValid = true;
      // Preserve explicit OPTED_OUT consent — never silently re-opt-in suppressed or NO decliners
      if (contact.consentStatus !== "OPTED_OUT" && !isNotInterested && !isPartialCheckpoint) {
        contact.consentStatus = "OPTED_IN";
      }
      contact.customFields = updatedCustomFields;
      if (
        groupValidation.isValid &&
        groupValidation.sourceGroup &&
        groupValidation.status !== "NEW_INBOUND_GROUP" &&
        !contact.groups.some((g) => String(g).toLowerCase() === groupValidation.sourceGroup.toLowerCase())
      ) {
        contact.groups.push(groupValidation.sourceGroup);
      }
      if (!contact.tags.includes("Chatbot Lead")) {
        contact.tags.push("Chatbot Lead");
      }
      if (cleanTemplate && !contact.tags.includes(cleanTemplate)) {
        contact.tags.push(cleanTemplate);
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
        name: cleanName,
        phone: cleanPhone || "",
        email: cleanEmail,
        groups: initialGroups,
        tags: ["Chatbot Lead", ...(cleanTemplate ? [cleanTemplate] : [])],
        customFields: updatedCustomFields,
        consentStatus: isNotInterested || isPartialCheckpoint ? "UNKNOWN" : "OPTED_IN",
        consentSource: "External Chatbot Widget",
        whatsappValid: Boolean(cleanPhone),
        whatsappCheckStatus: cleanPhone ? "COMPLETED" : "UNVERIFIED",
      });
    }

    // 5. Create or Update CRM Lead (Idempotent upsert on chatSessionId so step updates never duplicate)
    const leadStage = isInterested ? "QUALIFIED" : isNotInterested ? "LOST" : "CONTACTED";
    const leadValue = isInterested ? 45000 : isNotInterested ? 0 : 25000;
    const transcriptText = Array.isArray(conversation) && conversation.length > 0
      ? conversation.map((c) => `[${(c.sender || "user").toUpperCase()}]: ${c.text || ""}`).join("\n")
      : "User initiated chat and submitted details.";

    const groupBadgeText = `${groupValidation.sourceGroup} (${groupValidation.isValid ? "Verified" : "Unverified"}: ${groupValidation.status})`;
    const leadTitle = `Inbound Chat: ${cleanName} - ${cleanTemplate || "Direct Inquiry"}`;
    const leadNotes = `Inbound Chatbot Interaction:\n` +
      `Contact: ${cleanName} (${cleanEmail} | ${cleanPhone || "N/A"})\n` +
      `👥 Source Group: ${groupBadgeText}\n` +
      `📍 Location: ${locationString} (Coordinates: ${location?.latitude ? location.latitude + ', ' + location.longitude : 'N/A'}, IP: ${clientIp})\n` +
      `Origin Template: ${cleanTemplate || "Direct Website / Chatbot"}\n` +
      `User Interest: ${interest}\n` +
      `Customer Notes: ${notes || "None provided"}\n\n` +
      `--- Full Conversation Transcript ---\n${transcriptText}`;

    const parsedTranscript = Array.isArray(conversation)
      ? conversation.map((c) => ({
          sender: c.sender || "user",
          text: c.text || "",
          timestamp: c.timestamp ? new Date(c.timestamp) : new Date(),
        }))
      : [];

    let lead = cleanSessionId
      ? await Lead.findOne({ companyId, chatSessionId: cleanSessionId, archivedAt: null })
      : null;
    const isExistingSessionUpdate = Boolean(lead);

    if (lead) {
      lead.contactId = contact._id;
      lead.title = leadTitle;
      lead.stage = leadStage;
      lead.value = leadValue;
      lead.location = locationString || lead.location || "";
      lead.templateName = cleanTemplate || lead.templateName || "";
      lead.sourceGroup = groupValidation.sourceGroup;
      lead.groupValidated = groupValidation.isValid;
      lead.groupValidationStatus = groupValidation.status;
      lead.contactGroups = syncedGroups.length ? syncedGroups : (contact.groups || []);
      lead.chatInterest = interest || lead.chatInterest || "";
      if (parsedTranscript.length >= (lead.conversationTranscript?.length || 0)) {
        lead.conversationTranscript = parsedTranscript;
      }
      lead.notes = leadNotes;
      await lead.save();
    } else {
      lead = await Lead.create({
        companyId,
        contactId: contact._id,
        chatSessionId: cleanSessionId,
        title: leadTitle,
        stage: leadStage,
        value: leadValue,
        location: locationString || "",
        templateName: cleanTemplate || "",
        sourceGroup: groupValidation.sourceGroup,
        groupValidated: groupValidation.isValid,
        groupValidationStatus: groupValidation.status,
        contactGroups: syncedGroups.length ? syncedGroups : (contact.groups || []),
        chatInterest: interest || "",
        conversationTranscript: parsedTranscript,
        notes: leadNotes,
        assignedAgentId: assignedUserId,
        createdBy: assignedUserId,
      });
    }

    // 6. Record Inbound Message in Messaging Log (only on initial creation)
    if (assignedUserId && !isExistingSessionUpdate) {
      await Message.create({
        companyId,
        contactId: contact._id,
        direction: "INBOUND",
        type: "TEXT",
        content: `[Chatbot Lead]: Group: "${groupBadgeText}". Interest: "${interest}". Location: "${locationString}". Notes: "${notes || "No extra note"}". Template: "${cleanTemplate}"`,
        status: "RECEIVED",
        sentBy: assignedUserId,
        createdAt: new Date(),
      });
    }

    // 7. Create Follow-up Task in CRM (skip creating task for NO / partial drop-offs or repeat updates)
    if (assignedUserId && !isExistingSessionUpdate && !isNotInterested && !isPartialCheckpoint) {
      await CrmTask.create({
        companyId,
        leadId: lead._id,
        title: `Follow up with ${cleanName} (${locationString}) regarding ${cleanTemplate || "inquiry"}`,
        notes: `Customer from group "${groupBadgeText}" responded to chatbot with interest: "${interest}". Located in: ${locationString}. Connect via WhatsApp: ${cleanPhone || cleanEmail}.`,
        dueAt: new Date(Date.now() + 24 * 3600 * 1000), // Due in 24 hours
        status: "OPEN",
        assignedAgentId: assignedUserId,
        createdBy: assignedUserId,
      });
    }

    // 8. If Tracking Token was provided, mark CampaignLog as engaged/responded
    if (trackingToken) {
      await recordChatbotTokenEngagement(trackingToken, req, {
        clickedUrl: `/chat?tmpl=${encodeURIComponent(cleanTemplate || "")}`,
      }).catch(() => {});
    }

    // 9. AUTOMATED EMAIL DISPATCH: Send Confirmation Email to Client ONLY if interested or requesting details
    if (!isNotInterested && !isPartialCheckpoint && !isExistingSessionUpdate) {
    try {
      const clientEmailHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06); }
    .header { background: linear-gradient(135deg, #092ea0 0%, #2563eb 100%); padding: 32px 24px; color: #ffffff; text-align: center; }
    .header h2 { margin: 0; font-size: 22px; font-weight: 700; }
    .header p { margin: 6px 0 0; opacity: 0.9; font-size: 14px; }
    .content { padding: 30px 24px; font-size: 14.5px; line-height: 1.6; }
    .info-box { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 18px; margin: 20px 0; }
    .footer { text-align: center; padding: 18px; font-size: 11.5px; color: #94a3b8; background: #fafafa; border-top: 1px solid #f1f5f9; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h2>Inquiry Confirmation</h2>
      <p>Gitakshmi Group • Omnichannel Solutions</p>
    </div>
    <div class="content">
      <p>Dear <strong>${cleanName}</strong>,</p>
      <p>Thank you for connecting with us through our Virtual Lead Assistant. We have safely logged your inquiry regarding <strong>${cleanTemplate || "Enterprise Solutions"}</strong>.</p>
      
      <div class="info-box">
        <h4 style="margin: 0 0 10px; color: #1e40af; font-size: 14px;">Summary of Your Submission:</h4>
        <div style="margin-bottom: 6px;">• <strong>Name:</strong> ${cleanName}</div>
        <div style="margin-bottom: 6px;">• <strong>Email:</strong> ${cleanEmail}</div>
        <div style="margin-bottom: 6px;">• <strong>Phone:</strong> ${cleanPhone || "Not provided"}</div>
        <div style="margin-bottom: 6px;">• <strong>Location:</strong> ${locationString}</div>
        <div style="margin-bottom: 6px;">• <strong>Interest Status:</strong> ${interest}</div>
        <div>• <strong>Reference ID:</strong> #${lead._id.toString().slice(-8).toUpperCase()}</div>
      </div>

      <p>Our solutions specialist will review your requirements and reach out to you within 24 hours.</p>
      <p style="margin-top: 24px;">Warm regards,<br><strong>Gitakshmi Group Solutions Team</strong></p>
    </div>
    <div class="footer">
      © 2026 Gitakshmi Technologies Private Limited. All rights reserved.
    </div>
  </div>
</body>
</html>`;

      await sendTransactionalEmail({
        to: cleanEmail,
        subject: `Inquiry Confirmation: Gitakshmi Group • ${cleanTemplate || "Omnichannel Solutions"}`,
        html: clientEmailHtml,
        fromName: "Gitakshmi Group",
      });
      console.log(`✓ Automated confirmation email sent to client: ${cleanEmail}`);
    } catch (clientEmailErr) {
      console.warn("Client confirmation email notice:", clientEmailErr.message);
    }
    }

    // 10. AUTOMATED EMAIL DISPATCH: Send Alert Email to Company Admin (initial capture when not partial)
    if (!isExistingSessionUpdate && !isPartialCheckpoint) {
    try {
      const adminEmailHtml = `<!DOCTYPE html>
<html>
<body style="font-family: sans-serif; background-color: #f1f5f9; padding: 20px; color: #0f172a;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 10px; padding: 24px; border: 1px solid #cbd5e1;">
    <h3 style="color: #2563eb; margin-top: 0;">⚡ New Inbound Chatbot Lead Alert</h3>
    <p>A new customer has engaged via the chatbot widget from <strong>${locationString}</strong>.</p>
    
    <div style="background: #f8fafc; border-left: 4px solid #2563eb; padding: 14px; margin: 16px 0;">
      <div><strong>Customer:</strong> ${cleanName}</div>
      <div><strong>Email:</strong> ${cleanEmail}</div>
      <div><strong>Phone:</strong> ${cleanPhone || "N/A"}</div>
      <div><strong>Source Group:</strong> ${groupBadgeText}</div>
      <div><strong>Location:</strong> ${locationString}</div>
      <div><strong>Template Origin:</strong> ${cleanTemplate || "Direct Chatbot"}</div>
      <div><strong>Interest:</strong> ${interest}</div>
      <div><strong>Lead Stage:</strong> ${leadStage} (Value: ₹${leadValue.toLocaleString("en-IN")})</div>
    </div>

    <p><strong>Customer Notes:</strong> ${notes || "None"}</p>
    <a href="${getPublicBaseUrl(req)}/crm" style="display: inline-block; background: #2563eb; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 13px;">View in CRM Dashboard →</a>
  </div>
</body>
</html>`;

      await sendTransactionalEmail({
        to: adminEmail,
        subject: `⚡ New Inbound Chat Lead: ${cleanName} (${locationString}) - ${cleanTemplate || "Chatbot"}`,
        html: adminEmailHtml,
        fromName: "Gitakshmi CRM Alerts",
      });
      console.log(`✓ Automated lead alert email sent to admin: ${adminEmail}`);
    } catch (adminEmailErr) {
      console.warn("Admin notification email notice:", adminEmailErr.message);
    }
    }

    // 11. Forward conversation payload to CRM_Business & External CRM Webhook (for ALL interest states)
    const conversationPayload = formatConversationPayload({
      lead,
      contact,
      groupValidation,
      locationObj: location,
      websiteUrl: getPublicBaseUrl(req),
    });
    const crmSyncResult = await forwardConversationToExternalCrm(conversationPayload).catch((syncErr) => ({
      crmBusiness: { forwarded: false, status: "FAILED", error: syncErr.message },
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

    return res.status(isExistingSessionUpdate ? 200 : 201).json({
      success: true,
      message: "Lead, location, group validation, and conversation logged to CRM successfully.",
      data: {
        leadId: lead._id,
        contactId: contact._id,
        stage: lead.stage,
        templateName: cleanTemplate,
        location: locationString,
        sourceGroup: groupValidation.sourceGroup,
        groupValidated: groupValidation.isValid,
        groupValidationStatus: groupValidation.status,
        contactGroups: syncedGroups,
        groupValidation,
        externalCrmSync: lead.externalCrmSync,
        conversationPayload,
        crmSyncResult,
      },
    });
  } catch (err) {
    console.error("Submit chat lead error:", err);
    return res.status(500).json({ success: false, message: err.message || "Failed to process chat lead." });
  }
}

/**
 * Public Endpoint: Track Chatbot Button Press, Navigation & Visual Click Snapshot
 * POST /api/public/widget/track-action
 */
async function trackWidgetAction(req, res) {
  try {
    const {
      trackingToken = "",
      t = "",
      actionLabel = "",
      actionValue = "",
      step = "",
      templateName = "",
      pageUrl = "",
      pageTitle = "",
      detail = "",
      elementSelector = "",
      coordinates = null,
      scrollDepthPct = null,
      durationSec = null,
      eventType = "BUTTON_CLICK",
    } = req.body || {};

    const cleanToken = String(trackingToken || t || "").trim();
    if (!cleanToken) {
      return res.json({ success: true, tracked: false });
    }

    const ua = String(req.get?.("user-agent") || "");
    if (/barracuda|mimecast|proofpoint|curl|wget|python-requests|headlesschrome|phantomjs|slurp|crawler|spider|scanner|bot\b|zohosecurity|antispam|urlscan|safelinks|mailscanner/i.test(ua)) {
      return res.json({ success: true, tracked: false });
    }

    const log = await CampaignLog.findOne({ trackingToken: cleanToken });
    if (!log || log.status === "PENDING") {
      return res.json({ success: true, tracked: false });
    }

    const now = new Date();
    const device = parseDeviceFromUserAgent(ua);
    const cleanLabel = String(actionLabel || actionValue || step || "Chatbot Action").trim().slice(0, 120);
    const cleanValue = String(actionValue || "").trim().slice(0, 80);
    const cleanPageUrl = String(pageUrl || `/chat${templateName ? `?tmpl=${encodeURIComponent(templateName)}` : ""}`).slice(0, 500);
    const cleanCoords = coordinates && typeof coordinates === "object"
      ? {
          x: Number.isFinite(Number(coordinates.x)) ? Math.round(Number(coordinates.x)) : null,
          y: Number.isFinite(Number(coordinates.y)) ? Math.round(Number(coordinates.y)) : null,
          w: Number.isFinite(Number(coordinates.w)) ? Math.round(Number(coordinates.w)) : null,
          h: Number.isFinite(Number(coordinates.h)) ? Math.round(Number(coordinates.h)) : null,
        }
      : undefined;

    const allowedEventTypes = new Set(["CHATBOT_OPEN", "BUTTON_CLICK", "PAGE_VIEW", "SCROLL_MILESTONE", "CHAT_SUBMIT"]);
    const safeEventType = allowedEventTypes.has(eventType) ? eventType : "BUTTON_CLICK";

    log.journeyEvents = log.journeyEvents || [];
    log.journeyEvents.push({
      eventType: safeEventType,
      source: "chatbot_button",
      pageUrl: cleanPageUrl,
      pageTitle: String(pageTitle || `Gyanvi Chatbot • ${templateName || "Direct"}`).slice(0, 200),
      label: cleanLabel,
      buttonValue: cleanValue,
      detail: String(detail || (step ? `Step: ${step}` : "")).slice(0, 300),
      elementSelector: String(elementSelector || "").slice(0, 180),
      ...(cleanCoords ? { coordinates: cleanCoords } : {}),
      scrollDepthPct: Number.isFinite(Number(scrollDepthPct)) ? Math.min(100, Math.max(0, Math.round(Number(scrollDepthPct)))) : null,
      durationSec: Number.isFinite(Number(durationSec)) ? Math.max(0, Math.round(Number(durationSec))) : null,
      device,
      timestamp: now,
    });
    if (log.journeyEvents.length > 100) {
      log.journeyEvents = log.journeyEvents.slice(-100);
    }

    if (safeEventType === "BUTTON_CLICK") {
      const isFirstClick = (log.clickCount || 0) === 0;
      const isFirstOpen = (log.openCount || 0) === 0;

      if (isFirstOpen) {
        log.openCount = 1;
        log.firstOpenedAt = log.firstOpenedAt || now;
      }
      log.lastOpenedAt = now;
      log.clickCount = (log.clickCount || 0) + 1;
      if (log.status !== "DELETED") log.status = "CLICKED";

      recordHyperlinkClick(log, {
        url: `${cleanPageUrl}#btn=${encodeURIComponent(cleanValue || cleanLabel)}`,
        label: `Chatbot: ${cleanLabel}`,
        source: "chatbot_button",
        buttonValue: cleanValue,
        pageUrl: cleanPageUrl,
        pageTitle,
        elementSelector,
        coordinates: cleanCoords,
        device,
        clickedAt: now,
      });

      const incUpdate = {};
      if (isFirstOpen) incUpdate["metrics.openCount"] = 1;
      if (isFirstClick) incUpdate["metrics.clickCount"] = 1;
      if (Object.keys(incUpdate).length > 0 && log.campaignId) {
        await Campaign.findByIdAndUpdate(log.campaignId, { $inc: incUpdate }).catch(() => {});
      }
    }

    await log.save();
    return res.json({ success: true, tracked: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Failed to track widget action." });
  }
}

module.exports = {
  getWidgetConfig,
  submitChatLead,
  validateWidgetGroup,
  trackWidgetAction,
};
