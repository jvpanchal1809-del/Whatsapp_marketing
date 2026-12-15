const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Company = require("../models/Company");
const Contact = require("../models/Contact");
const CrmTask = require("../models/CrmTask");
const Lead = require("../models/Lead");
const Message = require("../models/Message");
const User = require("../models/User");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");
const CampaignEvent = require("../models/CampaignEvent");
const ReplyThread = require("../models/ReplyThread");
const WorkflowExecution = require("../models/WorkflowExecution");
const SuppressionList = require("../models/SuppressionList");
const SenderDomain = require("../models/SenderDomain");
const { getIntegrationsReadinessStatus } = require("../services/integrationHealthService");
const { AppError, normalizeEmail } = require("../utils/helpers");
const { seedStarterTemplates } = require("../services/templateSeedService");
const { formatConversationPayload } = require("../services/crmWebhookService");

function dateRange(query) {
  const now = new Date();
  if (query.startDate && query.endDate) {
    const parsedStart = new Date(`${String(query.startDate).slice(0, 10)}T00:00:00.000Z`);
    const parsedEnd = new Date(`${String(query.endDate).slice(0, 10)}T23:59:59.999Z`);
    if (!Number.isNaN(parsedStart.getTime()) && !Number.isNaN(parsedEnd.getTime())) {
      const [start, end] = parsedStart <= parsedEnd ? [parsedStart, parsedEnd] : [parsedEnd, parsedStart];
      const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)));
      return { days: diffDays, start, end, isCustom: true, startDate: String(query.startDate).slice(0, 10), endDate: String(query.endDate).slice(0, 10) };
    }
  }
  const days = Number.parseInt(query.days, 10);
  const range = [1, 3, 7, 30, 90].includes(days) ? days : 1;
  const start = new Date();
  if (range === 1) {
    start.setHours(0, 0, 0, 0);
  } else {
    start.setDate(start.getDate() - range);
  }
  return { days: range, start, end: now, isCustom: false };
}

