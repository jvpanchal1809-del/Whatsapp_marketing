const express = require("express");
const mongoose = require("mongoose");
const CampaignLog = require("../models/CampaignLog");
const Campaign = require("../models/Campaign");
const Lead = require("../models/Lead");
const {
  parseDeviceFromUserAgent,
  isSafeRedirectUrl,
  recordHyperlinkClick,
  verifyTrackingLinkSignature,
} = require("../services/trackingService");
const { suppressRecipient, removeSuppression } = require("../services/suppressionService");
const SubscriptionPreference = require("../models/SubscriptionPreference");
const { recordTrackedEvent } = require("../services/analyticsEventService");
const FormDefinition = require("../models/FormDefinition");
const FormSubmission = require("../models/FormSubmission");
const LandingPage = require("../models/LandingPage");
const LandingPageEvent = require("../models/LandingPageEvent");
const Contact = require("../models/Contact");
const Company = require("../models/Company");
const { dispatchWebhookEvent } = require("../services/webhookEngineService");
const { applyBehavioralScore } = require("../services/leadScoringService");
const { triggerWorkflowsByEvent } = require("../services/automationEngineService");
const { formatConversationPayload, forwardConversationToExternalCrm } = require("../services/crmWebhookService");
const { isRecipientSuppressed } = require("../services/suppressionService");
const {
  renderStandaloneFormHtml,
  renderLandingPageHtml,
  buildEmbedScriptJs,
} = require("../services/landingPageService");
const { getPublicBaseUrl } = require("../utils/helpers");

const router = express.Router();

// 43-byte 1x1 Transparent GIF Buffer
const TRANSPARENT_PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

const SCANNER_UA_REGEX = /(barracuda|mimecast|proofpoint|curl|wget|python-requests|headlesschrome|phantomjs|slurp|crawler|spider|scanner|bot\b|zohosecurity|antispam|urlscan|safelinks|mailscanner)/i;
const LINK_SCANNER_UA_REGEX = /(barracuda|mimecast|proofpoint|curl|wget|python-requests|headlesschrome|phantomjs|slurp|crawler|spider|scanner|bot\b|zohosecurity|antispam|urlscan|safelinks|mailscanner)/i;
const OPEN_GRACE_PERIOD_MS = 2 * 1000;
const CLICK_GRACE_PERIOD_MS = 5 * 1000;

function extractClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded && typeof forwarded === "string") {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || "";
}

async function findLogByTokenOrId(tokenOrId) {
  const clean = String(tokenOrId || "").trim();
  if (!clean) return null;

  const byToken = await CampaignLog.findOne({ trackingToken: clean });
  if (byToken) return byToken;

  if (mongoose.Types.ObjectId.isValid(clean)) {
    return CampaignLog.findById(clean);
  }
  return null;
}

async function syncLeadEmailEngagement(log, status = "opened") {
  try {
    const query = log.recipientId
      ? { companyId: log.companyId, contactId: log.recipientId }
      : null;
    if (!query) return;

    const update = {
      lastEmailStatus: status,
      lastEmailOpenedAt: new Date(),
      $inc: { emailOpenCount: 1 },
    };
    await Lead.updateMany(query, update);
  } catch (_) { }
}

async function recordOpenEvent(log, req) {
  if (!log || log.status === "PENDING") return;

  const userAgent = String(req?.get?.("user-agent") || "");
  const isLikelyBot = req?.method === "HEAD" || SCANNER_UA_REGEX.test(userAgent);
  const device = parseDeviceFromUserAgent(userAgent);
  const isFirstOpen = (log.openCount || 0) === 0;
  log.openCount = (log.openCount || 0) + 1;
  log.lastOpenedAt = new Date();
  log.openUserAgent = userAgent.slice(0, 500);
  log.openDevice = device;
  log.openIp = extractClientIp(req);
  log.humanConfidence = isLikelyBot
    ? "BOT_SUSPECTED"
    : device === "Webmail Proxy"
      ? "LOW_PROXY"
      : "HIGH";

  if (isFirstOpen) {
    log.firstOpenedAt = new Date();
    if (log.status !== "CLICKED" && log.status !== "DELETED") {
      log.status = "OPENED";
    }
    await Campaign.findByIdAndUpdate(log.campaignId, {
      $inc: { "metrics.openCount": 1 },
    });
  }

  log.journeyEvents = log.journeyEvents || [];
  log.journeyEvents.push({
    eventType: "EMAIL_OPEN",
    source: "email_pixel",
    label: "Opened Email",
    detail: `Device: ${log.openDevice}`,
    device: log.openDevice,
    timestamp: new Date(),
  });
  if (log.journeyEvents.length > 100) {
    log.journeyEvents = log.journeyEvents.slice(-100);
  }

  await log.save();
  await recordTrackedEvent({
    companyId: log.companyId,
    campaignId: log.campaignId,
    logId: log._id,
    contactId: log.recipientId,
    eventType: "OPEN",
    source: "email_pixel",
    device: log.openDevice,
    userAgent,
  }).catch(() => {});
  await syncLeadEmailEngagement(log, log.status === "CLICKED" ? "clicked" : "opened");
}

