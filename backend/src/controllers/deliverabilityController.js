const mongoose = require("mongoose");
const SenderDomain = require("../models/SenderDomain");
const SenderAccount = require("../models/SenderAccount");
const BounceEvent = require("../models/BounceEvent");
const SuppressionList = require("../models/SuppressionList");
const CampaignLog = require("../models/CampaignLog");
const { verifyDomainDns, recordBounceAndEnforceSafety } = require("../services/deliverabilityService");
const { checkSmtpProviderHealth } = require("../services/smtpProviderService");
const { AppError } = require("../utils/helpers");

async function getDeliverabilityOverview(req, res) {
  const companyId = new mongoose.Types.ObjectId(req.companyId);

  const [domains, accounts, bounceStats, logSummary, suppressionTotal, smtpHealth] = await Promise.all([
    SenderDomain.find({ companyId }).sort({ createdAt: -1 }).lean(),
    SenderAccount.find({ companyId }).sort({ isDefault: -1, createdAt: -1 }).lean(),
    BounceEvent.aggregate([
      { $match: { companyId } },
      { $group: { _id: "$bounceType", count: { $sum: 1 } } },
    ]),
    CampaignLog.aggregate([
      { $match: { companyId, channel: "email" } },
      {
        $group: {
          _id: null,
          totalSentAttempts: { $sum: 1 },
          smtpAccepted: { $sum: { $cond: [{ $in: ["$deliveryState", ["SMTP_ACCEPTED", "CONFIRMED_DELIVERED"]] }, 1, 0] } },
          confirmedDelivered: { $sum: { $cond: [{ $eq: ["$deliveryState", "CONFIRMED_DELIVERED"] }, 1, 0] } },
          suppressedBlocked: { $sum: { $cond: [{ $eq: ["$deliveryState", "SUPPRESSED"] }, 1, 0] } },
        },
      },
    ]),
    SuppressionList.countDocuments({ companyId }),
    checkSmtpProviderHealth(),
  ]);

  const bMap = bounceStats.reduce((acc, b) => ({ ...acc, [b._id]: b.count }), {});
  const logs = logSummary[0] || { totalSentAttempts: 0, smtpAccepted: 0, confirmedDelivered: 0, suppressedBlocked: 0 };
  const hardBounces = bMap.HARD || 0;
  const softBounces = bMap.SOFT || 0;
  const complaints = bMap.COMPLAINT || 0;
  const totalVol = logs.totalSentAttempts || 0;

  return res.json({
    success: true,
    data: {
      metrics: {
        sendingVolume: totalVol,
        smtpAcceptanceRatePct: totalVol > 0 ? Math.round((logs.smtpAccepted / totalVol) * 1000) / 10 : null,
        confirmedDeliveredCount: logs.confirmedDelivered,
        hardBounces,
        hardBounceRatePct: totalVol > 0 ? Math.round((hardBounces / totalVol) * 1000) / 10 : 0,
        softBounces,
        softBounceRatePct: totalVol > 0 ? Math.round((softBounces / totalVol) * 1000) / 10 : 0,
        complaints,
        suppressionTotal,
        suppressedBlockedAtDispatch: logs.suppressedBlocked,
      },
      smtpHealth,
      domains,
      accounts,
      safetyThresholdPct: Number(process.env.BOUNCE_SAFETY_THRESHOLD_PCT || 10),
    },
  });
}

async function listSenderDomains(req, res) {
  const domains = await SenderDomain.find({ companyId: req.companyId }).sort({ createdAt: -1 }).lean();
  return res.json({ success: true, data: { domains } });
}

async function addSenderDomain(req, res) {
  const domainRaw = String(req.body?.domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
  const dkimSelector = String(req.body?.dkimSelector || "selector1").trim() || "selector1";
  if (!domainRaw || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domainRaw)) {
    throw new AppError(400, "Enter a valid sending domain (e.g. notifications.example.com).");
  }

  let doc = await SenderDomain.findOne({ companyId: req.companyId, domain: domainRaw });
  if (!doc) {
    doc = await SenderDomain.create({ companyId: req.companyId, domain: domainRaw, dkimSelector });
  }
  const dnsResult = await verifyDomainDns(doc);
  Object.assign(doc, dnsResult);
  await doc.save();

  return res.status(201).json({ success: true, data: { domain: doc } });
}

async function checkSenderDomainDns(req, res) {
  const doc = await SenderDomain.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!doc) throw new AppError(404, "Sender domain not found.");
  const dnsResult = await verifyDomainDns(doc);
  Object.assign(doc, dnsResult);
  await doc.save();
  return res.json({ success: true, data: { domain: doc } });
}

async function deleteSenderDomain(req, res) {
  await SenderDomain.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
}

async function listSenderAccounts(req, res) {
  const accounts = await SenderAccount.find({ companyId: req.companyId }).sort({ isDefault: -1, createdAt: -1 }).lean();
  return res.json({ success: true, data: { accounts } });
}

async function addSenderAccount(req, res) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const displayName = String(req.body?.displayName || "Marketing Team").trim().slice(0, 120);
  const replyToEmail = String(req.body?.replyToEmail || "").trim().toLowerCase();
  const dailyQuota = Math.max(10, Math.min(100000, Number(req.body?.dailyQuota || 2000)));
  if (!email || !email.includes("@")) {
    throw new AppError(400, "Valid sender email address is required.");
  }

  const domainPart = email.split("@")[1];
  const matchedDomain = await SenderDomain.findOne({ companyId: req.companyId, domain: domainPart }).lean();

  const account = await SenderAccount.findOneAndUpdate(
    { companyId: req.companyId, email },
    {
      $set: {
        displayName,
        replyToEmail: replyToEmail || email,
        domainId: matchedDomain?._id || null,
        verified: Boolean(matchedDomain?.verified),
        dailyQuota,
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  return res.status(201).json({ success: true, data: { account } });
}

async function deleteSenderAccount(req, res) {
  await SenderAccount.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
}

async function listBounces(req, res) {
  const bounces = await BounceEvent.find({ companyId: req.companyId })
    .sort({ occurredAt: -1 })
    .limit(200)
    .lean();
  return res.json({ success: true, data: { bounces } });
}

async function recordManualBounce(req, res) {
  const { email, bounceType = "HARD", diagnosticCode = "", campaignId = null } = req.body || {};
  if (!email) throw new AppError(400, "Email address required.");
  const result = await recordBounceAndEnforceSafety(req.companyId, {
    campaignId,
    email,
    bounceType,
    diagnosticCode: diagnosticCode || "Recorded via Deliverability Center",
    source: "manual_or_webhook",
  });
  return res.status(201).json({ success: true, data: result });
}

module.exports = {
  getDeliverabilityOverview,
  listSenderDomains,
  addSenderDomain,
  checkSenderDomainDns,
  deleteSenderDomain,
  listSenderAccounts,
  addSenderAccount,
  deleteSenderAccount,
  listBounces,
  recordManualBounce,
};
