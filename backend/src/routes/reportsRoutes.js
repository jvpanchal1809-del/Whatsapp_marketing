const express = require("express");
const mongoose = require("mongoose");
const Contact = require("../models/Contact");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");
const BounceEvent = require("../models/BounceEvent");
const Lead = require("../models/Lead");
const AutomationWorkflow = require("../models/AutomationWorkflow");
const ReplyThread = require("../models/ReplyThread");
const CampaignEvent = require("../models/CampaignEvent");
const SuppressionList = require("../models/SuppressionList");
const { authenticate, authorizeRoles, requireCompany } = require("../middleware/authMiddleware");
const {
  REPORT_CATALOG,
  generateReportDataset,
  buildReportCsv,
  buildReportXlsxBuffer,
  buildReportPdfBuffer,
} = require("../services/reportExportService");

const router = express.Router();

router.use(
  authenticate,
  authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "ANALYST", "READ_ONLY"),
  requireCompany
);

function parseDateRange(from, to) {
  const range = {};
  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      range.$lte = d;
    }
  }
  return Object.keys(range).length ? range : null;
}

const SMTP_ACCEPTED_EVIDENCE_EXPR = {
  $or: [
    { $in: ["$deliveryState", ["SMTP_ACCEPTED", "CONFIRMED_DELIVERED"]] },
    {
      $and: [
        { $in: ["$status", ["SENT", "OPENED", "CLICKED"]] },
        { $ne: [{ $ifNull: ["$messageId", ""] }, ""] },
        { $ne: ["$messageId", "dev-mock-id"] },
      ],
    },
  ],
};