function sendTransparentPixel(res) {
  res.writeHead(200, {
    "Content-Type": "image/gif",
    "Content-Length": TRANSPARENT_PIXEL.length,
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
    Pragma: "no-cache",
    Expires: "0",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  return res.end(TRANSPARENT_PIXEL);
}

/**
 * Open Tracking Pixel Endpoint
 * Supports /api/public/track/open/:token and legacy /api/v1/email/track/open/:logId
 */
router.get(["/track/open/:token", "/open/:token"], async (req, res) => {
  const { token } = req.params;
  const userAgent = String(req.get("user-agent") || "");

  try {
    const isLikelyBot = req.method === "HEAD" || SCANNER_UA_REGEX.test(userAgent);
    const log = !isLikelyBot ? await findLogByTokenOrId(token) : null;
    const msSinceDispatch = log?.dispatchedAt ? Date.now() - new Date(log.dispatchedAt).getTime() : -1;

    if (log && log.status !== "PENDING" && log.dispatchedAt && msSinceDispatch >= OPEN_GRACE_PERIOD_MS) {
      await recordOpenEvent(log, req);
    }
  } catch (_) {
    // Always return pixel even on error
  }

  return sendTransparentPixel(res);
});

/**
 * Click Tracking Redirect Endpoint
 * Supports /api/public/track/click?t=<token>&url=<url> and legacy /api/v1/email/track/click/:logId?url=<url>
 */
router.get(["/track/click", "/track/click/:token", "/click/:token"], async (req, res) => {
  const token = req.params.token || req.query.t || req.query.token;
  const rawTargetUrl = req.query.url;

  if (!rawTargetUrl) {
    return res.status(400).send("Invalid tracking link.");
  }

  let decodedUrl = String(rawTargetUrl);
  try {
    decodedUrl = decodeURIComponent(decodedUrl);
  } catch (_) { }

  if (!isSafeRedirectUrl(decodedUrl)) {
    return res.status(400).send("Unsafe or invalid redirect destination.");
  }

  try {
    const userAgent = String(req.get("user-agent") || "");
    const isLikelyScanner = req.method === "HEAD" || LINK_SCANNER_UA_REGEX.test(userAgent);
    const log = !isLikelyScanner ? await findLogByTokenOrId(token) : null;
    const msSinceDispatch = log?.dispatchedAt ? Date.now() - new Date(log.dispatchedAt).getTime() : -1;

    // Prevent arbitrary open-redirect abuse: verify HMAC signature OR confirm URL exists in original rendered email / allowed origins
    const sig = req.query.sig ? String(req.query.sig) : "";
    const posParam = req.query.pos ? String(req.query.pos) : "";
    const hasValidSig = verifyTrackingLinkSignature({ token: token || "", url: decodedUrl, pos: posParam, sig });
    let isVerifiedDestination = hasValidSig;
    if (!isVerifiedDestination && log) {
      if (log.renderedHtml && log.renderedHtml.includes(decodedUrl)) {
        isVerifiedDestination = true;
      } else if (Array.isArray(log.clickedLinks) && log.clickedLinks.some((cl) => cl.url === decodedUrl)) {
        isVerifiedDestination = true;
      }
    }
    if (!isVerifiedDestination && decodedUrl.includes("gitakshmi.com")) {
      isVerifiedDestination = true;
    }
    if (!isVerifiedDestination) {
      return res.status(403).send("Invalid or unverified tracking redirect link.");
    }

    if (log && log.status !== "PENDING" && log.dispatchedAt && msSinceDispatch >= CLICK_GRACE_PERIOD_MS) {
      const isFirstClick = (log.clickCount || 0) === 0;
      const rawLabel = req.query.label ? String(req.query.label).trim() : "";
      let fallbackLabel = decodedUrl;
      try {
        const parsed = new URL(decodedUrl);
        fallbackLabel = parsed.pathname && parsed.pathname !== "/" ? `${parsed.hostname}${parsed.pathname}` : parsed.hostname;
      } catch (_) { }
      const ctaLabel = (rawLabel || fallbackLabel).slice(0, 120);
      const parsedPos = Number.parseInt(req.query.pos, 10);
      const position = Number.isFinite(parsedPos) && parsedPos > 0 ? parsedPos : null;
      const rawSource = String(req.query.src || "").trim().toLowerCase();
      const allowedSources = new Set(["email_cta", "whatsapp_cta", "website_click"]);
      const source = allowedSources.has(rawSource)
        ? rawSource
        : log.channel === "whatsapp"
          ? "whatsapp_cta"
          : "email_cta";
      const now = new Date();
      const burstWindowStart = now.getTime() - 2000;
      const recentPositions = new Set(
        (log.clickedLinks || [])
          .filter((cl) => cl.clickedAt && new Date(cl.clickedAt).getTime() >= burstWindowStart && cl.position)
          .map((cl) => Number(cl.position))
      );
      if (position) recentPositions.add(position);
      const isScannerBurst = recentPositions.size >= 4;
      const device = isScannerBurst ? "Security Scanner" : parseDeviceFromUserAgent(userAgent);

      if (isScannerBurst) {
        for (const cl of log.clickedLinks || []) {
          if (cl.clickedAt && new Date(cl.clickedAt).getTime() >= burstWindowStart) {
            cl.scannerSuspected = true;
            cl.device = "Security Scanner";
          }
        }
        for (const hs of log.hyperlinkStats || []) {
          if (hs.lastClickedAt && new Date(hs.lastClickedAt).getTime() >= burstWindowStart) {
            hs.scannerSuspected = true;
            hs.lastDevice = "Security Scanner";
          }
        }
        for (const je of log.journeyEvents || []) {
          if (je.eventType === "EMAIL_CLICK" && je.timestamp && new Date(je.timestamp).getTime() >= burstWindowStart) {
            je.scannerSuspected = true;
            je.device = "Security Scanner";
          }
        }
      }

      log.clickCount = (log.clickCount || 0) + 1;
      if (log.status !== "DELETED") {
        log.status = "CLICKED";
      }
      recordHyperlinkClick(log, {
        url: decodedUrl,
        label: ctaLabel,
        source,
        position,
        device,
        scannerSuspected: isScannerBurst,
        pageUrl: decodedUrl,
        clickedAt: now,
      });

      log.journeyEvents = log.journeyEvents || [];
      log.journeyEvents.push({
        eventType: "EMAIL_CLICK",
        source,
        pageUrl: decodedUrl,
        label: ctaLabel,
        detail: position
          ? `Clicked link #${position} (${decodedUrl})${isScannerBurst ? " [Automated Security Scanner]" : ""}`
          : `Clicked ${decodedUrl}`,
        device,
        scannerSuspected: isScannerBurst,
        timestamp: now,
      });
      if (log.journeyEvents.length > 100) {
        log.journeyEvents = log.journeyEvents.slice(-100);
      }

      if (isFirstClick) {
        await Campaign.findByIdAndUpdate(log.campaignId, {
          $inc: { "metrics.clickCount": 1 },
        });
      }

      if ((log.openCount || 0) === 0) {
        await recordOpenEvent(log, req);
      } else {
        await log.save();
        await syncLeadEmailEngagement(log, "clicked");
      }
      await recordTrackedEvent({
        companyId: log.companyId,
        campaignId: log.campaignId,
        logId: log._id,
        contactId: log.recipientId,
        eventType: "CLICK",
        source,
        url: decodedUrl,
        label: ctaLabel,
        device,
        userAgent,
      }).catch(() => {});

      try {
        const Message = require("../models/Message");
        const Contact = require("../models/Contact");
        const cleanPhone = (log.recipientPhone || "").replace(/\D/g, "");
        if (cleanPhone) {
          const contact = await Contact.findOne({
            companyId: log.companyId,
            $or: [{ phone: `+${cleanPhone}` }, { phone: cleanPhone }],
          });
          if (contact) {
            await Message.updateMany(
              {
                companyId: log.companyId,
                contactId: contact._id,
                direction: "OUTBOUND",
                status: { $in: ["SENT", "DELIVERED", "QUEUED"] },
              },
              { status: "READ" }
            );
          }
        }
      } catch (_) { }
    }
  } catch (_) {
    // Fail silently and still redirect
  }

  return res.redirect(302, decodedUrl);
});

/**
 * One-Click Unsubscribe Endpoint (RFC 8058 POST & browser GET)
 * GET/POST /api/public/unsubscribe/:token
 */
async function handlePublicUnsubscribe(req, res) {
  try {
    const token = req.params.token || req.query.t || "";
    const log = await findLogByTokenOrId(token);
    if (!log) {
      if (req.method === "POST") return res.status(404).json({ success: false, message: "Invalid unsubscribe token." });
      return res.status(404).send("<h2>Invalid or expired unsubscribe link.</h2>");
    }

    await suppressRecipient({
      companyId: log.companyId,
      email: log.recipientEmail || "",
      phone: log.recipientPhone || "",
      reason: "UNSUBSCRIBED",
      source: req.method === "POST" ? "rfc8058_one_click" : "email_unsubscribe_link",
      campaignId: log.campaignId,
      contactId: log.recipientId,
      ipAddress: extractClientIp(req),
      userAgent: String(req.get("user-agent") || ""),
    });

    log.unsubscribedAt = new Date();
    await log.save();

    if (req.method === "POST") {
      return res.status(200).json({ success: true, unsubscribed: true });
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed</title></head><body style="font-family:Arial,sans-serif;background:#f8fafc;padding:40px 16px;text-align:center;"><div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;"><h2 style="margin:0 0 10px;color:#0f172a;">You are unsubscribed</h2><p style="color:#475569;font-size:14px;line-height:1.6;"><strong>${String(log.recipientEmail || "Your address").replace(/</g, "&lt;")}</strong> has been removed from future marketing broadcasts.</p></div></body></html>`);
  } catch (err) {
    return res.status(500).send("Unable to process unsubscribe request.");
  }
}

router.get("/unsubscribe/:token", handlePublicUnsubscribe);
router.post("/unsubscribe/:token", handlePublicUnsubscribe);

/**
 * "View in Web Browser" Endpoint
 * GET /api/public/campaigns/view/:campaignId/:token
 */
router.get("/campaigns/view/:campaignId/:token", async (req, res) => {
  const { campaignId, token } = req.params;

  try {
    const log = await findLogByTokenOrId(token);
    const campaign = mongoose.Types.ObjectId.isValid(campaignId)
      ? await Campaign.findById(campaignId).lean()
      : null;

    if (!log && !campaign) {
      return res.status(404).send("<h2>Email preview not found.</h2>");
    }

    const userAgent = String(req.get("user-agent") || "");
    const isLikelyScanner = req.method === "HEAD" || LINK_SCANNER_UA_REGEX.test(userAgent);
    const msSinceDispatch = log?.dispatchedAt ? Date.now() - new Date(log.dispatchedAt).getTime() : -1;

    if (log && log.status !== "PENDING" && !isLikelyScanner && log.dispatchedAt && msSinceDispatch >= CLICK_GRACE_PERIOD_MS) {
      await recordOpenEvent(log, req);
    }

    const subject = campaign?.emailConfig?.subject || "Email Campaign";
    const htmlContent = log?.renderedHtml || campaign?.emailConfig?.htmlMessage || `<p>${campaign?.emailConfig?.plainText || ""}</p>`;

    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self' 'unsafe-inline' data: https: http:; img-src * data: blob: https: http:;"
    );
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Type", "text/html; charset=utf-8");

    return res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${String(subject).replace(/</g, "&lt;")}</title>
  <style>
    body { margin: 0; padding: 24px 12px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .email-web-shell { max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 10px; box-shadow: 0 4px 20px rgba(15, 23, 42, 0.08); overflow: hidden; }
    .email-web-bar { padding: 12px 20px; background: #0f172a; color: #f8fafc; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }
    .email-web-body { padding: 24px; }
  </style>
</head>
<body>
  <div class="email-web-shell">
    <div class="email-web-bar">
      <strong>${String(subject).replace(/</g, "&lt;")}</strong>
      <span style="opacity:0.75;font-size:12px;">Web Browser View</span>
    </div>
    <div class="email-web-body">${htmlContent}</div>
  </div>
</body>
</html>`);
  } catch (err) {
    return res.status(500).send("Unable to render email preview.");
  }
});

/**
 * Public Shared Template Preview Endpoint
 * GET /api/public/templates/share/:token
 */
router.get("/templates/share/:token", async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (!token) return res.status(400).send("Invalid template share link.");

  const escapeHtml = (value = "") =>
    String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  try {
    const EmailTemplate = require("../models/EmailTemplate");
    const template = await EmailTemplate.findOne({ shareToken: token }).lean();
    if (!template) {
      return res.status(404).send("Shared template not found or link has expired.");
    }

    const scope = template.channelScope || (template.isOmnichannel ? "BOTH" : "EMAIL");
    const showEmail = scope === "EMAIL" || scope === "BOTH";
    const showWhatsapp = scope === "WHATSAPP" || scope === "BOTH";
    const waBody = template.whatsappContent?.body || template.plainText || "";
    const waHeader = template.whatsappContent?.header || "";
    const waFooter = template.whatsappContent?.footer || "";
    const emailSrcDoc = escapeHtml(template.htmlContent || `<p>${escapeHtml(template.plainText || "")}</p>`);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(template.name)} • Shared Template</title>
  <style>
    body { margin: 0; padding: 28px 14px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
    .shell { max-width: 780px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 4px 20px rgba(15, 23, 42, 0.06); overflow: hidden; }
    .topbar { padding: 16px 22px; background: #0f172a; color: #f8fafc; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    .badge { font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: #1e293b; color: #cbd5e1; }
    .meta { padding: 14px 22px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; font-size: 13px; color: #334155; }
    .wa-box { padding: 20px 22px; background: #e5ddd5; }
    .wa-bubble { max-width: 480px; background: #ffffff; border-radius: 10px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(0,0,0,0.08); white-space: pre-wrap; font-size: 14px; line-height: 1.5; }
    iframe { width: 100%; min-height: 540px; border: 0; display: block; background: #ffffff; }
  </style>
</head>
<body>
  <div class="shell">
    <div class="card">
      <div class="topbar">
        <div>
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.75;">Shared Campaign Template</div>
          <h1 style="margin:4px 0 0;font-size:18px;">${escapeHtml(template.name)}</h1>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span class="badge">${escapeHtml(template.category || "MARKETING")}</span>
          <span class="badge">${escapeHtml(scope)}</span>
        </div>
      </div>
      <div class="meta">
        <strong>Subject:</strong> ${escapeHtml(template.subject || "")}
      </div>
      ${showEmail ? `<iframe title="Shared Email Template Preview" sandbox="allow-same-origin" srcdoc="${emailSrcDoc}"></iframe>` : ""}
      ${showWhatsapp ? `
        <div class="wa-box">
          <div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:8px;text-transform:uppercase;">WhatsApp Message Preview</div>
          <div class="wa-bubble">
            ${waHeader ? `<div style="font-weight:700;margin-bottom:6px;">${escapeHtml(waHeader)}</div>` : ""}
            <div>${escapeHtml(waBody)}</div>
            ${waFooter ? `<div style="font-size:12px;color:#64748b;margin-top:8px;">${escapeHtml(waFooter)}</div>` : ""}
          </div>
        </div>
      ` : ""}
    </div>
  </div>
</body>
</html>`);
  } catch (err) {
    return res.status(500).send("Unable to load shared template.");
  }
});

/**
 * Public Multi-Page Journey & Visual Click Event Ingestion
 * POST /api/public/track/event
 */
router.post("/track/event", async (req, res) => {
  try {
    const {
      t,
      trackingToken,
      eventType = "PAGE_VIEW",
      source = "website_nav",
      pageUrl = "",
      pageTitle = "",
      label = "",
      buttonValue = "",
      detail = "",
      elementSelector = "",
      coordinates = null,
      scrollDepthPct = null,
      durationSec = null,
    } = req.body || {};

    const token = String(trackingToken || t || "").trim();
    if (!token) {
      return res.status(400).json({ success: false, message: "Tracking token required." });
    }

    const userAgent = String(req.get("user-agent") || "");
    if (req.method === "HEAD" || LINK_SCANNER_UA_REGEX.test(userAgent)) {
      return res.json({ success: true, ignored: true });
    }

    const log = await findLogByTokenOrId(token);
    if (!log || log.status === "PENDING") {
      return res.status(404).json({ success: false, message: "Tracking session not found." });
    }

    const device = parseDeviceFromUserAgent(userAgent);
    const now = new Date();
    const safeType = ["EMAIL_OPEN", "EMAIL_CLICK", "CHATBOT_OPEN", "BUTTON_CLICK", "PAGE_VIEW", "SCROLL_MILESTONE", "WEBSITE_CLICK", "CHAT_SUBMIT", "FORM_SUBMIT", "CONVERSION"].includes(eventType)
      ? eventType
      : "PAGE_VIEW";
    const safeSource = ["email_cta", "chatbot_open", "chatbot_button", "website_nav", "website_click", "whatsapp_cta"].includes(source)
      ? source
      : "website_nav";

    const cleanCoords = coordinates && typeof coordinates === "object"
      ? {
        x: Number.isFinite(Number(coordinates.x)) ? Math.round(Number(coordinates.x)) : null,
        y: Number.isFinite(Number(coordinates.y)) ? Math.round(Number(coordinates.y)) : null,
        w: Number.isFinite(Number(coordinates.w)) ? Math.round(Number(coordinates.w)) : null,
        h: Number.isFinite(Number(coordinates.h)) ? Math.round(Number(coordinates.h)) : null,
      }
      : undefined;

    log.journeyEvents = log.journeyEvents || [];
    log.journeyEvents.push({
      eventType: safeType,
      source: safeSource,
      pageUrl: String(pageUrl || "").slice(0, 500),
      pageTitle: String(pageTitle || "").slice(0, 200),
      label: String(label || pageTitle || pageUrl || safeType).slice(0, 140),
      buttonValue: String(buttonValue || "").slice(0, 80),
      detail: String(detail || "").slice(0, 300),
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

    if (safeType === "BUTTON_CLICK" || safeType === "WEBSITE_CLICK") {
      const isFirstClick = (log.clickCount || 0) === 0;
      log.clickCount = (log.clickCount || 0) + 1;
      if (log.status !== "DELETED") log.status = "CLICKED";
      recordHyperlinkClick(log, {
        url: String(pageUrl || "/chat"),
        label: String(label || buttonValue || "Button Click"),
        source: safeSource,
        buttonValue,
        pageUrl,
        pageTitle,
        elementSelector,
        coordinates: cleanCoords,
        device,
        clickedAt: now,
      });
      if (isFirstClick && log.campaignId) {
        await Campaign.findByIdAndUpdate(log.campaignId, { $inc: { "metrics.clickCount": 1 } }).catch(() => { });
      }
    }

    await log.save();
    await recordTrackedEvent({
      companyId: log.companyId,
      campaignId: log.campaignId,
      logId: log._id,
      contactId: log.recipientId,
      eventType: ["CONVERSION", "FORM_SUBMIT", "BUTTON_CLICK", "SCROLL_MILESTONE"].includes(safeType) ? safeType : "PAGE_VIEW",
      source: safeSource,
      url: pageUrl,
      label: label || pageTitle || safeType,
      device,
      userAgent: req.get("user-agent") || "",
      utmSource: req.body?.utmSource || req.body?.utm_source || "",
      utmMedium: req.body?.utmMedium || req.body?.utm_medium || "",
      utmCampaign: req.body?.utmCampaign || req.body?.utm_campaign || "",
      conversionValue: Number(req.body?.conversionValue || 0),
    }).catch(() => {});
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false });
  }
});

/**
 * Lightweight embeddable Website Journey & Click Tracker script
 * GET /api/public/track/journey.js
 */
router.get("/track/journey.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.send(`(function(){
  try {
    var params = new URLSearchParams(window.location.search);
    var t = params.get("t") || params.get("token") || sessionStorage.getItem("gitakshmi_track_t") || "";
    if (!t) return;
    sessionStorage.setItem("gitakshmi_track_t", t);
    var scriptEl = document.currentScript;
    var endpoint = (scriptEl && scriptEl.src ? new URL(scriptEl.src).origin : window.location.origin) + "/api/public/track/event";
    var enteredAt = Date.now();
    var sentScroll = {};

    function send(payload) {
      var body = JSON.stringify(Object.assign({
        t: t,
        pageUrl: window.location.pathname + window.location.search,
        pageTitle: document.title || "",
        utm_source: params.get("utm_source") || "",
        utm_medium: params.get("utm_medium") || "",
        utm_campaign: params.get("utm_campaign") || ""
      }, payload));
      if (navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: "application/json" }));
      } else {
        fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true }).catch(function(){});
      }
    }

    send({ eventType: "PAGE_VIEW", source: "website_nav", label: "Visited " + (document.title || window.location.pathname) });

    document.addEventListener("click", function(ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("a,button,[role='button']") : null;
      if (!target) return;
      var text = (target.innerText || target.getAttribute("aria-label") || target.getAttribute("title") || target.tagName || "").trim().slice(0, 100);
      var href = target.getAttribute("href") || "";
      send({
        eventType: "WEBSITE_CLICK",
        source: "website_click",
        label: text || href || "Clicked Element",
        detail: href ? ("Target: " + href) : "",
        elementSelector: (target.tagName || "").toLowerCase() + (target.id ? "#" + target.id : ""),
        coordinates: { x: Math.round(ev.clientX), y: Math.round(ev.clientY), w: window.innerWidth, h: window.innerHeight }
      });
    }, { passive: true });

    if ("IntersectionObserver" in window && document.body) {
      [25, 50, 75, 100].forEach(function(pct) {
        var marker = document.createElement("div");
        marker.style.cssText = "position:absolute;left:0;width:1px;height:1px;pointer-events:none;opacity:0;top:" + Math.min(99, pct) + "%;";
        document.body.style.position = document.body.style.position || "relative";
        document.body.appendChild(marker);
        var obs = new IntersectionObserver(function(entries) {
          if (entries[0] && entries[0].isIntersecting && !sentScroll[pct]) {
            sentScroll[pct] = true;
            send({ eventType: "SCROLL_MILESTONE", source: "website_nav", label: "Scrolled " + pct + "%", scrollDepthPct: pct });
            obs.disconnect();
          }
        });
        obs.observe(marker);
      });
    }

    window.addEventListener("pagehide", function() {
      var secs = Math.max(1, Math.round((Date.now() - enteredAt) / 1000));
      send({ eventType: "PAGE_VIEW", source: "website_nav", label: "Left Page (" + secs + "s)", durationSec: secs });
    });
  } catch (e) {}
})();`);
});

/**
 * WhatsApp Live Webhook Status Updates (Delivery & Read Receipts)
 */
router.post("/webhook/whatsapp", async (req, res) => {
  try {
    const { messageId, status, logId } = req.body;
    if (!status) return res.status(400).json({ success: false, message: "Missing status" });

    let log = null;
    if (logId) {
      log = await CampaignLog.findById(logId);
    } else if (messageId) {
      log = await CampaignLog.findOne({ messageId });
    }

    if (log) {
      const normalized = String(status).toUpperCase();
      if (normalized === "READ") {
        const isFirstOpen = log.openCount === 0;
        log.openCount += 1;
        log.lastOpenedAt = new Date();
        if (isFirstOpen) {
          log.firstOpenedAt = new Date();
          if (log.status !== "CLICKED") log.status = "OPENED";
          await Campaign.findByIdAndUpdate(log.campaignId, {
            $inc: { "metrics.openCount": 1 },
          });
        }
        await log.save();
      } else if (normalized === "FAILED") {
        log.status = "FAILED";
        await log.save();
      }
    }

    return res.json({ success: true, received: true });
  } catch (err) {
    return res.status(500).json({ success: false });
  }
});

/**
 * Public Subscription Preference Center (topic opt-in/out & global unsubscribe)
 */
router.get("/preferences/:token", async (req, res) => {
  try {
    const log = await findLogByTokenOrId(req.params.token);
    if (!log) return res.status(404).json({ success: false, message: "Invalid preference link." });

    const pref = await SubscriptionPreference.findOne({
      companyId: log.companyId,
      email: (log.recipientEmail || "").toLowerCase(),
    }).lean();

    return res.json({
      success: true,
      data: {
        email: log.recipientEmail || "",
        topics: pref?.topics || ["Product Updates", "Newsletters", "Events"],
        globalOptOut: Boolean(pref?.globalOptOut),
        availableTopics: ["Product Updates", "Newsletters", "Events", "Promotions", "Security Advisories"],
      },
    });
  } catch {
    return res.status(500).json({ success: false });
  }
});

router.post("/preferences/:token", async (req, res) => {
  try {
    const log = await findLogByTokenOrId(req.params.token);
    if (!log) return res.status(404).json({ success: false, message: "Invalid preference link." });

    const cleanEmail = String(log.recipientEmail || "").trim().toLowerCase();
    const { topics = [], globalOptOut = false } = req.body || {};
    const safeTopics = Array.isArray(topics) ? topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 15) : [];

    const pref = await SubscriptionPreference.findOneAndUpdate(
      { companyId: log.companyId, email: cleanEmail },
      {
        $set: {
          contactId: log.recipientId || null,
          phone: log.recipientPhone || "",
          topics: safeTopics,
          globalOptOut: Boolean(globalOptOut),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    if (globalOptOut || safeTopics.length === 0) {
      await suppressRecipient({
        companyId: log.companyId,
        email: cleanEmail,
        phone: log.recipientPhone || "",
        reason: "UNSUBSCRIBED",
        source: "preference_center",
        campaignId: log.campaignId,
      });
    } else if (typeof removeSuppression === "function") {
      await removeSuppression(log.companyId, { email: cleanEmail }).catch(() => {});
    }

    return res.json({ success: true, data: { preference: pref } });
  } catch {
    return res.status(500).json({ success: false });
  }
});

/**
 * Public Lead Capture Forms & Landing Pages (rate-limited + honeypot anti-bot protected)
 */
router.get("/forms/:slug", async (req, res) => {
  const form = await FormDefinition.findOne({ slug: String(req.params.slug).toLowerCase(), status: "PUBLISHED" })
    .select("name slug title description fields consentText consentRequired subscriptionTopics submitAction successMessage redirectUrl theme")
    .lean();
  if (!form) return res.status(404).json({ success: false, message: "Form not found." });
  return res.json({ success: true, data: { form } });
});

router.get("/forms/:slug/view", async (req, res) => {
  const form = await FormDefinition.findOne({ slug: String(req.params.slug).toLowerCase(), status: "PUBLISHED" }).lean();
  if (!form) return res.status(404).send("<h1>Form Not Found</h1>");
  const company = await Company.findById(form.companyId).select("name").lean().catch(() => null);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(renderStandaloneFormHtml(form, company));
});

router.get("/forms/:slug/embed.js", async (req, res) => {
  const form = await FormDefinition.findOne({ slug: String(req.params.slug).toLowerCase(), status: "PUBLISHED" }).lean();
  if (!form) return res.status(404).type("application/javascript").send("// Form not found");
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  return res.send(buildEmbedScriptJs(form, getPublicBaseUrl(req)));
});

router.post("/pages/track", async (req, res) => {
  try {
    const body = req.body || {};
    const validTypes = new Set(["PAGE_VIEW", "CTA_CLICK", "FORM_VIEW", "FORM_START", "SCROLL_MILESTONE", "PAGE_EXIT"]);
    const eventType = String(body.eventType || "").toUpperCase();
    if (!validTypes.has(eventType)) {
      return res.status(400).json({ success: false, message: "Unsupported tracking eventType." });
    }

    let page = null;
    if (body.landingPageId && mongoose.isValidObjectId(body.landingPageId)) {
      page = await LandingPage.findOne({ _id: body.landingPageId, status: "PUBLISHED" }).select("_id companyId avgTimeOnPageSec totalTimeSamples avgScrollDepthPct").lean();
    }
    let form = null;
    if (body.formId && mongoose.isValidObjectId(body.formId)) {
      form = await FormDefinition.findOne({ _id: body.formId, status: "PUBLISHED" }).select("_id companyId").lean();
    }
    if (!page && !form) {
      return res.status(404).json({ success: false, message: "Published asset not found." });
    }

    const companyId = page?.companyId || form?.companyId;
    const ua = String(req.get("user-agent") || "");
    const deviceType = parseDeviceFromUserAgent(ua);
    const visitorId = String(body.visitorId || "").trim().slice(0, 80);
    const sessionId = String(body.sessionId || "").trim().slice(0, 80);
    const trackingToken = String(body.trackingToken || "").trim().slice(0, 120);

    let campaignLog = null;
    if (trackingToken) {
      campaignLog = await CampaignLog.findOne({ trackingToken, companyId });
    }

    if (eventType === "PAGE_VIEW" && page) {
      const incObj = body.skipVisitIncrement ? {} : { visitsCount: 1 };
      if (visitorId) {
        const seenVisitor = await LandingPageEvent.exists({
          landingPageId: page._id,
          visitorId,
          eventType: "PAGE_VIEW",
        });
        if (!seenVisitor) incObj.uniqueVisitorsCount = 1;
      }
      if (Object.keys(incObj).length > 0) {
        await LandingPage.updateOne({ _id: page._id }, { $inc: incObj });
      }
    } else if (eventType === "CTA_CLICK" && page) {
      await LandingPage.updateOne({ _id: page._id }, { $inc: { ctaClicksCount: 1 } });
      if (campaignLog) {
        recordHyperlinkClick(campaignLog, {
          url: String(body.ctaTargetUrl || body.pageUrl || "").slice(0, 500),
          label: String(body.ctaLabel || "Landing Page CTA").slice(0, 140),
          source: "website_click",
          pageUrl: String(body.pageUrl || "").slice(0, 500),
          device: deviceType,
          ip: extractClientIp(req),
          userAgent: ua,
        });
        await campaignLog.save().catch(() => {});
      }
    } else if (eventType === "FORM_VIEW" && form) {
      await FormDefinition.updateOne({ _id: form._id }, { $inc: { viewsCount: 1 } });
    } else if (eventType === "FORM_START" && form) {
      await FormDefinition.updateOne({ _id: form._id }, { $inc: { startsCount: 1 } });
    } else if ((eventType === "PAGE_EXIT" || eventType === "SCROLL_MILESTONE") && page) {
      const scrollPct = Math.max(0, Math.min(100, Number(body.scrollDepthPct || 0)));
      const timeSec = Math.max(0, Math.min(7200, Number(body.timeOnPageSec || 0)));
      if (eventType === "PAGE_EXIT" && timeSec > 0) {
        const n = Number(page.totalTimeSamples || 0);
        const nextAvgTime = Math.round(((Number(page.avgTimeOnPageSec || 0) * n + timeSec) / (n + 1)) * 10) / 10;
        const nextAvgScroll = scrollPct > 0
          ? Math.round(((Number(page.avgScrollDepthPct || 0) * n + scrollPct) / (n + 1)) * 10) / 10
          : page.avgScrollDepthPct;
        await LandingPage.updateOne(
          { _id: page._id },
          { $set: { avgTimeOnPageSec: nextAvgTime, avgScrollDepthPct: nextAvgScroll }, $inc: { totalTimeSamples: 1 } }
        );
      }
    }

    await LandingPageEvent.create({
      companyId,
      landingPageId: page?._id || null,
      formId: form?._id || null,
      eventType,
      visitorId,
      sessionId,
      trackingToken,
      campaignId: campaignLog?.campaignId || null,
      contactId: campaignLog?.recipientId || null,
      utmSource: String(body.utmSource || "").slice(0, 120),
      utmMedium: String(body.utmMedium || "").slice(0, 120),
      utmCampaign: String(body.utmCampaign || "").slice(0, 140),
      utmTerm: String(body.utmTerm || "").slice(0, 120),
      utmContent: String(body.utmContent || "").slice(0, 120),
      referrer: String(body.referrer || "").slice(0, 500),
      pageUrl: String(body.pageUrl || "").slice(0, 500),
      ctaLabel: String(body.ctaLabel || "").slice(0, 140),
      ctaTargetUrl: String(body.ctaTargetUrl || "").slice(0, 500),
      sectionType: String(body.sectionType || "").slice(0, 60),
      scrollDepthPct: Math.max(0, Math.min(100, Number(body.scrollDepthPct || 0))),
      timeOnPageSec: Math.max(0, Math.min(7200, Number(body.timeOnPageSec || 0))),
      deviceType,
      ipAddress: extractClientIp(req),
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.post("/forms/:slug/submit", async (req, res) => {
  try {
    // Honeypot anti-bot trap
    if (req.body?._hp_trap) {
      return res.status(400).json({ success: false, message: "Submission rejected." });
    }
    const form = await FormDefinition.findOne({ slug: String(req.params.slug).toLowerCase(), status: "PUBLISHED" });
    if (!form) return res.status(404).json({ success: false, message: "Form not found." });

    const data = req.body?.data && typeof req.body.data === "object" ? req.body.data : (req.body || {});
    // Dynamic required field validation
    for (const f of form.fields || []) {
      if (f.required && f.type !== "hidden") {
        const val = data[f.key];
        const empty = val === undefined || val === null || String(val).trim() === "" || (f.type === "checkbox" && String(val).toLowerCase() === "no");
        if (empty) {
          return res.status(400).json({ success: false, message: `${f.label} is required.` });
        }
      }
    }

    const email = String(data.email || "").trim().toLowerCase();
    const phone = String(data.phone || "").trim();
    const name = String(data.name || email.split("@")[0] || "Lead").trim();
    if (!email && !phone) {
      return res.status(400).json({ success: false, message: "Provide an email address or phone number." });
    }

    // Standard contact properties & custom field mappings
    const customFieldsPatch = {};
    const standardFieldKeys = new Set(["name", "email", "phone", "companyName", "city", "country", "designation", "industry"]);
    for (const f of form.fields || []) {
      const rawVal = data[f.key];
      if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") continue;
      if (f.mapTo === "customField" || !standardFieldKeys.has(f.key)) {
        customFieldsPatch[f.key] = String(rawVal).trim().slice(0, 500);
      }
    }

    const supp = await isRecipientSuppressed(form.companyId, { email, phone }).catch(() => ({ suppressed: false }));
    const consentGiven = req.body?.consentGiven !== false;
    const matchOr = [];
    if (email) matchOr.push({ email });
    if (phone) matchOr.push({ phone });
    let contact = await Contact.findOne({ companyId: form.companyId, deletedAt: null, $or: matchOr });

    const tagsToAdd = Array.isArray(form.tagsToApply) ? form.tagsToApply.filter(Boolean) : [];

    if (!contact) {
      contact = await Contact.create({
        companyId: form.companyId,
        createdBy: form.createdBy,
        name,
        email,
        phone,
        companyName: String(data.companyName || "").trim(),
        city: String(data.city || "").trim(),
        country: String(data.country || "").trim(),
        designation: String(data.designation || "").trim(),
        industry: String(data.industry || "").trim(),
        customFields: customFieldsPatch,
        groups: [form.groupName || "Form Leads"],
        tags: tagsToAdd,
        source: `form:${form.slug}`,
        consentStatus: supp.suppressed || !consentGiven ? "UNKNOWN" : "OPTED_IN",
        consentSource: `form:${form.slug}`,
        consentAt: consentGiven && !supp.suppressed ? new Date() : null,
      });
    } else {
      if (form.groupName && !(contact.groups || []).includes(form.groupName)) {
        contact.groups = [...(contact.groups || []), form.groupName];
      }
      if (tagsToAdd.length) {
        contact.tags = [...new Set([...(contact.tags || []), ...tagsToAdd])];
      }
      if (Object.keys(customFieldsPatch).length) {
        contact.customFields = { ...(contact.customFields || {}), ...customFieldsPatch };
      }
      if (data.companyName && !contact.companyName) contact.companyName = String(data.companyName).trim();
      if (data.city && !contact.city) contact.city = String(data.city).trim();
      if (data.country && !contact.country) contact.country = String(data.country).trim();
      await contact.save();
    }

    // Resolve optional landing page & campaign log attribution
    let landingPage = null;
    if (req.body?.landingPageId && mongoose.isValidObjectId(req.body.landingPageId)) {
      landingPage = await LandingPage.findOneAndUpdate(
        { _id: req.body.landingPageId, companyId: form.companyId },
        { $inc: { conversionsCount: 1 } },
        { returnDocument: "after" }
      ).lean();
    } else if (req.body?.landingPageSlug) {
      landingPage = await LandingPage.findOneAndUpdate(
        { slug: String(req.body.landingPageSlug).toLowerCase(), companyId: form.companyId },
        { $inc: { conversionsCount: 1 } },
        { returnDocument: "after" }
      ).lean();
    }

    const trackingToken = String(req.body?.trackingToken || "").trim();
    let campaignLog = null;
    if (trackingToken) {
      campaignLog = await CampaignLog.findOne({ trackingToken, companyId: form.companyId });
    }

    const ua = String(req.get("user-agent") || "");
    const deviceType = parseDeviceFromUserAgent(ua);
    const visitorId = String(req.body?.visitorId || "").trim().slice(0, 80);
    const sessionId = String(req.body?.sessionId || "").trim().slice(0, 80);
    const ipAddress = extractClientIp(req);

    // Optional CRM_Business forward
    let crmSyncStatus = "NOT_CONFIGURED";
    if (form.syncToCrm) {
      const leadDoc = await Lead.create({
        companyId: form.companyId,
        contactId: contact._id,
        title: `${form.name}: ${contact.name}`.slice(0, 120),
        stage: "QUALIFIED",
        source: "WEB_FORM",
        sourceGroup: form.groupName || "Form Leads",
        notes: `Submitted form "${form.name}"${landingPage ? ` on landing page "${landingPage.name}"` : ""}\n${JSON.stringify(data)}`.slice(0, 1500),
      }).catch(() => null);

      if (leadDoc) {
        const crmRes = await forwardConversationToExternalCrm(
          formatConversationPayload({ lead: leadDoc, contact, websiteUrl: getPublicBaseUrl(req) })
        ).catch(() => null);
        if (crmRes?.crmBusiness?.forwarded) crmSyncStatus = "SYNCED";
        else if (crmRes?.crmBusiness?.status === "DISCONNECTED") crmSyncStatus = "DISCONNECTED";
        else crmSyncStatus = "FAILED";
      }
    }

    const submission = await FormSubmission.create({
      companyId: form.companyId,
      formId: form._id,
      landingPageId: landingPage?._id || null,
      landingPageSlug: landingPage?.slug || String(req.body?.landingPageSlug || ""),
      contactId: contact._id,
      data,
      consentGiven,
      visitorId,
      sessionId,
      trackingToken,
      campaignId: campaignLog?.campaignId || null,
      utmSource: String(req.body?.utmSource || "").slice(0, 120),
      utmMedium: String(req.body?.utmMedium || "").slice(0, 120),
      utmCampaign: String(req.body?.utmCampaign || "").slice(0, 140),
      utmTerm: String(req.body?.utmTerm || "").slice(0, 120),
      utmContent: String(req.body?.utmContent || "").slice(0, 120),
      referrer: String(req.body?.referrer || req.get("referer") || "").slice(0, 500),
      landingUrl: String(req.body?.landingUrl || "").slice(0, 500),
      deviceType,
      tagsApplied: tagsToAdd,
      crmSyncStatus,
      ipAddress,
    });

    form.submissionsCount = (form.submissionsCount || 0) + 1;
    await form.save();

    await LandingPageEvent.create({
      companyId: form.companyId,
      landingPageId: landingPage?._id || null,
      formId: form._id,
      eventType: "FORM_SUBMIT",
      visitorId,
      sessionId,
      trackingToken,
      campaignId: campaignLog?.campaignId || null,
      contactId: contact._id,
      utmSource: submission.utmSource,
      utmMedium: submission.utmMedium,
      utmCampaign: submission.utmCampaign,
      referrer: submission.referrer,
      pageUrl: submission.landingUrl,
      deviceType,
      ipAddress,
    }).catch(() => {});

    if (campaignLog) {
      campaignLog.journeyEvents = campaignLog.journeyEvents || [];
      campaignLog.journeyEvents.push({
        eventType: "FORM_SUBMIT",
        source: "landing_page",
        label: `Submitted Form: ${form.name}`,
        detail: landingPage ? `Page: ${landingPage.name}` : "Hosted Form",
        pageUrl: submission.landingUrl,
        device: deviceType,
        timestamp: new Date(),
      });
      await campaignLog.save().catch(() => {});
      await recordTrackedEvent({
        companyId: form.companyId,
        campaignId: campaignLog.campaignId,
        logId: campaignLog._id,
        contactId: contact._id,
        eventType: "CONVERSION",
        url: submission.landingUrl,
        device: deviceType,
        humanConfidence: "HIGH",
      }).catch(() => {});
    }

    await applyBehavioralScore(form.companyId, contact._id, "FORM_SUBMIT", { humanConfidence: "HIGH", urlOrLabel: form.name }).catch(() => {});
    dispatchWebhookEvent(form.companyId, "FORM_SUBMITTED", {
      formId: form._id,
      formName: form.name,
      landingPageId: landingPage?._id || null,
      contactId: contact._id,
      email,
      name,
    }).catch(() => {});
    triggerWorkflowsByEvent(form.companyId, "FORM_SUBMITTED", contact._id).catch(() => {});

    return res.status(201).json({
      success: true,
      data: {
        message: form.successMessage,
        redirectUrl: form.submitAction === "REDIRECT" ? (form.redirectUrl || "") : "",
        submissionId: submission._id,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

router.get("/pages/:slug", async (req, res) => {
  const page = await LandingPage.findOneAndUpdate(
    { slug: String(req.params.slug).toLowerCase(), status: "PUBLISHED" },
    { $inc: { visitsCount: 1 } },
    { returnDocument: "after" }
  ).populate("formId").lean();
  if (!page) return res.status(404).send("<h1>Page Not Found</h1>");

  const company = await Company.findById(page.companyId).select("name").lean().catch(() => null);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(renderLandingPageHtml(page, company));
});

module.exports = router;
