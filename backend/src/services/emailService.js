const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const path = require("path");
const fs = require("fs");
const CampaignLog = require("../models/CampaignLog");
const Campaign = require("../models/Campaign");
const Company = require("../models/Company");
const ContactGroup = require("../models/ContactGroup");
const { decryptSmtpPass } = require("../controllers/smtpSettingsController");
const { getPublicBaseUrl } = require("../utils/helpers");
const { personalizeTemplate, enrichChatLinksInContent } = require("./templateService");
const {
  generateTrackingToken,
  normalizeEmailHtml,
  injectPublicEmailTracking,
} = require("./trackingService");
const { verifyEmailAddress } = require("./emailVerificationService");
const { isRecipientSuppressed } = require("./suppressionService");
const { classifySmtpError, computeNextBackoffMs } = require("./smtpProviderService");
const DeliveryAttempt = require("../models/DeliveryAttempt");

async function recordDeliveryAttempt(fields = {}) {
  if (!fields.companyId || !fields.campaignId) return;
  await DeliveryAttempt.create(fields).catch(() => {});
}

let cachedTransporter = null;
const companyTransporterCache = new Map();

/**
 * Prepares email HTML by converting local images (localhost / /uploads/...)
 * and raw base64 data URIs into standard CID (Content-ID) inline MIME attachments.
 * This guarantees images display natively in Gmail, Outlook, mobile apps,
 * and all email providers without being blocked or failing to load.
 */
