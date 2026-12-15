const mongoose = require("mongoose");
const CampaignLog = require("../models/CampaignLog");
const ContactGroup = require("../models/ContactGroup");
const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const whatsappService = require("./whatsappService");
const whatsappWebService = require("./whatsappWebService");
const { personalizeTemplate, enrichChatLinksInContent } = require("./templateService");
const { generateTrackingToken, injectWhatsAppLinkTracking } = require("./trackingService");
const { isRecipientSuppressed } = require("./suppressionService");
const { AppError, getPublicBaseUrl } = require("../utils/helpers");

/**
 * Dispatches a WhatsApp campaign template message to one recipient.
 */
async function sendCampaignWhatsApp(campaign, batch, recipient) {
  if (!recipient.phone) {
    throw new Error("Recipient does not have a valid phone number.");
  }

  // 1. Check if WhatsApp Web (QR Code scan engine) is connected for this company
  if (campaign.companyId) {
    const webConn = await whatsappWebService.getSessionStatus(campaign.companyId).catch(() => ({ connected: false }));
    if (webConn.connected) {
      const isDirect = campaign.whatsappConfig?.dispatchMode === "DIRECT_MESSAGE";
      let templateName = campaign.whatsappConfig?.templateName || campaign.whatsappConfig?.templateId;
      let messageText = "";

      if (isDirect && campaign.whatsappConfig?.customMessage) {
        messageText = campaign.whatsappConfig.customMessage;
        if (messageText.includes("@media") || messageText.includes(".u-row")) {
          messageText = messageText.replace(/@media[\s\S]*$/gi, "").trim();
        }
      } else if (templateName) {
        let dbTmpl = await WhatsAppTemplate.findOne({
          companyId: campaign.companyId,
          $or: [{ templateId: templateName }, { name: templateName }],
        });
        if (!dbTmpl) {
          dbTmpl = await WhatsAppTemplate.findOne({
            $or: [{ templateId: templateName }, { name: templateName }],
          });
        }
        if (dbTmpl) {
          const bodyComp = dbTmpl.components?.find((c) => c.type === "BODY");
          if (bodyComp?.text) messageText = bodyComp.text;

          // Header
          const headerComp = dbTmpl.components?.find((c) => c.type === "HEADER");
          if (headerComp?.text) {
            messageText = `*${headerComp.text}*\n\n` + messageText;
          }

          // Footer
          const footerComp = dbTmpl.components?.find((c) => c.type === "FOOTER");
          if (footerComp?.text) {
            messageText = messageText + `\n\n_${footerComp.text}_`;
          }

          // Buttons / Links
          const btnComp = dbTmpl.components?.find((c) => c.type === "BUTTONS");
          if (btnComp?.buttons && btnComp.buttons.length > 0) {
            const btnTexts = btnComp.buttons
              .map((b) => (b.url ? `🔗 ${b.text}: ${b.url}` : b.phone_number ? `📞 ${b.text}: ${b.phone_number}` : `🔘 ${b.text}`))
              .join("\n");
            messageText = messageText + `\n\n` + btnTexts;
          }
        }
      }

      if (!messageText) {
        messageText = "Hello {{name}}, welcome to Gitakshmi!";
      }

      const recipientName = recipient.name || "Customer";
      const mapping = campaign.whatsappConfig?.variableMapping || {};

      if (typeof mapping === "object") {
        for (const [key, fieldOrVal] of Object.entries(mapping)) {
          let resolved = "";
          if (fieldOrVal === "name") resolved = recipient.name || recipientName;
          else if (fieldOrVal === "email") resolved = recipient.email || "";
          else if (fieldOrVal === "phone") resolved = recipient.phone || "";
          else if (fieldOrVal === "company") resolved = recipient.customFields?.company || "Gitakshmi";
          else if (recipient[fieldOrVal]) resolved = recipient[fieldOrVal];
          else if (recipient.customFields?.[fieldOrVal]) resolved = recipient.customFields[fieldOrVal];
          else resolved = String(fieldOrVal || "");

          if (resolved) {
            const reg = new RegExp(`\\{\\{${key}\\}\\}`, "g");
            messageText = messageText.replace(reg, resolved);
          }
        }
      }

      let resolvedGroup = Array.isArray(recipient.groups) && recipient.groups[0] ? recipient.groups[0] : "";
      if (!resolvedGroup && campaign.audienceFilter?.source === "CONTACT_GROUP" && campaign.audienceFilter?.groupId) {
        const grp = mongoose.Types.ObjectId.isValid(campaign.audienceFilter.groupId)
          ? await ContactGroup.findById(campaign.audienceFilter.groupId).select("name").lean().catch(() => null)
          : await ContactGroup.findOne({ companyId: campaign.companyId, name: campaign.audienceFilter.groupId }).select("name").lean().catch(() => null);
        resolvedGroup = grp?.name || String(campaign.audienceFilter.groupId);
      }

      const baseUrl = campaign.publicBaseUrl || getPublicBaseUrl();
      messageText = personalizeTemplate(messageText, recipient, { group: resolvedGroup, baseUrl });

      messageText = messageText
        .replace(/\{\{1\}\}/g, recipientName)
        .replace(/\{\{2\}\}/g, "Gitakshmi")
        .replace(/\{\{3\}\}/g, "scheduled appointment");

      const extractedImages = [];
      if (isDirect && campaign.emailConfig?.htmlMessage) {
        const renderedHtmlForWa = personalizeTemplate(campaign.emailConfig.htmlMessage, recipient, { group: resolvedGroup, baseUrl });
        const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
        let match;
        while ((match = imgRegex.exec(renderedHtmlForWa)) !== null) {
          const src = match[1];
          if (src && !src.includes("/track/open/") && (src.startsWith("http") || src.startsWith("data:image/"))) {
            extractedImages.push(src);
          }
        }

        // Preserve clickable button/anchor URLs from HTML into WhatsApp messageText
        const linkRegex = /<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let linkMatch;
        while ((linkMatch = linkRegex.exec(renderedHtmlForWa)) !== null) {
          const href = linkMatch[1].trim();
          const label = linkMatch[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          if (href && !messageText.includes(href)) {
            if (label && messageText.includes(label)) {
              messageText = messageText.replace(label, `🔗 ${label}: ${href}`);
            } else {
              messageText = `${messageText}\n\n🔗 ${label ? `${label}: ` : ""}${href}`;
            }
          }
        }
      }

      if (campaign.isTest) {
        messageText = enrichChatLinksInContent(messageText, recipient, { group: resolvedGroup, baseUrl });
        const testResult = await whatsappWebService.sendTextMessage(campaign.companyId, recipient.phone, messageText, extractedImages);
        return { success: true, messageId: testResult.messageId };
      }

      let log = await CampaignLog.findOne({
        campaignId: campaign._id,
        batchId: batch._id,
        recipientPhone: recipient.phone,
        channel: "whatsapp",
      });

      if (!log) {
        log = await CampaignLog.create({
          campaignId: campaign._id,
          batchId: batch._id,
          companyId: campaign.companyId,
          recipientId: recipient.recipientId || null,
          channel: "whatsapp",
          recipientEmail: recipient.email || "",
          recipientPhone: recipient.phone,
          recipientName: recipient.name || "",
          trackingToken: generateTrackingToken(),
          status: "PENDING",
          deliveryState: "PROCESSING",
        });
      } else if (!log.trackingToken) {
        log.trackingToken = generateTrackingToken();
        await log.save();
      }

      if (campaign.companyId) {
        const supp = await isRecipientSuppressed(campaign.companyId, { email: recipient.email || "", phone: recipient.phone });
        if (supp.suppressed) {
          log.status = "FAILED";
          log.deliveryState = "SUPPRESSED";
          log.errorMessage = `Blocked by suppression list (${supp.reason})`;
          await log.save();
          return { success: false, suppressed: true, error: log.errorMessage };
        }
      }

      messageText = enrichChatLinksInContent(messageText, recipient, {
        group: resolvedGroup,
        trackingToken: log.trackingToken,
        baseUrl,
      });
      messageText = injectWhatsAppLinkTracking(messageText, log.trackingToken, baseUrl);

      try {
        const result = await whatsappWebService.sendTextMessage(campaign.companyId, recipient.phone, messageText, extractedImages);
        const freshLog = await CampaignLog.findById(log._id).select("status").lean().catch(() => null);
        if (!freshLog || freshLog.status === "PENDING") {
          log.status = "SENT";
        } else {
          log.status = freshLog.status;
        }
        log.dispatchedAt = new Date();
        log.messageId = result.messageId;
        await log.save();

        // Also save to Message collection immediately for Shared Inbox & live read receipt sync
        try {
          const Contact = require("../models/Contact");
          const Message = require("../models/Message");
          const User = require("../models/User");

          const contact = await Contact.findOne({
            companyId: campaign.companyId,
            $or: [{ phone: recipient.phone }, { phone: recipient.phone.replace(/\D/g, "") }],
          });

          if (contact) {
            const defaultUser =
              (contact.assignedAgentId ? await User.findById(contact.assignedAgentId) : null) ||
              (await User.findOne({ companyId: campaign.companyId, role: "COMPANY_OWNER" })) ||
              (await User.findOne({ companyId: campaign.companyId }));

            if (defaultUser) {
              await Message.create({
                companyId: campaign.companyId,
                contactId: contact._id,
                direction: "OUTBOUND",
                type: "TEMPLATE",
                templateName: campaign.whatsappConfig?.templateName || "campaign_message",
                content: messageText,
                status: log.status === "OPENED" ? "READ" : "SENT",
                providerMessageId: result.messageId,
                sentBy: defaultUser._id,
              });
            }
          }
        } catch (_) {
          // Non-fatal
        }

        // Small pacing delay to avoid WhatsApp Web burst disconnects
        await new Promise((resolve) => setTimeout(resolve, 900));

        return { success: true, messageId: log.messageId };
      } catch (sendErr) {
        log.status = "FAILED";
        log.errorMessage = sendErr.message;
        await log.save();
        throw sendErr;
      }
    }
  }

  // 2. Pre-flight test dispatch via Meta WACM
  if (campaign.isTest) {
    if (!campaign.companyId) {
      return { success: true, messageId: `wa-test-${Date.now()}` };
    }
    const conn = await whatsappService.connectionStatus(campaign.companyId);
    if (!conn.connected) {
      throw new Error("WhatsApp is not connected. Please scan the QR code or connect your WACM API Token in Settings > WhatsApp Connection.");
    }
    let templateName = campaign.whatsappConfig?.templateName || campaign.whatsappConfig?.templateId;
    if (!templateName) {
      throw new Error("Please select a valid WhatsApp template before sending test message.");
    }
    let templateLanguage = campaign.whatsappConfig?.language || "en";
    let expectedVars = 0;

    // Validate against WACM account templates to ensure exact name, language, and variable count
    try {
      const templatesPayload = await whatsappService.requestForCompany(campaign.companyId, "templates");
      const availableTemplates = whatsappService.collectionFrom(templatesPayload, ["templates", "items", "results", "data"]);
      if (Array.isArray(availableTemplates) && availableTemplates.length > 0) {
        const matched = availableTemplates.find(
          (t) => String(t.name) === String(templateName) || String(t.id || t.template_id) === String(templateName)
        );
        if (matched) {
          templateName = matched.name;
          templateLanguage = matched.language_code || matched.language || templateLanguage;
          const bodyComp = matched.components?.find((c) => c.type === "BODY") || { text: matched.body || "" };
          const bodyMatches = (bodyComp.text || "").match(/\{\{\d+\}\}/g) || [];
          expectedVars = matched.variable_count !== undefined ? matched.variable_count : bodyMatches.length;

          console.log("ℹ️ [WACM MATCHED TEMPLATE INFO]:", {
            name: matched.name,
            language: templateLanguage,
            status: matched.status || matched.approval_status,
            expectedVariables: expectedVars,
            bodyText: bodyComp.text || matched.body,
          });
        } else {
          const names = availableTemplates.map((t) => t.name).filter(Boolean).join(", ");
          const err = new AppError(400, `Template "${templateName}" is not in your connected WACM account. Available approved templates: [ ${names || "None"} ]. Please select an available template or create "${templateName}" in WACM.`);
          err.expose = true;
          throw err;
        }
      }
    } catch (tmplErr) {
      if (tmplErr.message && tmplErr.message.includes("is not in your connected WACM account")) {
        throw tmplErr;
      }
    }

    // Clean phone number: remove spaces, dashes, parentheses
    const raw = String(recipient.phone || "").trim().replace(/[().\-\s]/g, "");
    const cleanPhone = raw.startsWith("+")
      ? raw
      : raw.startsWith("00")
        ? `+${raw.slice(2)}`
        : raw.length === 10
          ? `+91${raw}`
          : `+${raw}`;

    // Only include variables if the template actually expects variables
    const testVars = [];
    if (expectedVars > 0) {
      for (let i = 0; i < expectedVars; i++) {
        testVars.push(i === 0 ? (recipient.name || "Customer") : "Gitakshmi");
      }
    }

    const testBody = {
      phone: cleanPhone,
      template_name: templateName,
      template_language: templateLanguage,
      ...(testVars.length > 0 ? { variables: testVars } : {}),
    };

    console.log("📤 [WACM SENDING TEST DISPATCH]:", JSON.stringify(testBody, null, 2));

    const result = await whatsappService.requestForCompany(campaign.companyId, "messages/template", {
      method: "POST",
      body: testBody,
    });

    console.log("📥 [WACM TEST DISPATCH RESPONSE]:", JSON.stringify(result, null, 2));

    return { success: true, messageId: result?.message_id || result?.id || result?.data?.id || `wa-test-${Date.now()}` };
  }

  let log = await CampaignLog.findOne({
    campaignId: campaign._id,
    batchId: batch._id,
    recipientPhone: recipient.phone,
    channel: "whatsapp",
  });

  if (!log) {
    log = await CampaignLog.create({
      campaignId: campaign._id,
      batchId: batch._id,
      companyId: campaign.companyId,
      recipientId: recipient.recipientId || null,
      channel: "whatsapp",
      recipientEmail: recipient.email || "",
      recipientPhone: recipient.phone,
      recipientName: recipient.name || "",
      status: "PENDING",
    });
  }

  try {
    let templateName = campaign.whatsappConfig?.templateName || campaign.whatsappConfig?.templateId;
    if (!templateName) {
      throw new Error("No approved WhatsApp template selected.");
    }
    let templateLanguage = campaign.whatsappConfig?.language || "en";

    // Validate against WACM account templates to ensure exact name, language, and variable count
    let expectedVars = 0;
    try {
      const templatesPayload = await whatsappService.requestForCompany(campaign.companyId, "templates");
      const availableTemplates = whatsappService.collectionFrom(templatesPayload, ["templates", "items", "results", "data"]);
      if (Array.isArray(availableTemplates) && availableTemplates.length > 0) {
        const matched = availableTemplates.find(
          (t) => String(t.name) === String(templateName) || String(t.id || t.template_id) === String(templateName)
        );
        if (matched) {
          templateName = matched.name;
          templateLanguage = matched.language_code || matched.language || templateLanguage;
          const bodyComp = matched.components?.find((c) => c.type === "BODY") || { text: matched.body || "" };
          const bodyMatches = (bodyComp.text || "").match(/\{\{\d+\}\}/g) || [];
          expectedVars = matched.variable_count !== undefined ? matched.variable_count : bodyMatches.length;
        }
      }
    } catch (_) {}

    // Map template parameters
    const mapping = campaign.whatsappConfig?.variableMapping || {};
    const paramValues = {};
    if (mapping instanceof Map) {
      for (const [key, field] of mapping.entries()) {
        paramValues[key] = recipient[field] || recipient.customFields?.[field] || "";
      }
    } else if (typeof mapping === "object") {
      for (const [key, field] of Object.entries(mapping)) {
        paramValues[key] = recipient[field] || recipient.customFields?.[field] || "";
      }
    }

    const varList = Object.values(paramValues).filter((v) => v !== undefined && v !== null).map(String);
    if (varList.length === 0 && expectedVars > 0 && recipient.name) {
      varList.push(recipient.name);
    }

    // Clean phone number
    const raw = String(recipient.phone || "").trim().replace(/[().\-\s]/g, "");
    const cleanPhone = raw.startsWith("+")
      ? raw
      : raw.startsWith("00")
        ? `+${raw.slice(2)}`
        : raw.length === 10
          ? `+91${raw}`
          : `+${raw}`;

    const dispatchBody = {
      phone: cleanPhone,
      template_name: templateName,
      template_language: templateLanguage,
      ...(expectedVars > 0 && varList.length > 0 ? { variables: varList.slice(0, expectedVars) } : {}),
    };

    console.log("📤 [WACM SENDING BROADCAST MESSAGE]:", JSON.stringify(dispatchBody, null, 2));

    // Dispatch via company WhatsApp integration
    const result = await whatsappService.requestForCompany(campaign.companyId, "messages/template", {
      method: "POST",
      body: dispatchBody,
    });

    console.log("📥 [WACM BROADCAST RESPONSE]:", JSON.stringify(result, null, 2));

    log.status = "SENT";
    log.dispatchedAt = new Date();
    log.messageId = result?.messageId || result?.id || "wa-dispatched";
    await log.save();

    return { success: true, messageId: log.messageId };
  } catch (error) {
    log.status = "FAILED";
    log.errorMessage = error.message;
    await log.save();
    throw error;
  }
}

module.exports = {
  sendCampaignWhatsApp,
};
