/**
 * Strips executable/XSS vectors from outsourced or edited email HTML
 * while preserving email tables, styles, Outlook VML comments, and variables.
 */
function sanitizeEmailHtml(html = "") {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript|data:text\/html):[^"']*\2/gi, '$1=$2#$2');
}

function lintEmailTemplate({ subject = "", previewText = "", htmlContent = "" } = {}) {
  const html = String(htmlContent || "");
  const subj = String(subject || "");
  const warnings = [];
  const errors = [];

  const byteSize = Buffer.byteLength(html, "utf8");
  const kbSize = Math.round((byteSize / 1024) * 10) / 10;

  if (!subj.trim()) {
    errors.push({ code: "MISSING_SUBJECT", message: "Email subject line is empty." });
  }
  if (!html.trim()) {
    errors.push({ code: "MISSING_HTML", message: "Email HTML content is empty." });
  }
  if (byteSize > 102 * 1024) {
    warnings.push({ code: "GMAIL_CLIP_RISK", message: `HTML is ${kbSize} KB (> 102 KB). Gmail may clip long emails.` });
  }
  if (!previewText || !previewText.trim()) {
    warnings.push({ code: "NO_PREHEADER", message: "No preheader text set; inbox preview will extract body text." });
  }

  // Image accessibility & local URI detection
  const imgMatches = [...html.matchAll(/<img\b[^>]*>/gi)];
  const missingAltCount = imgMatches.filter((m) => !/\balt\s*=/i.test(m[0])).length;
  if (missingAltCount > 0) {
    warnings.push({ code: "MISSING_IMAGE_ALT", message: `${missingAltCount} image(s) missing alt attribute.` });
  }
  if (/(file:\/\/|[a-zA-Z]:\\|src=["']data:text\/html)/i.test(html)) {
    errors.push({ code: "LOCAL_ASSET_REF", message: "Local Windows/file:// asset reference found; upload asset bundle first." });
  }

  // Spam heuristics
  if (/[A-Z]{10,}/.test(subj) || /!!+/.test(subj) || /\b(FREE MONEY|100% FREE|ACT NOW|URGENT WIRE)\b/i.test(subj)) {
    warnings.push({ code: "SPAM_TRIGGER", message: "Subject contains ALL-CAPS, multiple exclamation marks, or spam-risk phrasing." });
  }

  if (!/unsubscribe|opt[-\s]?out|manage preferences/i.test(html)) {
    warnings.push({ code: "UNSUB_FOOTER_RECOMMENDED", message: "Add visible unsubscribe link text in footer (RFC 8058 header is also auto-attached)." });
  }

  const plainText = html.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  return {
    valid: errors.length === 0,
    kbSize,
    imageCount: imgMatches.length,
    missingAltCount,
    errors,
    warnings,
    plainTextPreview: plainText.slice(0, 600),
  };
}

module.exports = {
  sanitizeEmailHtml,
  lintEmailTemplate,
};