function prepareEmailAttachments(html) {
  if (!html || typeof html !== "string") {
    return { html: html || "", attachments: [] };
  }

  const attachments = [];
  let imageCounter = 0;
  const uploadsCampaignsDir = path.resolve(__dirname, "../../public/uploads/campaigns");
  const uploadsGeneralDir = path.resolve(__dirname, "../../public/uploads");

  // 1. Process <img> tags
  let processedHtml = html.replace(/<img([^>]*?)src=["']([^"']+)["']([^>]*?)>/gi, (match, prefix, src, suffix) => {
    // Skip if already a cid: reference
    if (src.startsWith("cid:")) {
      return match;
    }

    // Case A: Base64 Data URI (e.g. pasted screenshots, canvas images)
    const base64Match = src.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/s);
    if (base64Match) {
      imageCounter += 1;
      const mimeSubtype = base64Match[1].toLowerCase();
      const ext = mimeSubtype === "jpeg" ? "jpg" : mimeSubtype.replace(/[^a-z0-9]/g, "") || "png";
      const cleanBase64 = base64Match[2].replace(/\s/g, "");
      const cid = `inline_img_${imageCounter}_${Date.now()}@gitakshmi.com`;
      const filename = `image_${imageCounter}.${ext}`;

      attachments.push({
        filename,
        content: Buffer.from(cleanBase64, "base64"),
        contentType: `image/${mimeSubtype}`,
        cid,
        contentDisposition: "inline",
      });

      return `<img${prefix}src="cid:${cid}"${suffix}>`;
    }

    // Case B: Localhost or local /uploads path
    const localUploadMatch = src.match(/(?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)?\/uploads\/(campaigns\/)?([^\/\s"'?#]+)/i);
    if (localUploadMatch) {
      const isCampaignSubdir = Boolean(localUploadMatch[1]);
      const filename = localUploadMatch[2];
      const filePath = isCampaignSubdir
        ? path.join(uploadsCampaignsDir, filename)
        : (fs.existsSync(path.join(uploadsCampaignsDir, filename))
            ? path.join(uploadsCampaignsDir, filename)
            : path.join(uploadsGeneralDir, filename));

      if (fs.existsSync(filePath)) {
        imageCounter += 1;
        const cid = `local_img_${imageCounter}_${Date.now()}@gitakshmi.com`;

        attachments.push({
          filename,
          path: filePath,
          cid,
          contentDisposition: "inline",
        });

        return `<img${prefix}src="cid:${cid}"${suffix}>`;
      }
    }

    return match;
  });

  // 2. Process CSS background-image url("data:image/...")
  processedHtml = processedHtml.replace(/url\(\s*["']?(data:image\/([a-zA-Z0-9+.-]+);base64,[^"')]+)["']?\s*\)/gi, (match, dataUri, mimeSubtype) => {
    imageCounter += 1;
    const base64Data = dataUri.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/i, "").replace(/\s/g, "");
    const ext = mimeSubtype === "jpeg" ? "jpg" : mimeSubtype.replace(/[^a-z0-9]/g, "") || "png";
    const cid = `bg_img_${imageCounter}_${Date.now()}@gitakshmi.com`;

    attachments.push({
      filename: `bg_${imageCounter}.${ext}`,
      content: Buffer.from(base64Data, "base64"),
      contentType: `image/${mimeSubtype}`,
      cid,
      contentDisposition: "inline",
    });

    return `url("cid:${cid}")`;
  });

  return { html: processedHtml, attachments };
}

function getFromHeader(campaignConfig = {}, companySmtp = null) {
  if (companySmtp && companySmtp.enabled) {
    const customName = (campaignConfig.fromName || companySmtp.fromName || "Marketing Team").trim();
    const customEmail = (campaignConfig.fromEmail || companySmtp.fromEmail || companySmtp.user || "").trim();
    if (customEmail) {
      return { name: customName, address: customEmail };
    }
  }

  const rawEnvFrom = (process.env.EMAIL_FROM || "").trim().replace(/^"|"$/g, "");
  if (rawEnvFrom) {
    const match = rawEnvFrom.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
    if (match) {
      return {
        name: (campaignConfig.fromName || match[1] || "Gitakshmi Group Notifications").trim(),
        address: (campaignConfig.fromEmail || match[2]).trim(),
      };
    }
    return {
      name: (campaignConfig.fromName || process.env.SMTP_FROM_NAME || "Gitakshmi Group Notifications").trim(),
      address: (campaignConfig.fromEmail || rawEnvFrom).trim(),
    };
  }
  const fromName = (campaignConfig.fromName || process.env.SMTP_FROM_NAME || "Gitakshmi HR Team").trim();
  const fromEmail = (campaignConfig.fromEmail || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "noreply@gitakshmi.com").trim();
  return { name: fromName, address: fromEmail };
}

function getEnvelope(toEmail, fromAddress = "", companySmtp = null) {
  const senderAddress = (fromAddress || "").trim() || (companySmtp?.user || process.env.SMTP_USER || "").trim();
  if (!senderAddress || !toEmail) return undefined;
  return {
    from: senderAddress,
    to: Array.isArray(toEmail) ? toEmail : [toEmail],
  };
}

async function resolveMailerForCompany(companyId) {
  if (process.env.SMTP_SIMULATE_ONLY === "true") {
    return { transporter: nodemailer.createTransport({ jsonTransport: true }), smtpConfig: null, isCustom: false };
  }
  if (companyId && mongoose.isValidObjectId(companyId) && mongoose.connection.readyState === 1) {
    const company = await Company.findById(companyId)
      .select("smtpConfig +smtpConfig.passEncrypted")
      .lean()
      .catch(() => null);

    const cfg = company?.smtpConfig;
    if (cfg && cfg.enabled && cfg.host && cfg.user && cfg.passEncrypted) {
      const pass = decryptSmtpPass(cfg.passEncrypted);
      if (pass) {
        const versionKey = `${companyId}:${cfg.configuredAt ? new Date(cfg.configuredAt).getTime() : "1"}`;
        let entry = companyTransporterCache.get(String(companyId));
        if (!entry || entry.versionKey !== versionKey) {
          const port = Number(cfg.port) || 587;
          const secure = Boolean(cfg.secure) || port === 465;
          const transporter = nodemailer.createTransport({
            host: cfg.host,
            port,
            secure,
            requireTLS: !secure && port === 587,
            auth: { user: cfg.user, pass },
            pool: true,
            maxConnections: 3,
            maxMessages: 100,
            tls: { rejectUnauthorized: false },
          });
          entry = { versionKey, transporter };
          companyTransporterCache.set(String(companyId), entry);
        }
        return { transporter: entry.transporter, smtpConfig: cfg, isCustom: true };
      }
    }
  }

  return { transporter: getTransporter(), smtpConfig: null, isCustom: false };
}

function getTransporter() {
  if (cachedTransporter) return cachedTransporter;

  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (host && user && pass) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      requireTLS: !secure && port === 587,
      auth: { user, pass },
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      tls: {
        rejectUnauthorized: false,
      },
    });
  } else {
    // Development / Test transporter that logs to console or saves messages in memory
    console.warn("⚠️ [SMTP NOTICE] No SMTP_HOST, SMTP_USER or SMTP_PASS found in backend/.env. Running in simulated dev mode.");
    cachedTransporter = nodemailer.createTransport({
      jsonTransport: true,
    });
  }

  return cachedTransporter;
}

