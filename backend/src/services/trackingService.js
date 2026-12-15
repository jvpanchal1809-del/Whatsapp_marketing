const crypto = require("crypto");

function getTrackingSigningSecret() {
  return process.env.TRACKING_HMAC_SECRET || process.env.JWT_ACCESS_SECRET || "dev-tracking-signing-key";
}

function signTrackingLink({ token = "", url = "", pos = "" } = {}) {
  const data = `${String(token)}|${String(url)}|${String(pos || "")}`;
  return crypto.createHmac("sha256", getTrackingSigningSecret()).update(data).digest("hex").slice(0, 24);
}

function verifyTrackingLinkSignature({ token = "", url = "", pos = "", sig = "" } = {}) {
  if (!sig || typeof sig !== "string") return false;
  const expected = signTrackingLink({ token, url, pos });
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(sig.trim(), "utf8"));
  } catch {
    return false;
  }
}

function generateTrackingToken() {
  return crypto.randomBytes(24).toString("hex");
}

function decodeHtmlEntities(str = "") {
  return String(str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#x26;/gi, "&")
    .replace(/&#38;/gi, "&")
    .trim();
}

/**
 * Normalizes anchor, area, and Outlook VML CTA attributes:
 * converts naked domain hrefs (e.g. href="mysite.com" or "www.mysite.com") to https://
 * and adds target="_blank" rel="noopener noreferrer" on anchors.
 */
function normalizeEmailHtml(htmlBody = "") {
  if (!htmlBody || typeof htmlBody !== "string") return htmlBody || "";

  let normalized = htmlBody.replace(/<a\b([^>]*?)href=(["'])([^"']+)\2([^>]*)>/gi, (match, before, quote, rawHref, after) => {
    const trimmed = decodeHtmlEntities(rawHref);
    let normalizedHref = trimmed;

    if (
      trimmed &&
      !/^(https?:\/\/|mailto:|tel:|#|cid:|data:|\/)/i.test(trimmed) &&
      /^(?:www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(trimmed)
    ) {
      normalizedHref = `https://${trimmed}`;
    }

    let attrs = `${before}href=${quote}${normalizedHref}${quote}${after}`;
    if (!/\btarget\s*=/i.test(attrs)) {
      attrs += ` target="_blank"`;
    }
    if (!/\brel\s*=/i.test(attrs)) {
      attrs += ` rel="noopener noreferrer"`;
    }
    return `<a${attrs}>`;
  });

  // Also normalize naked domains inside <area href> and Outlook VML <v:roundrect> / <v:rect>
  normalized = normalized.replace(/<(area|v:roundrect|v:rect)\b([^>]*?)href=(["'])([^"']+)\3([^>]*)>/gi, (match, tag, before, quote, rawHref, after) => {
    const trimmed = decodeHtmlEntities(rawHref);
    let normalizedHref = trimmed;
    if (
      trimmed &&
      !/^(https?:\/\/|mailto:|tel:|#|cid:|data:|\/)/i.test(trimmed) &&
      /^(?:www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(trimmed)
    ) {
      normalizedHref = `https://${trimmed}`;
    }
    return `<${tag}${before}href=${quote}${normalizedHref}${quote}${after}>`;
  });

  return normalized;
}

function parseDeviceFromUserAgent(userAgent = "") {
  const ua = String(userAgent || "");
  if (!ua) return "Desktop";
  if (/GoogleImageProxy|googleusercontent|Zoho|YahooMailProxy|Outlook-iOS|Outlook-Android|Thunderbird/i.test(ua)) {
    return "Webmail Proxy";
  }
  if (/iPad|Tablet|PlayBook|Silk|(android(?!.*mobile))/i.test(ua)) {
    return "Tablet";
  }
  if (/Mobile|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return "Mobile";
  }
  return "Desktop";
}

function isSafeRedirectUrl(rawUrl = "") {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function appendPixelToHtml(html = "", pixelTag = "") {
  if (!pixelTag) return html;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${pixelTag}</body>`);
  }
  return html + pixelTag;
}

/**
 * Legacy v1 tracking injection (kept for backward compatibility with existing tests/callers).
 */
function injectEmailTracking(htmlBody = "", logId = "", trackingBaseUrl = "") {
  if (!htmlBody || !logId || !trackingBaseUrl) {
    return htmlBody;
  }

  const cleanBase = trackingBaseUrl.replace(/\/+$/, "");
  const normalized = normalizeEmailHtml(htmlBody);

  const clickBaseUrl = `${cleanBase}/api/v1/email/track/click/${logId}?url=`;
  const trackedHtml = normalized.replace(/href=(["'])(http[^"']+)\1/gi, (match, quote, url) => {
    if (url.includes("/api/v1/email/track/") || url.includes("/api/public/track/")) {
      return match;
    }
    return `href=${quote}${clickBaseUrl}${encodeURIComponent(url)}${quote}`;
  });

  const openPixelUrl = `${cleanBase}/api/v1/email/track/open/${logId}`;
  const pixelTag = `<img src="${openPixelUrl}" width="1" height="1" style="display:none !important; width:1px; height:1px; border:0;" alt="" />`;

  return appendPixelToHtml(trackedHtml, pixelTag);
}

/**
 * Injects only the 1x1 open tracking pixel without rewriting anchor href URLs.
 */
function injectOpenPixelOnly(htmlBody = "", logId = "", trackingBaseUrl = "") {
  if (!htmlBody || !logId || !trackingBaseUrl) {
    return htmlBody;
  }
  const cleanBase = trackingBaseUrl.replace(/\/+$/, "");
  const openPixelUrl = `${cleanBase}/api/v1/email/track/open/${logId}`;
  const pixelTag = `<img src="${openPixelUrl}" width="1" height="1" style="display:none !important; width:1px; height:1px; border:0;" alt="" />`;

  return appendPixelToHtml(htmlBody, pixelTag);
}

function extractAnchorLabel(attrs = "", innerHtml = "", url = "") {
  const customTrackMatch = attrs.match(/\bdata-track-label=(["'])(.*?)\1/i);
  const ariaMatch = attrs.match(/\baria-label=(["'])(.*?)\1/i);
  const titleMatch = attrs.match(/\btitle=(["'])(.*?)\1/i);
  const altAttrMatch = attrs.match(/\balt=(["'])(.*?)\1/i);
  const textContent = String(innerHtml || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();

  const imgAltMatch = String(innerHtml || "").match(/<img\b[^>]*\balt=(["'])(.*?)\1/i);
  let label = (customTrackMatch && customTrackMatch[2].trim())
    || textContent
    || (ariaMatch && ariaMatch[2].trim())
    || (titleMatch && titleMatch[2].trim())
    || (altAttrMatch && altAttrMatch[2].trim())
    || (imgAltMatch && imgAltMatch[2].trim())
    || "";

  if (!label && url) {
    try {
      const parsed = new URL(url);
      label = parsed.pathname && parsed.pathname !== "/" ? `${parsed.hostname}${parsed.pathname}` : parsed.hostname;
    } catch {
      label = url;
    }
  }

  return String(label || "Link").slice(0, 120);
}

/**
 * Enterprise public tracking injection:
 * - Normalizes naked domain links and adds target/rel
 * - Wraps http/https links through /api/public/track/click?t=<token>&url=<encodedUrl>&label=<ctaLabel>&pos=<index>
 * - Injects optional "View in Web Browser" header link
 * - Injects 1x1 transparent GIF pixel via /api/public/track/open/<token>
 */
function injectPublicEmailTracking(htmlBody = "", trackingToken = "", trackingBaseUrl = "", options = {}) {
  if (!htmlBody || !trackingToken || !trackingBaseUrl) {
    return htmlBody;
  }

  const cleanBase = trackingBaseUrl.replace(/\/+$/, "");
  const normalized = normalizeEmailHtml(htmlBody);
  const {
    campaignId = "",
    includeViewInBrowser = false,
    wrapLinks = false,
  } = options;

  let withHeader = normalized;
  if (includeViewInBrowser && campaignId && !normalized.includes("/api/public/campaigns/view/")) {
    const viewUrl = `${cleanBase}/api/public/campaigns/view/${encodeURIComponent(campaignId)}/${encodeURIComponent(trackingToken)}`;
    const headerBanner = `<div style="text-align:center;font-size:12px;color:#64748b;padding:8px 12px;font-family:Arial,sans-serif;">Having trouble viewing this email? <a href="${viewUrl}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">View in Web Browser</a></div>`;
    if (/<body[^>]*>/i.test(withHeader)) {
      withHeader = withHeader.replace(/<body([^>]*)>/i, `<body$1>${headerBanner}`);
    } else {
      withHeader = headerBanner + withHeader;
    }
  }

  let linkPosition = 0;
  let trackedHtml = withHeader;
  if (wrapLinks) {
    // 1. Standard HTML <a> tags (supports external/outsourced HTML, nested tables/images, &amp; entities)
    trackedHtml = trackedHtml.replace(/<a\b([^>]*?)href=(["'])\s*(https?:\/\/[^"']+|\/chat(?:\?[^"']*)?)\s*\2([^>]*)>([\s\S]*?)<\/a>/gi, (match, before, quote, rawUrl, after, innerHtml) => {
      const url = decodeHtmlEntities(rawUrl.startsWith("/") ? `${cleanBase}${rawUrl}` : rawUrl);
      if (
        url.includes("/api/public/track/") ||
        url.includes("/api/v1/email/track/") ||
        url.includes("/api/public/campaigns/view/")
      ) {
        return match;
      }
      linkPosition += 1;
      const label = extractAnchorLabel(`${before} ${after}`, innerHtml, url);
      const sig = signTrackingLink({ token: trackingToken, url, pos: linkPosition });
      const clickUrl = `${cleanBase}/api/public/track/click?t=${encodeURIComponent(trackingToken)}&url=${encodeURIComponent(url)}&label=${encodeURIComponent(label)}&pos=${linkPosition}&src=email_cta&sig=${sig}`;
      return `<a${before}href=${quote}${clickUrl}${quote}${after}>${innerHtml}</a>`;
    });

    // 2. Image maps (<area>) and Outlook VML CTA buttons (<v:roundrect>, <v:rect>) used by outsourced templates
    trackedHtml = trackedHtml.replace(/<(area|v:roundrect|v:rect)\b([^>]*?)href=(["'])\s*(https?:\/\/[^"']+|\/chat(?:\?[^"']*)?)\s*\3([^>]*)>/gi, (match, tag, before, quote, rawUrl, after) => {
      const url = decodeHtmlEntities(rawUrl.startsWith("/") ? `${cleanBase}${rawUrl}` : rawUrl);
      if (
        url.includes("/api/public/track/") ||
        url.includes("/api/v1/email/track/") ||
        url.includes("/api/public/campaigns/view/")
      ) {
        return match;
      }
      linkPosition += 1;
      const label = extractAnchorLabel(`${before} ${after}`, "", url);
      const sig = signTrackingLink({ token: trackingToken, url, pos: linkPosition });
      const clickUrl = `${cleanBase}/api/public/track/click?t=${encodeURIComponent(trackingToken)}&url=${encodeURIComponent(url)}&label=${encodeURIComponent(label)}&pos=${linkPosition}&src=email_cta&sig=${sig}`;
      return `<${tag}${before}href=${quote}${clickUrl}${quote}${after}>`;
    });
  }

  const openPixelUrl = `${cleanBase}/api/public/track/open/${encodeURIComponent(trackingToken)}`;
  const pixelTag = `<img src="${openPixelUrl}" width="1" height="1" border="0" style="width:1px;height:1px;max-height:1px;max-width:1px;border:0;margin:0;padding:0;display:block;outline:none;" alt="" />`;

  return appendPixelToHtml(trackedHtml, pixelTag);
}

/**
 * Zoho-style lightweight per-hyperlink click aggregator on CampaignLog.
 * Increments clickCount for each unique (url, label) instead of storing heavy screenshots.
 */
function recordHyperlinkClick(log, {
  url = "",
  label = "",
  source = "email_cta",
  position = null,
  device = "",
  scannerSuspected = false,
  buttonValue = "",
  pageUrl = "",
  pageTitle = "",
  elementSelector = "",
  coordinates = null,
  clickedAt = new Date(),
} = {}) {
  if (!log || !url) return;
  const cleanUrl = String(url).slice(0, 500);
  const cleanLabel = String(label || cleanUrl).slice(0, 120);
  const cleanSource = String(source || "email_cta").slice(0, 40);
  const cleanPos = Number.isFinite(Number(position)) && Number(position) > 0 ? Number(position) : null;

  log.hyperlinkStats = log.hyperlinkStats || [];
  const existingStat = log.hyperlinkStats.find((item) => {
    if (item.url !== cleanUrl) return false;
    if (cleanPos !== null) {
      return Number(item.position) === cleanPos;
    }
    return !item.position && (item.label || "") === cleanLabel;
  });
  if (existingStat) {
    existingStat.clickCount = (existingStat.clickCount || 1) + 1;
    existingStat.lastClickedAt = clickedAt;
    if (device) existingStat.lastDevice = device;
    if (!scannerSuspected) existingStat.scannerSuspected = false;
    if (cleanPos !== null && !existingStat.position) existingStat.position = cleanPos;
  } else {
    log.hyperlinkStats.push({
      url: cleanUrl,
      label: cleanLabel,
      source: cleanSource,
      position: cleanPos,
      clickCount: 1,
      scannerSuspected: Boolean(scannerSuspected),
      firstClickedAt: clickedAt,
      lastClickedAt: clickedAt,
      lastDevice: device || "",
    });
  }

  log.clickedLinks = log.clickedLinks || [];
  log.clickedLinks.push({
    url: cleanUrl,
    label: cleanLabel,
    position: cleanPos,
    source: cleanSource,
    buttonValue: String(buttonValue || "").slice(0, 80),
    pageUrl: String(pageUrl || cleanUrl).slice(0, 500),
    pageTitle: String(pageTitle || "").slice(0, 200),
    elementSelector: String(elementSelector || "").slice(0, 180),
    clickX: coordinates?.x ?? null,
    clickY: coordinates?.y ?? null,
    viewportWidth: coordinates?.w ?? null,
    viewportHeight: coordinates?.h ?? null,
    device: device || "",
    scannerSuspected: Boolean(scannerSuspected),
    clickedAt,
  });
  if (log.clickedLinks.length > 100) {
    log.clickedLinks = log.clickedLinks.slice(-100);
  }
}

/**
 * Wraps external http(s):// links inside plain-text WhatsApp messages through /api/public/track/click
 * while leaving enriched /chat?t=... links intact.
 */
function injectWhatsAppLinkTracking(messageText = "", trackingToken = "", trackingBaseUrl = "") {
  if (!messageText || !trackingToken || !trackingBaseUrl) return messageText || "";
  const cleanBase = trackingBaseUrl.replace(/\/+$/, "");

  return String(messageText).replace(/(^|[\s(>])(https?:\/\/[^\s"'<>]+)/gi, (match, prefix, url) => {
    if (
      url.includes("/api/public/track/") ||
      url.includes("/api/v1/email/track/") ||
      url.includes("/chat?") ||
      url.includes("/chat#")
    ) {
      return match;
    }
    let label = "WhatsApp Link";
    try {
      const parsed = new URL(url);
      label = parsed.pathname && parsed.pathname !== "/" ? `${parsed.hostname}${parsed.pathname}` : parsed.hostname;
    } catch (_) {}
    const sig = signTrackingLink({ token: trackingToken, url, pos: "" });
    const trackedUrl = `${cleanBase}/api/public/track/click?t=${encodeURIComponent(trackingToken)}&url=${encodeURIComponent(url)}&label=${encodeURIComponent(label.slice(0, 120))}&src=whatsapp_cta&sig=${sig}`;
    return `${prefix}${trackedUrl}`;
  });
}

module.exports = {
  generateTrackingToken,
  signTrackingLink,
  verifyTrackingLinkSignature,
  normalizeEmailHtml,
  parseDeviceFromUserAgent,
  isSafeRedirectUrl,
  injectEmailTracking,
  injectOpenPixelOnly,
  injectPublicEmailTracking,
  injectWhatsAppLinkTracking,
  recordHyperlinkClick,
};
