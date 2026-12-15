const Company = require("../models/Company");
const { resolveAudience } = require("./audienceService");
const { getSmtpStatus } = require("./emailService");
const { resolveEffectiveCampaignPolicy } = require("./sendingPolicyService");

/**
 * Validates campaign readiness before queuing or dispatching.
 */
async function runCampaignPreflight(companyId, campaign = {}, preResolvedRecipients = null) {
  const channel = campaign.channel || "email";
  const emailConfig = campaign.emailConfig || {};
  const whatsappConfig = campaign.whatsappConfig || {};
  const checks = [];

  const pushCheck = (key, label, severity, passed, message) => {
    checks.push({ key, label, severity, passed, message });
  };

  // 1. Subject & body checks
  if (channel === "email" || channel === "both") {
    const hasSubject = Boolean(emailConfig.subject && String(emailConfig.subject).trim());
    pushCheck(
      "subject",
      "Email Subject",
      "error",
      hasSubject,
      hasSubject ? "Subject line configured." : "Email subject line is missing."
    );

    const html = String(emailConfig.htmlMessage || "");
    const plain = String(emailConfig.plainText || "");
    const hasBody = Boolean(html.trim() || plain.trim());
    pushCheck(
      "email_body",
      "Email Content",
      "error",
      hasBody,
      hasBody ? "Email message body present." : "Email HTML or plain-text content is required."
    );

    // Preheader recommendation
    const hasPreview = Boolean(emailConfig.previewText && String(emailConfig.previewText).trim());
    pushCheck(
      "preview_text",
      "Preheader Text",
      "warning",
      hasPreview,
      hasPreview ? "Preheader text set." : "Preheader text is blank; inbox clients will fall back to body text."
    );

    // Unsubscribe mention check
    const mentionsUnsub = /unsubscribe|opt[-\s]?out|manage preferences/i.test(html + " " + plain);
    pushCheck(
      "unsubscribe_footer",
      "Visible Unsubscribe Link",
      "warning",
      mentionsUnsub,
      mentionsUnsub
        ? "Unsubscribe language detected in content (RFC 8058 header also attached automatically)."
        : "No visible unsubscribe text in HTML body; RFC 8058 One-Click Unsubscribe header will still be attached."
    );

    // Personalization tag syntax check (strip CSS <style> blocks so media queries don't trigger false }} alerts)
    const strippedHtmlForTags = html.replace(/<style[\s\S]*?<\/style>/gi, "");
    const tagCorpus = `${strippedHtmlForTags}\n${String(emailConfig.subject || "")}`;
    const openCount = (tagCorpus.match(/\{\{/g) || []).length;
    const closeCount = (tagCorpus.match(/\}\}/g) || []).length;
    const unclosedBrace = openCount !== closeCount || /\{\{[^}]*$/m.test(tagCorpus);
    pushCheck(
      "personalization_tags",
      "Personalization Syntax",
      "warning",
      !unclosedBrace,
      unclosedBrace ? "Possible unclosed {{variable}} tag found." : "Personalization tags syntax valid."
    );

    // Basic image accessibility & size heuristic
    const hasBrokenZeroImg = /<img[^>]+(width=["']?0["']?|height=["']?0["']?)/i.test(html);
    pushCheck(
      "image_dimensions",
      "Image Accessibility",
      "warning",
      !hasBrokenZeroImg,
      hasBrokenZeroImg
        ? "Zero-dimension <img> tag detected in template body."
        : "No zero-dimension content images detected."
    );

    const smtpFromEnv = Boolean(
      process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS &&
      process.env.SMTP_SIMULATE_ONLY !== "true"
    );
    const smtp = typeof getSmtpStatus === "function"
      ? getSmtpStatus()
      : { configured: smtpFromEnv, host: process.env.SMTP_HOST || "" };
    pushCheck(
      "smtp_status",
      "SMTP Transport",
      "warning",
      Boolean(smtp.configured),
      smtp.configured ? `SMTP configured (${smtp.host || "ready"}).` : "Running in local simulated SMTP mode (configure SMTP_HOST/SMTP_USER for live delivery)."
    );
  }

  if (channel === "whatsapp" || channel === "both") {
    const isDirect = whatsappConfig.dispatchMode === "DIRECT_MESSAGE";
    const okWa = isDirect
      ? Boolean(String(whatsappConfig.customMessage || whatsappConfig.message || "").trim())
      : Boolean(String(whatsappConfig.templateName || whatsappConfig.templateId || "").trim());
    pushCheck(
      "whatsapp_content",
      "WhatsApp Message / Template",
      "error",
      okWa,
      okWa ? "WhatsApp message or template configured." : "Select an approved WhatsApp template or enter message copy."
    );
  }

  // 2. Approval & Sending Policy checks
  const companyDoc = await Company.findById(companyId).select("defaultTimezone sendingPolicies").lean();
  const policyResolution = resolveEffectiveCampaignPolicy(companyDoc || {}, campaign);
  const eff = policyResolution.effective;

  const capLabel = eff.maxEmailsPerContactPerDay > 0
    ? `${eff.maxEmailsPerContactPerDay} email(s)/contact/day (resets midnight ${eff.workspaceCapTimezone})`
    : "Unlimited per day";
  const quietLabel = eff.quietHours.enabled
    ? `Quiet hours ${eff.quietHours.startHour}:00–${eff.quietHours.endHour}:00`
    : "Quiet hours off";
  pushCheck(
    "sending_policy",
    "Workspace Sending Policies",
    "info",
    true,
    `Effective cap: ${capLabel} • ${quietLabel} • TZ: ${eff.timezoneConfig.campaignTimezone} (${eff.timezoneConfig.mode})${eff.requireManagerApproval ? " • Manager approval enforced" : ""}`
  );

  if (campaign.approval?.required && campaign.approval?.status !== "APPROVED") {
    pushCheck(
      "approval_gate",
      "Manager Approval",
      "error",
      false,
      "Campaign requires manager approval before dispatch."
    );
  } else if (eff.requireManagerApproval) {
    pushCheck("approval_gate", "Approval Status", "info", true, "Manager approval will be required upon submission.");
  } else {
    pushCheck("approval_gate", "Approval Status", "info", true, "Approved / Ready for launch.");
  }

  // 3. Eligible audience check
  let recipientCount = 0;
  if (Array.isArray(preResolvedRecipients)) {
    recipientCount = preResolvedRecipients.length;
  } else {
    try {
      const resolved = await resolveAudience(companyId, campaign.audienceFilter || {}, channel);
      recipientCount = resolved.length;
    } catch {
      recipientCount = 0;
    }
  }
  pushCheck(
    "recipient_count",
    "Eligible Unsuppressed Recipients",
    "error",
    recipientCount > 0,
    recipientCount > 0
      ? `${recipientCount} eligible recipient(s) after suppression & exclusion filtering.`
      : "0 eligible unsuppressed recipients matched."
  );

  const errors = checks.filter((c) => !c.passed && c.severity === "error");
  const warnings = checks.filter((c) => !c.passed && c.severity === "warning");

  return {
    readyToSend: errors.length === 0,
    recipientCount,
    effectivePolicy: policyResolution,
    errors,
    warnings,
    checks,
  };
}

module.exports = { runCampaignPreflight };