/**
 * Sends a single campaign email to one recipient and logs result.
 */
async function sendCampaignEmail(campaign, batch, recipient) {
  if (!recipient.email) {
    throw new Error("Recipient does not have an email address.");
  }

  let resolvedGroup = Array.isArray(recipient.groups) && recipient.groups[0] ? recipient.groups[0] : "";
  if (!resolvedGroup && campaign.audienceFilter?.source === "CONTACT_GROUP" && campaign.audienceFilter?.groupId) {
    const grp = mongoose.Types.ObjectId.isValid(campaign.audienceFilter.groupId)
      ? await ContactGroup.findById(campaign.audienceFilter.groupId).select("name").lean().catch(() => null)
      : await ContactGroup.findOne({ companyId: campaign.companyId, name: campaign.audienceFilter.groupId }).select("name").lean().catch(() => null);
    resolvedGroup = grp?.name || String(campaign.audienceFilter.groupId);
  }

  // Handle pre-flight test dispatches without database logging
  if (campaign.isTest) {
    const baseUrl = campaign.publicBaseUrl || getPublicBaseUrl();
    const personalizedSubject = personalizeTemplate(campaign.emailConfig?.subject || "Test message", recipient, { group: resolvedGroup, baseUrl });
    const rawHtml = campaign.emailConfig?.htmlMessage || `<p>${campaign.emailConfig?.plainText || ""}</p>`;
    const personalizedHtml = enrichChatLinksInContent(
      personalizeTemplate(rawHtml, recipient, { group: resolvedGroup, baseUrl }),
      recipient,
      { group: resolvedGroup, baseUrl }
    );
    const { html: finalHtmlWithCid, attachments } = prepareEmailAttachments(personalizedHtml);
    const plainText = enrichChatLinksInContent(
      personalizeTemplate(campaign.emailConfig?.plainText || "", recipient, { group: resolvedGroup, baseUrl }),
      recipient,
      { group: resolvedGroup, baseUrl }
    );

    const { transporter, smtpConfig, isCustom } = await resolveMailerForCompany(campaign.companyId);
    const fromHeader = getFromHeader(campaign.emailConfig, smtpConfig);
    const envelope = getEnvelope(recipient.email, fromHeader.address, smtpConfig);
    const mailOptions = {
      from: fromHeader,
      to: `"${recipient.name || "Customer"}" <${recipient.email}>`,
      replyTo: campaign.emailConfig?.replyTo || smtpConfig?.replyTo || process.env.EMAIL_REPLY_TO || fromHeader.address,
      ...(envelope ? { envelope } : {}),
      subject: `[TEST] ${personalizedSubject}`,
      text: plainText,
      html: finalHtmlWithCid,
      attachments,
    };

    const info = await transporter.sendMail(mailOptions);

    if (!isCustom && (!process.env.SMTP_HOST || !process.env.SMTP_USER)) {
      console.log(`📨 [SIMULATED EMAIL SENT] To: ${recipient.email} | Subject: "${personalizedSubject}" (Add SMTP_USER and SMTP_PASS in backend/.env for real delivery)`);
    } else {
      console.log(`🚀 [REAL EMAIL DISPATCHED VIA SMTP] To: ${recipient.email} | Subject: "${personalizedSubject}"`);
    }
    return { success: true, messageId: info.messageId || "test-send-ok" };
  }

  const recipientEmailClean = String(recipient.email || "").trim().toLowerCase();
  const runKey = String(batch.runKey || `v${campaign.runVersion || 1}`);
  const idempotencyKey = `${campaign._id}:${runKey}:email:${recipientEmailClean}`;

  // 1. Atomic idempotency check (prevents duplicate send from concurrent/retried workers)
  const existingDelivered = await CampaignLog.findOne({
    campaignId: campaign._id,
    idempotencyKey,
    status: { $in: ["SENT", "OPENED", "CLICKED"] },
  }).select("messageId").lean();
  if (existingDelivered) {
    return { success: true, skippedDuplicate: true, messageId: existingDelivered.messageId };
  }

  let log = await CampaignLog.findOne({
    campaignId: campaign._id,
    $or: [{ idempotencyKey }, { batchId: batch._id, recipientEmail: recipientEmailClean, channel: "email" }],
  });

  if (!log) {
    try {
      log = await CampaignLog.create({
        campaignId: campaign._id,
        batchId: batch._id,
        companyId: campaign.companyId,
        recipientId: recipient.recipientId || null,
        channel: "email",
        recipientEmail: recipientEmailClean,
        recipientPhone: recipient.phone || "",
        recipientName: recipient.name || "",
        trackingToken: generateTrackingToken(),
        idempotencyKey,
        runKey,
        campaignVersion: campaign.currentVersion || campaign.runVersion || 1,
        status: "PENDING",
        deliveryState: "PROCESSING",
      });
    } catch (createErr) {
      if (createErr && createErr.code === 11000) {
        const dup = await CampaignLog.findOne({ campaignId: campaign._id, idempotencyKey }).lean();
        if (dup) return { success: true, skippedDuplicate: true, messageId: dup.messageId };
      }
      throw createErr;
    }
  } else {
    if (!log.trackingToken) log.trackingToken = generateTrackingToken();
    if (!log.idempotencyKey) log.idempotencyKey = idempotencyKey;
    log.deliveryState = "PROCESSING";
  }

  // 1B. Dispatch-time consent & suppression enforcement (mandatory before SMTP send)
  if (campaign.companyId) {
    const suppCheck = await isRecipientSuppressed(campaign.companyId, {
      email: recipientEmailClean,
      phone: recipient.phone || "",
    });
    if (suppCheck.suppressed) {
      log.status = "FAILED";
      log.deliveryState = "SUPPRESSED";
      log.errorMessage = `Blocked by suppression list (${suppCheck.reason})`;
      await log.save();
      await recordDeliveryAttempt({
        campaignId: campaign._id,
        batchId: batch._id,
        companyId: campaign.companyId,
        logId: log._id,
        channel: "email",
        recipientEmail: recipientEmailClean,
        recipientPhone: recipient.phone || "",
        attemptNumber: 1,
        status: "SUPPRESSED",
        errorCategory: "SUPPRESSED",
        errorCode: suppCheck.reason,
        errorMessage: log.errorMessage,
        retryable: false,
      });
      Campaign.findByIdAndUpdate(campaign._id, { $inc: { "metrics.suppressedCount": 1 } }).catch(() => {});
      return { success: false, suppressed: true, error: log.errorMessage };
    }
  }

  try {
    const trackingBaseUrl = campaign.publicBaseUrl || getPublicBaseUrl();

    if (!campaign.publicBaseUrl) {
      campaign.publicBaseUrl = trackingBaseUrl;
      Campaign.findByIdAndUpdate(campaign._id, { publicBaseUrl: trackingBaseUrl }).catch(() => {});
    }

    // Pre-flight syntax & DNS MX check
    const verification = await verifyEmailAddress(recipient.email);
    log.verificationStatus = verification.status;
    if (verification.status === "valid") {
      Campaign.findByIdAndUpdate(campaign._id, { $inc: { "metrics.verifiedCount": 1 } }).catch(() => {});
    } else if (!verification.valid && process.env.SMTP_SIMULATE_ONLY !== "true" && process.env.SMTP_HOST && process.env.SMTP_USER) {
      log.status = "FAILED";
      log.deliveryState = "BOUNCED";
      log.errorMessage = verification.reason || "Invalid email or missing MX record";
      await log.save();
      Campaign.findByIdAndUpdate(campaign._id, { $inc: { "metrics.bouncedCount": 1 } }).catch(() => {});
      return { success: false, error: log.errorMessage };
    }

    const personalizedSubject = personalizeTemplate(campaign.emailConfig?.subject || "Update from us", recipient, { group: resolvedGroup, baseUrl: trackingBaseUrl });
    const rawHtml = campaign.emailConfig?.htmlMessage || `<p>${campaign.emailConfig?.plainText || ""}</p>`;
    const personalizedHtml = normalizeEmailHtml(
      enrichChatLinksInContent(
        personalizeTemplate(rawHtml, recipient, { group: resolvedGroup, baseUrl: trackingBaseUrl }),
        recipient,
        { group: resolvedGroup, trackingToken: log.trackingToken, baseUrl: trackingBaseUrl }
      )
    );
    log.renderedHtml = personalizedHtml;
    const trackingHtml = injectPublicEmailTracking(personalizedHtml, log.trackingToken, trackingBaseUrl, {
      campaignId: campaign._id.toString(),
      wrapLinks: true,
    });
    const { html: finalHtmlWithCid, attachments } = prepareEmailAttachments(trackingHtml);
    const plainText = enrichChatLinksInContent(
      personalizeTemplate(campaign.emailConfig?.plainText || "", recipient, { group: resolvedGroup, baseUrl: trackingBaseUrl }),
      recipient,
      { group: resolvedGroup, trackingToken: log.trackingToken, baseUrl: trackingBaseUrl }
    );

    const { transporter, smtpConfig, isCustom } = await resolveMailerForCompany(campaign.companyId);
    const fromHeader = getFromHeader(campaign.emailConfig, smtpConfig);
    const envelope = getEnvelope(recipient.email, fromHeader.address, smtpConfig);
    const unsubscribeUrl = `${trackingBaseUrl.replace(/\/+$/, "")}/api/public/unsubscribe/${encodeURIComponent(log.trackingToken)}`;
    const mailOptions = {
      from: fromHeader,
      to: `"${recipient.name || "Customer"}" <${recipient.email}>`,
      replyTo: campaign.emailConfig?.replyTo || smtpConfig?.replyTo || process.env.EMAIL_REPLY_TO || fromHeader.address,
      ...(envelope ? { envelope } : {}),
      subject: personalizedSubject,
      text: plainText,
      html: finalHtmlWithCid,
      attachments,
      headers: {
        "X-Campaign-Id": campaign._id.toString(),
        "X-Batch-Id": batch._id.toString(),
        "X-Campaign-Log-Id": log._id.toString(),
        ...(trackingBaseUrl ? {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        } : {}),
      },
    };

    const info = await transporter.sendMail(mailOptions);

    if (!isCustom && (!process.env.SMTP_HOST || !process.env.SMTP_USER)) {
      console.log(`📨 [SIMULATED EMAIL SENT] To: ${recipient.email} | Subject: "${personalizedSubject}" (Add SMTP_USER and SMTP_PASS in backend/.env for real delivery)`);
    } else {
      console.log(`🚀 [REAL EMAIL DISPATCHED VIA SMTP] To: ${recipient.email} | Subject: "${personalizedSubject}"`);
    }

    log.status = "SENT";
    log.deliveryState = "SMTP_ACCEPTED";
    log.dispatchedAt = new Date();
    log.messageId = info.messageId || (info.message ? JSON.parse(info.message)?.messageId : "dev-mock-id");
    await log.save();

    await recordDeliveryAttempt({
      campaignId: campaign._id,
      batchId: batch._id,
      companyId: campaign.companyId,
      logId: log._id,
      channel: "email",
      recipientEmail: recipientEmailClean,
      recipientPhone: recipient.phone || "",
      attemptNumber: 1,
      status: "SMTP_ACCEPTED",
      errorCategory: "NONE",
      retryable: false,
    });

    return { success: true, messageId: log.messageId };
  } catch (error) {
    const classified = classifySmtpError(error);
    const isDeferredOrAmbiguous = classified.category === "TRANSIENT" || classified.category === "AMBIGUOUS_TIMEOUT";
    log.status = "FAILED";
    log.deliveryState = isDeferredOrAmbiguous ? "DEFERRED" : "FAILED";
    log.errorMessage = classified.category === "AMBIGUOUS_TIMEOUT"
      ? `Ambiguous SMTP timeout (not auto-retried blindly): ${classified.message}`
      : classified.message;
    await log.save();

    await recordDeliveryAttempt({
      campaignId: campaign._id,
      batchId: batch._id,
      companyId: campaign.companyId,
      logId: log._id,
      channel: "email",
      recipientEmail: recipientEmailClean,
      recipientPhone: recipient.phone || "",
      attemptNumber: 1,
      status: isDeferredOrAmbiguous ? "DEFERRED" : "FAILED",
      errorCategory: classified.category,
      errorCode: classified.code,
      errorMessage: log.errorMessage,
      retryable: classified.retryable,
      nextRetryAt: classified.retryable ? new Date(Date.now() + computeNextBackoffMs(1)) : null,
    });
    throw error;
  }
}

