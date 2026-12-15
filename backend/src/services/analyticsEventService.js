const crypto = require("crypto");
const mongoose = require("mongoose");
const CampaignEvent = require("../models/CampaignEvent");
const CampaignDailyStats = require("../models/CampaignDailyStats");
const CampaignLog = require("../models/CampaignLog");
const { applyBehavioralScore } = require("./leadScoringService");
const { triggerWorkflowsByEvent } = require("./automationEngineService");

function classifyTrackingConfidence({ userAgent = "", device = "Desktop" } = {}) {
  const ua = String(userAgent || "");
  const isBot = /barracuda|mimecast|proofpoint|curl|wget|python-requests|headlesschrome|phantomjs|crawler|spider|scanner|bot\b|urlscan|safelinks|mailscanner/i.test(ua);
  const isProxy = device === "Webmail Proxy" || /googleimageproxy|yahoomailproxy|apple.*webkit.*mozilla\/5\.0\s*\(iphone;\s*cpu iphone os/i.test(ua);

  let humanConfidence = "HIGH";
  if (isBot) humanConfidence = "BOT_SUSPECTED";
  else if (isProxy) humanConfidence = "LOW_PROXY";

  return { privacyProxy: isProxy, botSuspected: isBot, humanConfidence };
}

/**
 * Records an immutable CampaignEvent with 10-second eventHash deduplication
 * and atomically updates daily CampaignDailyStats rollups.
 */
async function recordTrackedEvent({
  companyId,
  campaignId = null,
  logId = null,
  contactId = null,
  eventType,
  source = "",
  url = "",
  label = "",
  device = "Desktop",
  userAgent = "",
  utmSource = "",
  utmMedium = "",
  utmCampaign = "",
  conversionValue = 0,
} = {}) {
  if (!companyId || !eventType) return null;

  const { privacyProxy, botSuspected, humanConfidence } = classifyTrackingConfidence({ userAgent, device });
  const now = new Date();
  const windowBucket = Math.floor(now.getTime() / 10000); // 10-second dedup window
  const rawHash = `${companyId}|${campaignId || ""}|${logId || ""}|${eventType}|${url}|${windowBucket}`;
  const eventHash = crypto.createHash("sha256").update(rawHash).digest("hex").slice(0, 32);

  // Deduplicate rapid double triggers within 10s
  const existing = await CampaignEvent.findOne({ eventHash }).select("_id").lean();
  if (existing) return existing;

  const ev = await CampaignEvent.create({
    companyId,
    campaignId,
    logId,
    contactId,
    eventType,
    source,
    url: String(url || "").slice(0, 500),
    label: String(label || "").slice(0, 140),
    device,
    privacyProxy,
    botSuspected,
    humanConfidence,
    utmSource: String(utmSource || "").slice(0, 100),
    utmMedium: String(utmMedium || "").slice(0, 100),
    utmCampaign: String(utmCampaign || "").slice(0, 120),
    conversionValue: Number(conversionValue) || 0,
    eventHash,
    occurredAt: now,
  });

  if (campaignId) {
    const dateStr = now.toISOString().slice(0, 10);
    const inc = {};
    if (eventType === "OPEN") {
      inc.totalOpens = 1;
      if (humanConfidence === "HIGH" || humanConfidence === "MEDIUM") inc.humanOpens = 1;
      if (privacyProxy) inc.proxyOpens = 1;
    } else if (eventType === "CLICK" || eventType === "BUTTON_CLICK") {
      inc.totalClicks = 1;
      if (humanConfidence === "HIGH" || humanConfidence === "MEDIUM") inc.humanClicks = 1;
    } else if (eventType === "CONVERSION") {
      inc.conversions = 1;
      if (Number(conversionValue) > 0) inc.conversionValue = Number(conversionValue);
    }

    if (Object.keys(inc).length > 0) {
      await CampaignDailyStats.findOneAndUpdate(
        { campaignId, dateStr },
        { $setOnInsert: { companyId, campaignId, dateStr }, $inc: inc },
        { upsert: true }
      ).catch(() => {});
    }
  }

  if (contactId) {
    applyBehavioralScore(companyId, contactId, eventType, { humanConfidence, urlOrLabel: url || label }).catch(() => {});
    if (eventType === "CLICK" && humanConfidence === "HIGH") {
      triggerWorkflowsByEvent(companyId, "EMAIL_CLICKED", contactId).catch(() => {});
    } else if (eventType === "CONVERSION") {
      triggerWorkflowsByEvent(companyId, "CONVERSION", contactId).catch(() => {});
    }
  }

  return ev;
}

async function getCampaignAdvancedAnalytics(campaignId, companyId) {
  const cId = new mongoose.Types.ObjectId(campaignId);
  const coId = new mongoose.Types.ObjectId(companyId);

  const [confidenceAgg, dailyTrend, conversionAgg, utmAgg] = await Promise.all([
    CampaignLog.aggregate([
      { $match: { campaignId: cId, companyId: coId } },
      {
        $group: {
          _id: null,
          totalSent: { $sum: { $cond: [{ $in: ["$status", ["SENT", "OPENED", "CLICKED"]] }, 1, 0] } },
          uniqueOpens: { $sum: { $cond: [{ $gt: ["$openCount", 0] }, 1, 0] } },
          totalOpens: { $sum: { $ifNull: ["$openCount", 0] } },
          humanConfirmedOpens: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: ["$openCount", 0] },
                    { $in: ["$humanConfidence", ["HIGH", "MEDIUM"]] },
                    { $not: [{ $in: [{ $ifNull: ["$openIp", ""] }, ["imap", "imap-sync"]] }] },
                    { $ne: [{ $ifNull: ["$imapSyncMeta.source", ""] }, "imap_seen_legacy"] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          proxySuspectedOpens: { $sum: { $cond: [{ $and: [{ $gt: ["$openCount", 0] }, { $in: ["$humanConfidence", ["LOW_PROXY", "BOT_SUSPECTED"]] }] }, 1, 0] } },
          uniqueClicks: { $sum: { $cond: [{ $gt: ["$clickCount", 0] }, 1, 0] } },
          totalClicks: { $sum: { $ifNull: ["$clickCount", 0] } },
        },
      },
    ]),
    CampaignDailyStats.find({ campaignId: cId, companyId: coId }).sort({ dateStr: 1 }).lean(),
    CampaignEvent.aggregate([
      { $match: { campaignId: cId, companyId: coId, eventType: "CONVERSION" } },
      { $group: { _id: null, count: { $sum: 1 }, totalValue: { $sum: "$conversionValue" } } },
    ]),
    CampaignEvent.aggregate([
      { $match: { campaignId: cId, companyId: coId, utmSource: { $ne: "" } } },
      { $group: { _id: { source: "$utmSource", medium: "$utmMedium" }, visits: { $sum: 1 } } },
      { $sort: { visits: -1 } },
      { $limit: 10 },
    ]),
  ]);

  const summary = confidenceAgg[0] || {
    totalSent: 0,
    uniqueOpens: 0,
    totalOpens: 0,
    humanConfirmedOpens: 0,
    proxySuspectedOpens: 0,
    uniqueClicks: 0,
    totalClicks: 0,
  };
  const conv = conversionAgg[0] || { count: 0, totalValue: 0 };

  return {
    summary: {
      ...summary,
      conversions: conv.count,
      conversionValue: conv.totalValue,
      humanOpenRatePct: summary.totalSent > 0 ? Math.round((summary.humanConfirmedOpens / summary.totalSent) * 1000) / 10 : 0,
      uniqueCtrPct: summary.totalSent > 0 ? Math.round((summary.uniqueClicks / summary.totalSent) * 1000) / 10 : 0,
    },
    dailyTrend,
    utmSources: utmAgg.map((u) => ({ utmSource: u._id.source, utmMedium: u._id.medium, visits: u.visits })),
  };
}

module.exports = {
  classifyTrackingConfidence,
  recordTrackedEvent,
  getCampaignAdvancedAnalytics,
};
