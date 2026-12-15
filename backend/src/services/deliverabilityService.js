const dns = require("dns").promises;
const SenderDomain = require("../models/SenderDomain");
const BounceEvent = require("../models/BounceEvent");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");
const { suppressRecipient } = require("./suppressionService");

async function safeResolveTxt(hostname) {
  try {
    const res = await Promise.race([
      dns.resolveTxt(hostname),
      new Promise((_, reject) => setTimeout(() => reject(new Error("DNS timeout")), 2500)),
    ]);
    return res.map((chunks) => (Array.isArray(chunks) ? chunks.join("") : String(chunks)));
  } catch {
    return [];
  }
}

async function safeResolveCname(hostname) {
  try {
    const res = await Promise.race([
      dns.resolveCname(hostname),
      new Promise((_, reject) => setTimeout(() => reject(new Error("DNS timeout")), 2500)),
    ]);
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

async function verifyDomainDns(domainDoc) {
  const domain = String(domainDoc.domain || "").trim().toLowerCase();
  const selector = String(domainDoc.dkimSelector || "selector1").trim();

  const [rootTxt, dmarcTxt, dkimTxt, dkimCname] = await Promise.all([
    safeResolveTxt(domain),
    safeResolveTxt(`_dmarc.${domain}`),
    safeResolveTxt(`${selector}._domainkey.${domain}`),
    safeResolveCname(`${selector}._domainkey.${domain}`),
  ]);

  const spfRecord = rootTxt.find((r) => /^v=spf1\b/i.test(r)) || "";
  const dmarcRecord = dmarcTxt.find((r) => /^v=DMARC1\b/i.test(r)) || "";
  const dkimRecord = dkimTxt.find((r) => /p=|v=DKIM1/i.test(r)) || dkimCname[0] || "";
  const tokenMatched = rootTxt.some((r) => domainDoc.verificationToken && r.includes(domainDoc.verificationToken));

  const spfValid = Boolean(spfRecord);
  const dmarcValid = Boolean(dmarcRecord);
  const dkimValid = Boolean(dkimRecord);
  const verified = spfValid && dmarcValid && (dkimValid || tokenMatched);

  const status = verified ? "VERIFIED" : (spfValid || dkimValid || dmarcValid ? "PARTIAL" : "WARNING");

  return {
    verified,
    spfValid,
    spfRecord,
    dkimValid,
    dkimRecord,
    dmarcValid,
    dmarcRecord,
    status,
    lastCheckedAt: new Date(),
  };
}

/**
 * Records bounce/complaint event, enforces suppression for hard bounces & complaints,
 * and automatically pauses an active campaign if its bounce rate exceeds safety threshold.
 */
async function recordBounceAndEnforceSafety(companyId, { campaignId = null, logId = null, email = "", bounceType = "HARD", diagnosticCode = "", source = "smtp_dsn" } = {}) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!companyId || !cleanEmail) return { recorded: false, autoPaused: false };

  const type = ["HARD", "SOFT", "COMPLAINT"].includes(String(bounceType).toUpperCase())
    ? String(bounceType).toUpperCase()
    : "HARD";

  await BounceEvent.create({
    companyId,
    campaignId,
    logId,
    email: cleanEmail,
    bounceType: type,
    diagnosticCode: String(diagnosticCode || "").slice(0, 500),
    source,
    occurredAt: new Date(),
  });

  if (logId) {
    await CampaignLog.updateOne(
      { _id: logId },
      { $set: { deliveryState: "BOUNCED", status: "FAILED", errorMessage: diagnosticCode || `${type} bounce` } }
    ).catch(() => {});
  }

  // Suppress hard bounces and spam complaints globally across the tenant
  if (type === "HARD" || type === "COMPLAINT") {
    await suppressRecipient({
      companyId,
      email: cleanEmail,
      reason: type === "COMPLAINT" ? "SPAM_COMPLAINT" : "HARD_BOUNCE",
      source,
      campaignId,
      notes: diagnosticCode,
    });
  }

  let autoPaused = false;
  if (campaignId) {
    const campaign = await Campaign.findOneAndUpdate(
      { _id: campaignId },
      { $inc: { "metrics.bouncedCount": 1 } },
      { returnDocument: "after" }
    );
    if (campaign) {
      const thresholdPct = Number(process.env.BOUNCE_SAFETY_THRESHOLD_PCT || 10);
      const sentOrProcessed = Math.max(campaign.metrics?.processedCount || 0, campaign.metrics?.successCount || 0);
      const bounces = campaign.metrics?.bouncedCount || 0;
      const bounceRate = sentOrProcessed > 0 ? (bounces / sentOrProcessed) * 100 : 0;

      if (
        sentOrProcessed >= 10 &&
        bounceRate >= thresholdPct &&
        ["PENDING", "QUEUED", "PROCESSING", "SCHEDULED"].includes(campaign.status)
      ) {
        campaign.status = "PAUSED";
        campaign.pausedAt = new Date();
        campaign.errorMessage = `Safety Auto-Pause triggered: Bounce rate reached ${bounceRate.toFixed(1)}% (threshold ${thresholdPct}%).`;
        await campaign.save();
        autoPaused = true;
      }
    }
  }

  return { recorded: true, autoPaused };
}

module.exports = {
  verifyDomainDns,
  recordBounceAndEnforceSafety,
};