/**
 * Verify SMTP connection credentials
 */
async function verifySmtpConnection(config = null) {
  const transporter = config
    ? nodemailer.createTransport(config)
    : getTransporter();

  return transporter.verify();
}

/**
 * Sends a single transactional or notification email (e.g. Chatbot lead confirmation, Admin notification)
 */
async function sendTransactionalEmail({ to, subject, html, text, fromName, fromEmail, inReplyTo, references }) {
  if (!to) {
    throw new Error("Recipient email address is required.");
  }

  const transporter = getTransporter();
  const defaultFrom = getFromHeader({ fromName, fromEmail });
  const envelope = getEnvelope(to, defaultFrom.address);

  const mailOptions = {
    from: defaultFrom,
    to,
    replyTo: process.env.EMAIL_REPLY_TO || defaultFrom.address,
    ...(envelope ? { envelope } : {}),
    ...(inReplyTo ? { inReplyTo } : {}),
    ...(references ? { references } : {}),
    subject: subject || "Notification from Gitakshmi Group",
    html: html || `<p>${text || ""}</p>`,
    text: text || (html ? html.replace(/<[^>]+>/g, "") : ""),
  };

  const info = await transporter.sendMail(mailOptions);
  return {
    success: true,
    messageId: info.messageId || "sent",
    accepted: info.accepted || [to],
  };
}

module.exports = {
  getFromHeader,
  getEnvelope,
  prepareEmailAttachments,
  sendCampaignEmail,
  sendTransactionalEmail,
  verifySmtpConnection,
};