async function companyDashboard(req, res) {
  const { days, start, end, isCustom, startDate, endDate } = dateRange(req.query);
  const dateFilter = { $gte: start, $lte: end };
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const [
    contacts,
    newContacts,
    optedIn,
    verified,
    leads,
    openTasks,
    outboundMessages,
    failedMessages,
    recentMessages,
    recentTasks,
  ] = await Promise.all([
    Contact.countDocuments({ companyId, deletedAt: null }),
    Contact.countDocuments({ companyId, deletedAt: null, createdAt: dateFilter }),
    Contact.countDocuments({ companyId, deletedAt: null, consentStatus: "OPTED_IN" }),
    Contact.countDocuments({ companyId, deletedAt: null, whatsappValid: true }),
    Lead.aggregate([
      { $match: { companyId, archivedAt: null } },
      { $group: { _id: "$stage", count: { $sum: 1 }, value: { $sum: "$value" } } },
    ]),
    CrmTask.countDocuments({ companyId, archivedAt: null, status: "OPEN" }),
    Message.countDocuments({ companyId, direction: "OUTBOUND", createdAt: dateFilter }),
    Message.countDocuments({ companyId, direction: "OUTBOUND", status: "FAILED", createdAt: dateFilter }),
    Message.find({ companyId, direction: "OUTBOUND", createdAt: dateFilter })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate("contactId", "name phone")
      .select("content status templateName providerMessageId providerStatus createdAt contactId"),
    CrmTask.find({ companyId, archivedAt: null, status: "OPEN" })
      .sort({ dueAt: 1, createdAt: -1 })
      .limit(5)
      .populate("leadId", "title")
      .populate("assignedAgentId", "name")
      .select("title dueAt leadId assignedAgentId"),
  ]);
  const leadCounts = Object.fromEntries(leads.map((item) => [item._id, item.count]));
  const totalLeadValue = leads.reduce((total, item) => total + item.value, 0);

  // Extended Marketing Command Center data (all derived from actual DB queries)
  const [
    suppressedCount,
    campaignStatusAgg,
    upcomingCampaigns,
    topCampaigns,
    recentCampaigns,
    recentLeads,
    recentReplies,
    unreadRepliesCount,
    pendingApprovalCount,
    recentWorkflowRuns,
    failedWorkflowRunsCount,
    verifiedDomainsCount,
    emailMetricsAgg,
    conversionsCount,
    activityTrendAgg,
    integrations,
  ] = await Promise.all([
    SuppressionList.countDocuments({ companyId }),
    Campaign.aggregate([
      { $match: { companyId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Campaign.find({ companyId, status: { $in: ["SCHEDULED", "PENDING_APPROVAL"] } })
      .sort({ scheduledAt: 1, createdAt: -1 })
      .limit(5)
      .select("campaignName channel status scheduledAt metrics.totalRecipients")
      .lean(),
    Campaign.find({ companyId, "metrics.successCount": { $gt: 0 }, campaignName: { $not: /\btest\b/i } })
      .sort({ "metrics.clickCount": -1, "metrics.openCount": -1, createdAt: -1 })
      .limit(5)
      .select("campaignName channel status metrics completedAt scheduledAt createdAt")
      .lean(),
    Campaign.find({ companyId, campaignName: { $not: /\btest\b/i } })
      .sort({ completedAt: -1, createdAt: -1 })
      .limit(6)
      .select("campaignName channel status metrics completedAt scheduledAt createdAt")
      .lean(),
    Lead.find({ companyId, archivedAt: null })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate("contactId", "name email phone")
      .select("title stage source value contactId createdAt")
      .lean(),
    ReplyThread.find({ companyId, isAutoReply: false })
      .sort({ lastMessageAt: -1 })
      .limit(5)
      .populate("contactId", "name email")
      .select("fromEmail subject status unread lastMessageAt")
      .lean(),
    ReplyThread.countDocuments({ companyId, isAutoReply: false, unread: true }),
    Campaign.countDocuments({ companyId, status: "PENDING_APPROVAL" }),
    WorkflowExecution.find({ companyId })
      .sort({ updatedAt: -1 })
      .limit(5)
      .populate("workflowId", "name")
      .populate("contactId", "name email")
      .select("workflowId contactId status stepsExecuted exitReason updatedAt")
      .lean(),
    WorkflowExecution.countDocuments({ companyId, status: "FAILED" }),
    SenderDomain.countDocuments({ companyId, spfValid: true, dkimValid: true }),
    CampaignLog.aggregate([
      { $match: { companyId, channel: "email", createdAt: dateFilter } },
      {
        $group: {
          _id: null,
          smtpAccepted: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $in: ["$deliveryState", ["SMTP_ACCEPTED", "CONFIRMED_DELIVERED"]] },
                    {
                      $and: [
                        { $in: ["$status", ["SENT", "OPENED", "CLICKED"]] },
                        { $gt: [{ $strLenCP: { $ifNull: ["$messageId", ""] } }, 0] },
                        { $ne: ["$messageId", "dev-mock-id"] },
                      ],
                    },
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
        },
      },
    ]),
    CampaignEvent.countDocuments({ companyId, eventType: "CONVERSION", occurredAt: dateFilter }),
    CampaignLog.aggregate([
      { $match: { companyId, createdAt: dateFilter } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          sent: { $sum: { $cond: [{ $in: ["$status", ["SENT", "OPENED", "CLICKED"]] }, 1, 0] } },
          opens: { $sum: { $cond: [{ $gt: ["$openCount", 0] }, 1, 0] } },
          clicks: { $sum: { $cond: [{ $gt: ["$clickCount", 0] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    getIntegrationsReadinessStatus(companyId).catch(() => null),
  ]);

  const em = emailMetricsAgg[0] || { smtpAccepted: 0, confirmedDelivered: 0, uniqueOpens: 0, uniqueClicks: 0, bounced: 0 };
  const statusMap = Object.fromEntries(campaignStatusAgg.map((s) => [s._id, s.count]));
  const activeCampaignsCount = (statusMap.PENDING || 0) + (statusMap.PROCESSING || 0) + (statusMap.QUEUED || 0);
  const scheduledCampaignsCount = statusMap.SCHEDULED || 0;
  const bounceRatePct = em.smtpAccepted > 0 ? Math.round((em.bounced / em.smtpAccepted) * 1000) / 10 : 0;

  const insights = [];
  if (bounceRatePct >= 5) {
    insights.push({
      id: "high-bounce",
      severity: "warning",
      title: `Bounce rate at ${bounceRatePct}%`,
      detail: `${em.bounced} bounced email(s) detected in this period. Inspect Deliverability & Suppression.`,
      actionLabel: "Open Deliverability",
      to: "/deliverability",
    });
  }
  if (pendingApprovalCount > 0) {
    insights.push({
      id: "pending-approvals",
      severity: "info",
      title: `${pendingApprovalCount} campaign(s) awaiting approval`,
      detail: "Review and approve pending broadcasts before dispatch.",
      actionLabel: "Review Campaigns",
      to: "/campaigns",
    });
  }
  if (unreadRepliesCount > 0) {
    insights.push({
      id: "unread-replies",
      severity: "info",
      title: `${unreadRepliesCount} unread customer reply thread(s)`,
      detail: "Respond promptly in the Unified Email Reply Inbox.",
      actionLabel: "Open Reply Inbox",
      to: "/email-inbox",
    });
  }
  if (failedWorkflowRunsCount > 0) {
    insights.push({
      id: "failed-workflows",
      severity: "error",
      title: `${failedWorkflowRunsCount} automation run(s) require attention`,
      detail: "Inspect failed executions inside Marketing Automation.",
      actionLabel: "Inspect Automation",
      to: "/automation",
    });
  }

  return res.json({
    success: true,
    data: {
      periodDays: days,
      isCustomRange: Boolean(isCustom),
      startDate: startDate || start.toISOString().slice(0, 10),
      endDate: endDate || end.toISOString().slice(0, 10),
      metrics: {
        contacts,
        newContacts,
        optedIn,
        suppressedCount,
        verified,
        outboundMessages,
        failedMessages,
        openTasks,
        activeCampaigns: activeCampaignsCount,
        scheduledCampaigns: scheduledCampaignsCount,
        smtpAccepted: em.smtpAccepted,
        confirmedDeliveries: em.confirmedDelivered > 0 ? em.confirmedDelivered : null,
        uniqueOpens: em.uniqueOpens,
        uniqueClicks: em.uniqueClicks,
        humanReplies: recentReplies.length,
        unreadReplies: unreadRepliesCount,
        conversions: conversionsCount,
        bounceRatePct,
        leads: Object.values(leadCounts).reduce((total, count) => total + count, 0),
        openLeads: ["NEW", "CONTACTED", "QUALIFIED"].reduce((total, stage) => total + (leadCounts[stage] || 0), 0),
        wonLeads: leadCounts.WON || 0,
        totalLeadValue,
      },
      recentMessages,
      upcomingTasks: recentTasks,
      commandCenter: {
        statusDistribution: campaignStatusAgg.map((s) => ({ status: s._id || "UNKNOWN", count: s.count })),
        activityTrend: activityTrendAgg.map((d) => ({ date: d._id, sent: d.sent, opens: d.opens, clicks: d.clicks })),
        upcomingCampaigns,
        topCampaigns,
        recentCampaigns,
        recentLeads,
        recentReplies,
        verifiedDomainsCount,
        recentWorkflowRuns,
        insights,
        integrations: integrations
          ? [
              { key: "smtp", label: "SMTP Transport", status: integrations.smtp?.status || "DISCONNECTED", detail: integrations.smtp?.reason || "Configured SMTP" },
              { key: "imap", label: "IMAP Replies", status: integrations.imap?.status || "DISCONNECTED", detail: integrations.imap?.reason || "Reply mailbox sync" },
              { key: "crmBusiness", label: "CRM_Business", status: integrations.crmBusiness?.status || "DISCONNECTED", detail: (integrations.crmBusiness?.missingEnvVars || []).join(", ") || "Webhook sync" },
              { key: "gyanviAi", label: "Gyanvi AI", status: integrations.gyanviAi?.status || "LOCAL_FALLBACK", detail: integrations.gyanviAi?.reason || "Marketing assistant" },
            ]
          : [],
      },
    },
  });
}

async function platformOverview(req, res) {
  const [companies, activeCompanies, owners, agents, admins, contacts, messages, tasks] = await Promise.all([
    Company.countDocuments(),
    Company.countDocuments({ status: "ACTIVE" }),
    User.countDocuments({ role: "COMPANY_OWNER" }),
    User.countDocuments({ role: "AGENT" }),
    User.countDocuments({ role: "COMPANY_ADMIN" }),
    Contact.countDocuments({ deletedAt: null }),
    Message.countDocuments({ direction: "OUTBOUND" }),
    CrmTask.countDocuments({ archivedAt: null, status: "OPEN" }),
  ]);
  return res.json({
    success: true,
    data: { companies, activeCompanies, blockedCompanies: companies - activeCompanies, owners, admins, agents, contacts, outboundMessages: messages, openTasks: tasks },
  });
}

async function listCompanies(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const filter = search ? { name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : {};
  const [companies, total] = await Promise.all([
    Company.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Company.countDocuments(filter),
  ]);
  const companyIds = companies.map((company) => company._id);
  const [owners, users, contacts] = await Promise.all([
    User.find({ companyId: { $in: companyIds }, role: "COMPANY_OWNER" }).select("companyId name email").lean(),
    User.aggregate([
      { $match: { companyId: { $in: companyIds }, status: "ACTIVE" } },
      { $group: { _id: "$companyId", count: { $sum: 1 } } },
    ]),
    Contact.aggregate([
      { $match: { companyId: { $in: companyIds }, deletedAt: null } },
      { $group: { _id: "$companyId", count: { $sum: 1 } } },
    ]),
  ]);
  const ownerByCompany = new Map(owners.map((owner) => [String(owner.companyId), owner]));
  const userCounts = new Map(users.map((row) => [String(row._id), row.count]));
  const contactCounts = new Map(contacts.map((row) => [String(row._id), row.count]));
  return res.json({
    success: true,
    data: {
      companies: companies.map((company) => {
        const owner = ownerByCompany.get(String(company._id));
        return {
          id: String(company._id),
          name: company.name,
          status: company.status,
          createdAt: company.createdAt,
          owner: owner ? { name: owner.name, email: owner.email } : null,
          users: userCounts.get(String(company._id)) || 0,
          contacts: contactCounts.get(String(company._id)) || 0,
        };
      }),
      page,
      limit,
      total,
    },
  });
}

async function updateCompanyStatus(req, res) {
  if (!mongoose.isValidObjectId(req.params.companyId)) throw new AppError(404, "Company was not found.");
  const { status } = req.body || {};
  if (!["ACTIVE", "BLOCKED"].includes(status)) {
    throw new AppError(400, "Company status must be ACTIVE or BLOCKED.");
  }
  const company = await Company.findByIdAndUpdate(
    req.params.companyId,
    { $set: { status } },
    { new: true, runValidators: true },
  ).select("name status createdAt");
  if (!company) throw new AppError(404, "Company was not found.");
  return res.json({ success: true, data: { company } });
}

async function createCompany(req, res) {
  const { companyName, ownerName, email, phone, password } = req.body || {};

  if (typeof companyName !== "string" || companyName.trim().length < 2 || companyName.trim().length > 120) {
    throw new AppError(400, "Company name must be between 2 and 120 characters.");
  }
  if (typeof ownerName !== "string" || ownerName.trim().length < 2 || ownerName.trim().length > 120) {
    throw new AppError(400, "Owner name must be between 2 and 120 characters.");
  }
  if (typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new AppError(400, "A valid email address is required.");
  }
  if (typeof phone !== "string" || !/^\+?[0-9().\-\s]{7,32}$/.test(phone.trim()) || phone.replace(/\D/g, "").length < 7) {
    throw new AppError(400, "A valid phone number is required.");
  }
  if (typeof password !== "string" || password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError(400, "Password must be at least 6 characters and no more than 72 bytes.");
  }

  const normalized = normalizeEmail(email);
  const existingUser = await User.exists({ email: normalized });
  if (existingUser) {
    throw new AppError(409, "An account with this email already exists.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  let company;
  let user;

  try {
    company = await Company.create({
      name: companyName.trim(),
      status: "ACTIVE",
    });

    user = await User.create({
      name: ownerName.trim(),
      email: normalized,
      phone: phone.trim(),
      passwordHash,
      role: "COMPANY_OWNER",
      companyId: company._id,
      status: "ACTIVE",
    });

    try {
      await seedStarterTemplates(company._id, user._id);
    } catch (seedErr) {
      console.warn("Could not seed starter templates for new company:", seedErr.message);
    }

    return res.status(201).json({
      success: true,
      message: "Company workspace and owner account created successfully.",
      data: {
        company: {
          id: String(company._id),
          name: company.name,
          status: company.status,
          createdAt: company.createdAt,
          owner: {
            id: String(user._id),
            name: user.name,
            email: user.email,
            phone: user.phone,
          },
        },
      },
    });
  } catch (error) {
    if (company && !user) {
      try {
        await Company.deleteOne({ _id: company._id });
      } catch (_) {}
    }
    if (error.code === 11000) {
      throw new AppError(409, "An account with this email already exists.");
    }
    throw error;
  }
}

async function listPlatformConversations(req, res) {
  const { companyId, stage, interest, search, limit = 200 } = req.query;
  const filter = {
    archivedAt: null,
    $or: [
      { "conversationTranscript.0": { $exists: true } },
      { templateName: { $ne: "" } },
      { sourceGroup: { $ne: "" } },
      { chatInterest: { $ne: "" } },
    ],
  };

  if (companyId && mongoose.Types.ObjectId.isValid(companyId)) {
    filter.companyId = new mongoose.Types.ObjectId(companyId);
  }
  if (stage && typeof stage === "string" && stage.trim()) {
    filter.stage = stage.trim().toUpperCase();
  }
  if (interest && typeof interest === "string" && interest.trim()) {
    filter.chatInterest = interest.trim().toUpperCase();
  }

  const maxLimit = Math.min(500, Math.max(1, parseInt(limit, 10) || 200));
  const [leads, companies] = await Promise.all([
    Lead.find(filter)
      .sort({ createdAt: -1 })
      .limit(maxLimit)
      .populate("companyId", "name")
      .populate("contactId", "name phone email groups")
      .populate("assignedAgentId", "name email")
      .lean(),
    Company.find({}).select("name").sort({ name: 1 }).lean(),
  ]);

  let conversations = leads.map((lead) =>
    formatConversationPayload({
      lead,
      contact: lead.contactId || {},
    })
  );

  if (search && typeof search === "string" && search.trim()) {
    const q = search.trim().toLowerCase();
    conversations = conversations.filter((item) =>
      [
        item.customer?.name,
        item.customer?.email,
        item.customer?.phone,
        item.location,
        item.city,
        item.templateName,
        item.sourceGroup,
        item.notes,
        item.company?.name,
        item.assignedAgent?.name,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    );
  }

  return res.json({
    success: true,
    data: {
      count: conversations.length,
      roleScope: "SUPER_ADMIN",
      companies: companies.map((c) => ({ id: String(c._id), name: c.name })),
      conversations,
    },
  });
}

module.exports = { companyDashboard, createCompany, listCompanies, listPlatformConversations, platformOverview, updateCompanyStatus };