router.get("/overview", async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const dateFilter = parseDateRange(req.query.from, req.query.to);
  const channelFilter = req.query.channel && ["email", "whatsapp", "both"].includes(req.query.channel) ? req.query.channel : null;
  const campaignIdFilter = req.query.campaignId && mongoose.isValidObjectId(req.query.campaignId)
    ? new mongoose.Types.ObjectId(req.query.campaignId)
    : null;

  const campaignMatch = { companyId };
  if (dateFilter) campaignMatch.createdAt = dateFilter;
  if (channelFilter) campaignMatch.channel = channelFilter;
  if (campaignIdFilter) campaignMatch._id = campaignIdFilter;

  const logMatch = {
    companyId,
    channel: "email",
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(campaignIdFilter ? { campaignId: campaignIdFilter } : {}),
  };

  const [
    totalContacts,
    activeSubscribers,
    suppressedCount,
    totalCampaigns,
    scheduledCampaigns,
    activeWorkflows,
    qualifiedLeads,
    conversions,
    repliesCount,
    emailLogsAgg,
  ] = await Promise.all([
    Contact.countDocuments({ companyId, deletedAt: null }),
    Contact.countDocuments({ companyId, deletedAt: null, consentStatus: "OPTED_IN" }),
    SuppressionList.countDocuments({ companyId }),
    Campaign.countDocuments(campaignMatch),
    Campaign.countDocuments({ ...campaignMatch, status: "SCHEDULED" }),
    AutomationWorkflow.countDocuments({ companyId, status: "PUBLISHED" }),
    Lead.countDocuments({ companyId, archivedAt: null, ...(dateFilter ? { createdAt: dateFilter } : {}) }),
    CampaignEvent.countDocuments({ companyId, eventType: "CONVERSION", ...(dateFilter ? { occurredAt: dateFilter } : {}) }),
    ReplyThread.countDocuments({
      companyId,
      isAutoReply: false,
      ...(campaignIdFilter ? { campaignId: campaignIdFilter } : {}),
      ...(dateFilter ? { createdAt: dateFilter } : {}),
    }),
    CampaignLog.aggregate([
      { $match: logMatch },
      {
        $group: {
          _id: null,
          smtpAccepted: { $sum: { $cond: [SMTP_ACCEPTED_EVIDENCE_EXPR, 1, 0] } },
          legacyUnknownState: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $not: [SMTP_ACCEPTED_EVIDENCE_EXPR] },
                    { $in: ["$status", ["SENT", "OPENED", "CLICKED"]] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          confirmedDelivered: { $sum: { $cond: [{ $eq: ["$deliveryState", "CONFIRMED_DELIVERED"] }, 1, 0] } },
          uniqueOpens: { $sum: { $cond: [{ $gt: ["$openCount", 0] }, 1, 0] } },
          uniqueClicks: { $sum: { $cond: [{ $gt: ["$clickCount", 0] }, 1, 0] } },
          bounced: { $sum: { $cond: [{ $eq: ["$deliveryState", "BOUNCED"] }, 1, 0] } },
          unsubscribed: { $sum: { $cond: [{ $ne: ["$unsubscribedAt", null] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const l = emailLogsAgg[0] || {
    smtpAccepted: 0,
    legacyUnknownState: 0,
    confirmedDelivered: 0,
    uniqueOpens: 0,
    uniqueClicks: 0,
    bounced: 0,
    unsubscribed: 0,
  };

  return res.json({
    success: true,
    data: {
      kpis: {
        totalContacts,
        activeSubscribers,
        suppressedCount,
        totalCampaigns,
        scheduledCampaigns,
        activeWorkflows,
        qualifiedLeads,
        conversions,
        repliesCount,
        emailsAccepted: l.smtpAccepted,
        legacyUnknownDeliveryState: l.legacyUnknownState,
        confirmedDeliveries: l.confirmedDelivered > 0 ? l.confirmedDelivered : null, // null distinguishes unavailable webhook receipt vs 0
        uniqueOpens: l.uniqueOpens,
        uniqueClicks: l.uniqueClicks,
        bounceRatePct: l.smtpAccepted > 0 ? Math.round((l.bounced / l.smtpAccepted) * 1000) / 10 : 0,
        unsubscribeRatePct: l.smtpAccepted > 0 ? Math.round((l.unsubscribed / l.smtpAccepted) * 1000) / 10 : 0,
        replyRatePct: l.smtpAccepted > 0 ? Math.round((repliesCount / l.smtpAccepted) * 1000) / 10 : 0,
      },
      formulas: {
        emailsAccepted: "Logs in SMTP_ACCEPTED/CONFIRMED_DELIVERED OR legacy SENT/OPENED/CLICKED with non-mock Message-ID",
        bounceRatePct: "Bounced Logs / SMTP Accepted Logs * 100",
        unsubscribeRatePct: "Unsubscribed Logs / SMTP Accepted Logs * 100",
        replyRatePct: "Non-Auto Reply Threads / SMTP Accepted Logs * 100",
      },
    },
  });
});

router.get("/charts", async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const dateFilter = parseDateRange(req.query.from, req.query.to);
  const channelFilter = req.query.channel && ["email", "whatsapp", "both"].includes(req.query.channel) ? req.query.channel : null;
  const campaignIdFilter = req.query.campaignId && mongoose.isValidObjectId(req.query.campaignId)
    ? new mongoose.Types.ObjectId(req.query.campaignId)
    : null;

  const sinceDefault = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const logMatch = {
    companyId,
    createdAt: dateFilter || { $gte: sinceDefault },
    ...(channelFilter && channelFilter !== "both" ? { channel: channelFilter } : {}),
    ...(campaignIdFilter ? { campaignId: campaignIdFilter } : {}),
  };
  const campaignMatch = {
    companyId,
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(channelFilter ? { channel: channelFilter } : {}),
    ...(campaignIdFilter ? { _id: campaignIdFilter } : {}),
  };

  const [dailyRaw, statusRaw, funnelRaw, replyCount] = await Promise.all([
    CampaignLog.aggregate([
      { $match: logMatch },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          sent: { $sum: { $cond: [SMTP_ACCEPTED_EVIDENCE_EXPR, 1, 0] } },
          opens: { $sum: { $cond: [{ $gt: ["$openCount", 0] }, 1, 0] } },
          clicks: { $sum: { $cond: [{ $gt: ["$clickCount", 0] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $in: ["$status", ["FAILED", "BOUNCED"]] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 45 },
    ]),
    Campaign.aggregate([
      { $match: campaignMatch },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    CampaignLog.aggregate([
      {
        $match: {
          companyId,
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(campaignIdFilter ? { campaignId: campaignIdFilter } : {}),
        },
      },
      {
        $group: {
          _id: null,
          targeted: { $sum: 1 },
          accepted: { $sum: { $cond: [SMTP_ACCEPTED_EVIDENCE_EXPR, 1, 0] } },
          opened: { $sum: { $cond: [{ $gt: ["$openCount", 0] }, 1, 0] } },
          clicked: { $sum: { $cond: [{ $gt: ["$clickCount", 0] }, 1, 0] } },
        },
      },
    ]),
    ReplyThread.countDocuments({
      companyId,
      isAutoReply: false,
      ...(campaignIdFilter ? { campaignId: campaignIdFilter } : {}),
      ...(dateFilter ? { createdAt: dateFilter } : {}),
    }),
  ]);

  const f = funnelRaw[0] || { targeted: 0, accepted: 0, opened: 0, clicked: 0 };
  return res.json({
    success: true,
    data: {
      dailySeries: dailyRaw.map((d) => ({
        date: d._id,
        sent: d.sent,
        opens: d.opens,
        clicks: d.clicks,
        failed: d.failed,
      })),
      statusBreakdown: statusRaw.map((s) => ({ status: s._id || "UNKNOWN", count: s.count })),
      funnelStages: [
        { stage: "Targeted Logs", count: f.targeted },
        { stage: "SMTP Accepted", count: f.accepted },
        { stage: "Observed Opens", count: f.opened },
        { stage: "Unique Clicks", count: f.clicked },
        { stage: "Human Replies", count: replyCount },
      ],
    },
  });
});

router.get("/campaigns", async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const dateFilter = parseDateRange(req.query.from, req.query.to);
  const match = { companyId };
  if (dateFilter) match.createdAt = dateFilter;
  if (req.query.channel && ["email", "whatsapp", "both"].includes(req.query.channel)) {
    match.channel = req.query.channel;
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));

  const [rows, total] = await Promise.all([
    Campaign.find(match)
      .select("campaignName channel status folder metrics scheduledAt completedAt createdAt")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Campaign.countDocuments(match),
  ]);

  return res.json({ success: true, data: { campaigns: rows, pagination: { page, limit, total } } });
});

router.get("/data", async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const dataset = await generateReportDataset(req.companyId, req.query.report || "campaigns", {
    from: req.query.from,
    to: req.query.to,
    channel: req.query.channel,
    campaignId: req.query.campaignId,
    page,
    limit,
  });
  return res.json({
    success: true,
    data: {
      ...dataset,
      catalog: REPORT_CATALOG,
      pagination: { page, limit, total: dataset.totalCount },
    },
  });
});

router.get("/export.csv", async (req, res) => {
  const dataset = await generateReportDataset(req.companyId, req.query.report || "campaigns", {
    from: req.query.from,
    to: req.query.to,
    channel: req.query.channel,
    campaignId: req.query.campaignId,
  });
  const csv = buildReportCsv(dataset);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="enterprise-${dataset.reportKey}-report.csv"`);
  return res.send(csv);
});

router.get("/export.xlsx", async (req, res) => {
  const dataset = await generateReportDataset(req.companyId, req.query.report || "campaigns", {
    from: req.query.from,
    to: req.query.to,
    channel: req.query.channel,
    campaignId: req.query.campaignId,
  });
  const buffer = await buildReportXlsxBuffer(dataset);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="enterprise-${dataset.reportKey}-report.xlsx"`);
  return res.send(Buffer.from(buffer));
});

router.get("/export.pdf", async (req, res) => {
  const dataset = await generateReportDataset(req.companyId, req.query.report || "campaigns", {
    from: req.query.from,
    to: req.query.to,
    channel: req.query.channel,
    campaignId: req.query.campaignId,
  });
  const buffer = await buildReportPdfBuffer(dataset);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="enterprise-${dataset.reportKey}-report.pdf"`);
  return res.send(buffer);
});

module.exports = router;
