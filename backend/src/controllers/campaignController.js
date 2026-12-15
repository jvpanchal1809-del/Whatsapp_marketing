const mongoose = require("mongoose");
const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignLog = require("../models/CampaignLog");
const CampaignVersion = require("../models/CampaignVersion");
const Company = require("../models/Company");
const Contact = require("../models/Contact");
const EmailTemplate = require("../models/EmailTemplate");
const { resolveAudience, countAudience } = require("../services/audienceService");
const emailService = require("../services/emailService");
const whatsappDispatcher = require("../services/whatsappDispatcher");
const { filterSuppressedRecipients } = require("../services/suppressionService");
const { assertCampaignTransition } = require("../services/campaignStateService");
const { runCampaignPreflight } = require("../services/campaignPreflightService");
const { getCampaignAdvancedAnalytics } = require("../services/analyticsEventService");
const { recordCampaignVersion, createBatchesForCampaign } = require("../services/campaignBatchBuilder");
const { resolveEffectiveCampaignPolicy } = require("../services/sendingPolicyService");
const {
  buildDefault4LayerPreset,
  normalizeFollowUpSequence,
  evaluateFollowUpCohort,
  spawnFollowUpWave,
} = require("../services/campaignFollowUpService");
const {
  DEFAULT_TIMEZONE,
  isValidIanaTimezone,
  normalizeTimezone,
  computeNextFutureOccurrence,
} = require("../services/timezoneService");
const { AppError, getPublicBaseUrl } = require("../utils/helpers");

function normalizeRecurrenceConfig(raw = {}, anchorDate = new Date(), campaignTz = DEFAULT_TIMEZONE) {
  const freq = String(raw?.frequency || "NONE").toUpperCase();
  if (!["NONE", "DAILY", "WEEKLY", "MONTHLY", "CUSTOM"].includes(freq)) {
    throw new AppError(400, "Recurrence frequency must be NONE, DAILY, WEEKLY, MONTHLY, or CUSTOM.");
  }
  if (freq === "NONE") {
    return { frequency: "NONE", intervalDays: 1, nextRunAt: null, paused: false };
  }
  const intervalDays = Math.max(1, Number.parseInt(raw.intervalDays, 10) || 1);
  const startDate = raw.startDate ? new Date(raw.startDate) : new Date(anchorDate);
  if (Number.isNaN(startDate.getTime())) throw new AppError(400, "Invalid recurrence start date.");
  const endDate = raw.endDate ? new Date(raw.endDate) : null;
  if (endDate && Number.isNaN(endDate.getTime())) throw new AppError(400, "Invalid recurrence end date.");
  if (endDate && endDate <= startDate) throw new AppError(400, "Recurrence end date must be after start date.");
  const maxOccurrences = Math.max(0, Number.parseInt(raw.maxOccurrences, 10) || 0);

  const nextRunAt = computeNextFutureOccurrence(startDate, { frequency: freq, intervalDays, endDate }, campaignTz, anchorDate);
  return {
    frequency: freq,
    intervalDays,
    startDate,
    endDate,
    maxOccurrences,
    occurrenceCount: 0,
    nextRunAt,
    paused: false,
    cancelledAt: null,
    missedPolicy: "SKIP_MISSED",
  };
}

/**
 * Creates and queues a new campaign with 50-item batch chunking
 */
async function createCampaign(req, res) {
  const {
    campaignName,
    channel,
    audienceFilter = {},
    emailConfig = {},
    whatsappConfig = {},
    scheduledAt,
    objective = "LEAD_GENERATION",
    folder = "General",
    tags = [],
    quietHours = { enabled: false, startHour: 21, endHour: 8 },
    frequencyCap = { maxPerDay: 0 },
    recurrence = { frequency: "NONE", intervalDays: 1 },
    timezoneConfig = {},
    followUpSequence = [],
    requireApproval = false,
    saveAsDraft = false,
  } = req.body;

  if (!campaignName || typeof campaignName !== "string" || campaignName.trim().length < 2) {
    throw new AppError(400, "Campaign name must be at least 2 characters.");
  }

  if (!["email", "whatsapp", "both"].includes(channel)) {
    throw new AppError(400, "Channel must be 'email', 'whatsapp', or 'both'.");
  }

  // Channel-specific validations
  if (channel === "email" || channel === "both") {
    if (!emailConfig.subject || !emailConfig.subject.trim()) {
      throw new AppError(400, "Email subject is required.");
    }
    if (!emailConfig.htmlMessage && !emailConfig.plainText) {
      throw new AppError(400, "Email message body is required.");
    }
  }

  if (channel === "whatsapp" || channel === "both") {
    const isDirect = whatsappConfig.dispatchMode === "DIRECT_MESSAGE";
    if (isDirect) {
      const msg = whatsappConfig.customMessage || whatsappConfig.message;
      if (!msg || typeof msg !== "string" || !msg.trim()) {
        throw new AppError(400, "WhatsApp custom message text is required for direct broadcast.");
      }
    } else {
      if (!whatsappConfig.templateName && !whatsappConfig.templateId) {
        throw new AppError(400, "Select an approved WhatsApp template.");
      }
    }
  }

  // Check schedule validity
  let isScheduled = false;
  let parsedScheduledAt = null;
  if (scheduledAt) {
    parsedScheduledAt = new Date(scheduledAt);
    if (Number.isNaN(parsedScheduledAt.getTime()) || parsedScheduledAt <= new Date()) {
      throw new AppError(400, "Scheduled send time must be a future date.");
    }
    isScheduled = true;
  }

  const companyDoc = await Company.findById(req.companyId).select("defaultTimezone sendingPolicies").lean();
  if (timezoneConfig?.campaignTimezone && !isValidIanaTimezone(timezoneConfig.campaignTimezone)) {
    throw new AppError(400, `Invalid campaign IANA timezone: ${timezoneConfig.campaignTimezone}`);
  }
  if (timezoneConfig?.fallbackTimezone && !isValidIanaTimezone(timezoneConfig.fallbackTimezone)) {
    throw new AppError(400, `Invalid fallback IANA timezone: ${timezoneConfig.fallbackTimezone}`);
  }

  const policyRes = resolveEffectiveCampaignPolicy(companyDoc || {}, {
    frequencyCap,
    quietHours,
    timezoneConfig,
    requireApproval,
  });
  const effectivePolicy = policyRes.effective;
  const effectiveRequireApproval = Boolean(effectivePolicy.requireManagerApproval);
  const effectiveFreqCap = { maxPerDay: effectivePolicy.maxEmailsPerContactPerDay };
  const effectiveQuietHours = effectivePolicy.quietHours;
  const normalizedTzConfig = effectivePolicy.timezoneConfig;
  const campTz = normalizedTzConfig.campaignTimezone;
  const tzMode = normalizedTzConfig.mode;
  const anchorTime = parsedScheduledAt || new Date();
  const normalizedRecurrence = normalizeRecurrenceConfig(recurrence, anchorTime, campTz);
  const normalizedFollowUps = normalizeFollowUpSequence(followUpSequence, {
    campaignName: campaignName.trim(),
    emailConfig,
    whatsappConfig,
  });

  // 1. Resolve recipients
  const recipients = await resolveAudience(req.companyId, audienceFilter, channel);
  if (!recipients.length) {
    let reason = "No eligible recipients found matching the selected audience criteria.";
    if (audienceFilter.source === "ALL_CONTACTS") {
      reason = "No eligible recipients found. Your workspace contacts list is currently empty. Please import contacts via CSV first or choose Manual Recipient Paste.";
    } else if (audienceFilter.source === "CONTACT_GROUP") {
      reason = "No eligible recipients found in the selected contact group. Please ensure contacts are added to this group or choose another audience.";
    } else if (audienceFilter.source === "LEADS") {
      reason = "No eligible CRM leads found matching the selected stage.";
    } else if (audienceFilter.source === "DYNAMIC_SEGMENT") {
      reason = "No eligible recipients matched the selected dynamic segment.";
    } else if (audienceFilter.source === "SELECTED_CONTACTS") {
      reason = `No eligible recipients found among the selected contacts. Verify they have a valid ${channel === "whatsapp" ? "phone number" : "email address"} and are opted-in/not suppressed.`;
    } else if (audienceFilter.source === "MANUAL") {
      reason = "No valid recipients could be parsed from manual input. Please ensure at least one valid email address or phone number is provided.";
    }
    throw new AppError(400, reason);
  }

  const initialStatus = saveAsDraft
    ? "DRAFT"
    : effectiveRequireApproval
      ? "PENDING_APPROVAL"
      : (isScheduled || tzMode === "RECIPIENT_LOCAL")
        ? (isScheduled ? "SCHEDULED" : "PENDING")
        : "PENDING";

  let resolvedEmailTemplateId = emailConfig.templateId && mongoose.isValidObjectId(emailConfig.templateId) ? emailConfig.templateId : null;
  let resolvedEmailTemplateName = String(emailConfig.templateName || "").trim();
  if (resolvedEmailTemplateId && !resolvedEmailTemplateName) {
    const tmplDoc = await EmailTemplate.findOne({ _id: resolvedEmailTemplateId, companyId: req.companyId }).select("name").lean().catch(() => null);
    if (tmplDoc?.name) resolvedEmailTemplateName = tmplDoc.name;
  }

  // 2. Create Master Campaign Record
  const campaign = await Campaign.create({
    campaignName: campaignName.trim(),
    companyId: req.companyId,
    createdBy: req.user._id,
    channel,
    objective,
    folder: String(folder || "General").trim(),
    tags: Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : [],
    quietHours: effectiveQuietHours,
    frequencyCap: effectiveFreqCap,
    recurrence: normalizedRecurrence,
    followUpSequence: normalizedFollowUps,
    timezoneConfig: normalizedTzConfig,
    approval: {
      required: effectiveRequireApproval,
      status: effectiveRequireApproval ? "PENDING" : "NOT_REQUIRED",
    },
    publicBaseUrl: getPublicBaseUrl(req),
    audienceFilter,
    emailConfig: {
      templateId: resolvedEmailTemplateId,
      templateName: resolvedEmailTemplateName,
      subject: emailConfig.subject?.trim() || "",
      previewText: emailConfig.previewText?.trim() || "",
      htmlMessage: emailConfig.htmlMessage || "",
      plainText: emailConfig.plainText || "",
      fromName: emailConfig.fromName?.trim() || "",
      fromEmail: emailConfig.fromEmail?.trim() || "",
      replyTo: emailConfig.replyTo?.trim() || "",
    },
    whatsappConfig: {
      dispatchMode: whatsappConfig.dispatchMode === "DIRECT_MESSAGE" ? "DIRECT_MESSAGE" : "TEMPLATE",
      templateId: whatsappConfig.templateId || "",
      templateName: whatsappConfig.templateName || "",
      customMessage: (whatsappConfig.customMessage || whatsappConfig.message || "").trim(),
      language: whatsappConfig.language || "en",
      variableMapping: whatsappConfig.variableMapping || {},
    },
    metrics: {
      totalRecipients: recipients.length,
      processedCount: 0,
      successCount: 0,
      failedCount: 0,
      openCount: 0,
      clickCount: 0,
      progress: 0,
    },
    currentVersion: 1,
    runVersion: 1,
    status: initialStatus,
    scheduledAt: parsedScheduledAt,
    scheduleHistory: [
      {
        runNumber: 1,
        runKey: "r1",
        triggerType: "INITIAL_LAUNCH",
        runLabel: isScheduled ? "Initial Scheduled Launch" : saveAsDraft ? "Initial Draft" : "Initial Launch",
        recipientMode: "ALL",
        templateName: resolvedEmailTemplateName || whatsappConfig.templateName || "",
        subject: emailConfig.subject?.trim() || "",
        recipientCount: recipients.length,
        scheduledFor: parsedScheduledAt || new Date(),
        executedAt: initialStatus === "PENDING" ? new Date() : null,
        triggeredBy: req.user._id,
        triggeredByName: req.user?.name || req.user?.email || "",
        notes: saveAsDraft ? "Saved as draft" : isScheduled ? "Scheduled campaign run" : "Launched immediately",
        createdAt: new Date(),
      },
    ],
  });

  await recordCampaignVersion(campaign, req.user._id, "Initial campaign version");

  // 3. Chunk into 50-item batches (grouping by recipient local timezone when RECIPIENT_LOCAL)
  const batchInitStatus = initialStatus === "PENDING" ? "PENDING" : "SCHEDULED";
  const totalBatches = await createBatchesForCampaign({
    campaign,
    recipients,
    batchStatus: batchInitStatus,
    runKey: "r1",
    company: companyDoc,
    triggerType: "INITIAL_LAUNCH",
    runLabel: isScheduled ? "Initial Scheduled Launch" : "Initial Launch",
    triggeredByName: req.user?.name || req.user?.email || "",
    templateName: resolvedEmailTemplateName || whatsappConfig.templateName || "",
    subjectSnapshot: emailConfig.subject?.trim() || "",
  });

  return res.status(201).json({
    success: true,
    data: {
      campaign,
      totalBatches,
      message: saveAsDraft
        ? "Campaign saved as Draft."
        : effectiveRequireApproval
          ? "Campaign submitted for manager approval."
          : isScheduled
            ? "Campaign scheduled successfully."
            : "Campaign queued for broadcast.",
    },
  });
}

async function syncCampaignLogsOpenStatus(companyId, campaignIds) {
  if (!Array.isArray(campaignIds) || !campaignIds.length) return;
  try {
    const pendingSentLogs = await CampaignLog.find({
      campaignId: { $in: campaignIds },
      channel: "whatsapp",
      status: "SENT",
    }).limit(100);

    if (!pendingSentLogs.length) return;

    const Message = require("../models/Message");

    for (const slog of pendingSentLogs) {
      if (!slog.messageId) continue;

      // Mark OPENED only when this exact outbound WhatsApp message has status READ
      const readMsg = await Message.findOne({
        providerMessageId: slog.messageId,
        status: "READ",
      });
      if (readMsg) {
        slog.status = "OPENED";
        slog.openCount = Math.max(1, slog.openCount || 0);
        slog.firstOpenedAt = slog.firstOpenedAt || new Date();
        slog.lastOpenedAt = new Date();
        await slog.save();
        await Campaign.updateOne({ _id: slog.campaignId }, { $inc: { "metrics.openCount": 1 } }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn("syncCampaignLogsOpenStatus error:", err.message);
  }
}

/**
 * List all campaigns for the company
 */
async function getCampaigns(req, res) {
  const { status, folder, tag, query, page = 1, limit = 20 } = req.query;

  const filter = { companyId: req.companyId };
  if (status && status !== "All") {
    filter.status = status.toUpperCase();
  }
  if (folder && folder !== "All") {
    filter.folder = String(folder).trim();
  }
  if (tag && tag.trim()) {
    filter.tags = tag.trim();
  }
  if (query && typeof query === "string" && query.trim()) {
    filter.campaignName = { $regex: query.trim(), $options: "i" };
  }

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const [campaigns, total] = await Promise.all([
    Campaign.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    Campaign.countDocuments(filter),
  ]);

  // Aggregate live opens and clicks across logs for each campaign
  const campaignIds = campaigns.map((c) => c._id);
  await syncCampaignLogsOpenStatus(req.companyId, campaignIds);

  const [liveLogs, pendingBatchStats] = await Promise.all([
    CampaignLog.aggregate([
      { $match: { campaignId: { $in: campaignIds } } },
      {
        $group: {
          _id: "$campaignId",
          totalLogs: { $sum: 1 },
          sentCount: { $sum: { $cond: [{ $in: ["$status", ["SENT", "OPENED", "CLICKED"]] }, 1, 0] } },
          failedCount: { $sum: { $cond: [{ $eq: ["$status", "FAILED"] }, 1, 0] } },
          openCount: { $sum: { $cond: [{ $or: [{ $in: ["$status", ["OPENED", "CLICKED"]] }, { $gt: ["$openCount", 0] }] }, 1, 0] } },
          clickCount: { $sum: { $cond: [{ $or: [{ $eq: ["$status", "CLICKED"] }, { $gt: ["$clickCount", 0] }] }, 1, 0] } },
          deletedCount: { $sum: { $cond: [{ $eq: ["$status", "DELETED"] }, 1, 0] } },
        },
      },
    ]),
    CampaignBatch.aggregate([
      {
        $match: {
          campaignId: { $in: campaignIds },
          status: { $in: ["PENDING", "SCHEDULED", "PROCESSING"] },
        },
      },
      {
        $group: {
          _id: "$campaignId",
          pendingRecipientCount: { $sum: { $size: { $ifNull: ["$recipients", []] } } },
          nextScheduledFor: { $min: "$scheduledFor" },
          pendingStatuses: { $addToSet: "$status" },
        },
      },
    ]),
  ]);
  const liveMap = new Map(liveLogs.map((item) => [String(item._id), item]));
  const pendingMap = new Map(pendingBatchStats.map((item) => [String(item._id), item]));

  const tmplIdsToResolve = campaigns
    .map((c) => (c.emailConfig?.templateId && !c.emailConfig?.templateName ? c.emailConfig.templateId : null))
    .filter(Boolean);
  const resolvedTmplMap = tmplIdsToResolve.length
    ? new Map(
        (await EmailTemplate.find({ _id: { $in: tmplIdsToResolve }, companyId: req.companyId }).select("name").lean())
          .map((t) => [String(t._id), t.name])
      )
    : new Map();

  for (const c of campaigns) {
    const live = liveMap.get(String(c._id));
    const pendingInfo = pendingMap.get(String(c._id));
    if (live) {
      if (!c.metrics) c.metrics = {};
      c.metrics.successCount = Math.max(c.metrics.successCount || 0, live.sentCount || 0);
      c.metrics.failedCount = Math.max(c.metrics.failedCount || 0, live.failedCount || 0);
      c.metrics.openCount = Math.max(c.metrics.openCount || 0, live.openCount || 0);
      c.metrics.clickCount = Math.max(c.metrics.clickCount || 0, live.clickCount || 0);
      c.metrics.deletedCount = live.deletedCount || 0;
      const effectiveTotal = Math.max(c.metrics.totalRecipients || 0, live.totalLogs || 0);
      c.metrics.totalRecipients = effectiveTotal;
      if (effectiveTotal > 0) {
        const doneCount = Math.min(effectiveTotal, c.metrics.successCount + c.metrics.failedCount);
        c.metrics.progress = Math.min(100, Math.round((doneCount / effectiveTotal) * 100));
      }
    }
    c.scheduleRunCount = Math.max(
      Array.isArray(c.scheduleHistory) ? c.scheduleHistory.length : 0,
      Number(c.runVersion || 1)
    );
    if (pendingInfo) {
      c.pendingScheduleSummary = {
        pendingRecipientCount: pendingInfo.pendingRecipientCount || 0,
        nextScheduledFor: pendingInfo.nextScheduledFor || null,
        hasScheduled: (pendingInfo.pendingStatuses || []).includes("SCHEDULED"),
        hasQueued: (pendingInfo.pendingStatuses || []).some((s) => s === "PENDING" || s === "PROCESSING"),
      };
    } else {
      c.pendingScheduleSummary = null;
    }
    if (c.emailConfig?.templateId && !c.emailConfig?.templateName) {
      const tName = resolvedTmplMap.get(String(c.emailConfig.templateId));
      if (tName) c.emailConfig.templateName = tName;
    }
  }

  return res.json({
    success: true,
    data: {
      campaigns,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    },
  });
}

/**
 * Get detailed campaign record with batches and audit logs
 */
async function getCampaignById(req, res) {
  const { id } = req.params;
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId }).lean();
  if (!campaign) {
    throw new AppError(404, "Campaign not found.");
  }

  // Auto-sync read receipts and self-chat opens for any logs still marked SENT
  await syncCampaignLogsOpenStatus(req.companyId, [id]);

  const { syncDeletedEmailsFromImap } = require("../services/imapSyncService");
  await Promise.race([
    syncDeletedEmailsFromImap().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);

  const logLimit = Math.min(5000, Math.max(1, Number.parseInt(req.query.limit, 10) || 2000));
  const requestedStatus = String(req.query.status || "ALL").trim().toUpperCase();
  const searchStr = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const deviceFilter = typeof req.query.device === "string" ? req.query.device.trim() : "";
  const engagementFilter = String(req.query.engagement || "").trim().toUpperCase();

  const logQuery = { campaignId: id };
  const andConditions = [];
  if (requestedStatus === "SENT") {
    logQuery.status = { $in: ["SENT", "OPENED", "CLICKED"] };
  } else if (requestedStatus === "OPENED") {
    andConditions.push({ $or: [{ status: { $in: ["OPENED", "CLICKED"] } }, { openCount: { $gt: 0 } }] });
  } else if (["DELETED", "FAILED", "PENDING", "CLICKED", "SKIPPED"].includes(requestedStatus)) {
    logQuery.status = requestedStatus;
  }

  if (searchStr) {
    const escaped = searchStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    andConditions.push({
      $or: [
        { recipientName: { $regex: escaped, $options: "i" } },
        { recipientEmail: { $regex: escaped, $options: "i" } },
        { recipientPhone: { $regex: escaped, $options: "i" } },
        { messageId: { $regex: escaped, $options: "i" } },
      ],
    });
  }
  if (deviceFilter && ["Mobile", "Desktop", "Tablet", "Webmail Proxy"].includes(deviceFilter)) {
    logQuery.openDevice = deviceFilter;
  }
  if (engagementFilter === "REPEAT_OPEN") {
    logQuery.openCount = { $gte: 2 };
  } else if (engagementFilter === "MULTI_CLICK") {
    logQuery.clickCount = { $gte: 2 };
  } else if (engagementFilter === "UNOPENED") {
    logQuery.status = "SENT";
    logQuery.openCount = 0;
  }
  if (andConditions.length) {
    logQuery.$and = andConditions;
  }

  const [batches, logs, logStats, deliveryStateAgg, linkStatsAgg, runLogsAgg] = await Promise.all([
    CampaignBatch.find({ campaignId: id }).sort({ batchNumber: 1 }).lean(),
    CampaignLog.find(logQuery)
      .select("-renderedHtml -clickedLinks.snapshotImage -journeyEvents.snapshotImage")
      .sort({ createdAt: -1 })
      .limit(logLimit)
      .lean(),
    CampaignLog.aggregate([
      { $match: { campaignId: campaign._id } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    CampaignLog.aggregate([
      { $match: { campaignId: campaign._id } },
      { $group: { _id: "$deliveryState", count: { $sum: 1 } } },
    ]),
    CampaignLog.aggregate([
      { $match: { campaignId: campaign._id, "clickedLinks.0": { $exists: true } } },
      { $unwind: "$clickedLinks" },
      {
        $group: {
          _id: {
            url: "$clickedLinks.url",
            label: { $ifNull: ["$clickedLinks.label", ""] },
            source: { $ifNull: ["$clickedLinks.source", ""] },
            buttonValue: { $ifNull: ["$clickedLinks.buttonValue", ""] },
          },
          totalClicks: { $sum: 1 },
          uniqueLogIds: { $addToSet: "$_id" },
          lastClickedAt: { $max: "$clickedLinks.clickedAt" },
        },
      },
      { $sort: { totalClicks: -1, lastClickedAt: -1 } },
    ]),
    CampaignLog.aggregate([
      { $match: { campaignId: campaign._id } },
      {
        $group: {
          _id: { $ifNull: ["$runKey", "r1"] },
          totalLogs: { $sum: 1 },
          sentCount: { $sum: { $cond: [{ $in: ["$status", ["SENT", "OPENED", "CLICKED"]] }, 1, 0] } },
          openedCount: { $sum: { $cond: [{ $or: [{ $in: ["$status", ["OPENED", "CLICKED"]] }, { $gt: ["$openCount", 0] }] }, 1, 0] } },
          clickedCount: { $sum: { $cond: [{ $or: [{ $eq: ["$status", "CLICKED"] }, { $gt: ["$clickCount", 0] }] }, 1, 0] } },
          failedCount: { $sum: { $cond: [{ $eq: ["$status", "FAILED"] }, 1, 0] } },
          deletedCount: { $sum: { $cond: [{ $eq: ["$status", "DELETED"] }, 1, 0] } },
          lastDispatchedAt: { $max: "$dispatchedAt" },
        },
      },
    ]),
  ]);

  const scheduleRuns = buildCampaignScheduleRuns({ campaign, batches, runLogsAgg });
  const queuedRecipients = [];
  for (const b of batches) {
    if (!["PENDING", "SCHEDULED", "PROCESSING", "PAUSED"].includes(b.status)) continue;
    for (const r of b.recipients || []) {
      queuedRecipients.push({
        _id: `queued-${b._id}-${String(r.recipientId || r.contactId || r.email || r.phone || queuedRecipients.length)}`,
        batchId: String(b._id),
        runKey: b.runKey || "r1",
        runLabel: b.runLabel || (b.status === "SCHEDULED" ? "Scheduled Batch" : "Queued Batch"),
        triggerType: b.triggerType || "",
        recipientId: r.recipientId || r.contactId || null,
        recipientName: r.name || "",
        recipientEmail: r.email || "",
        recipientPhone: r.phone || "",
        channel: campaign.channel === "whatsapp" ? "whatsapp" : "email",
        status: b.status === "SCHEDULED" ? "SCHEDULED" : "PENDING",
        batchStatus: b.status,
        scheduledFor: b.scheduledFor || campaign.scheduledAt || null,
        isQueuedPreview: true,
      });
      if (queuedRecipients.length >= 500) break;
    }
    if (queuedRecipients.length >= 500) break;
  }

  const deliveryBreakdown = deliveryStateAgg.reduce((acc, curr) => {
    acc[curr._id || "QUEUED"] = curr.count;
    return acc;
  }, {});

  const rawMap = logStats.reduce((acc, curr) => {
    acc[curr._id] = curr.count;
    return acc;
  }, {});

  const totalLogsCount = Object.values(rawMap).reduce((sum, n) => sum + n, 0);
  const liveOpens = (rawMap["OPENED"] || 0) + (rawMap["CLICKED"] || 0);
  const liveClicks = rawMap["CLICKED"] || 0;
  const liveDeleted = rawMap["DELETED"] || 0;
  const liveSuccess = (rawMap["SENT"] || 0) + liveOpens;
  const liveFailed = rawMap["FAILED"] || 0;

  const statsMap = {
    ...rawMap,
    ALL: totalLogsCount,
    SENT: liveSuccess,
    OPENED: liveOpens,
    CLICKED: liveClicks,
    DELETED: liveDeleted,
    FAILED: liveFailed,
    QUEUED: queuedRecipients.length,
  };

  if (!campaign.metrics) campaign.metrics = {};
  campaign.metrics.openCount = Math.max(campaign.metrics.openCount || 0, liveOpens);
  campaign.metrics.clickCount = Math.max(campaign.metrics.clickCount || 0, liveClicks);
  campaign.metrics.deletedCount = liveDeleted;
  campaign.metrics.successCount = Math.max(campaign.metrics.successCount || 0, liveSuccess);
  campaign.metrics.failedCount = Math.max(campaign.metrics.failedCount || 0, liveFailed);
  const effectiveTotal = Math.max(campaign.metrics.totalRecipients || 0, totalLogsCount + queuedRecipients.length);
  campaign.metrics.totalRecipients = effectiveTotal;
  if (effectiveTotal > 0) {
    campaign.metrics.progress = Math.min(100, Math.round(((liveSuccess + liveFailed) / effectiveTotal) * 100));
  }

  const linkStats = (linkStatsAgg || []).map((row) => {
    const uniqueRecipients = Array.isArray(row.uniqueLogIds) ? row.uniqueLogIds.length : 0;
    const rawUrl = row._id?.url || "";
    const rowSource = row._id?.source || (rawUrl.startsWith("/chat") ? "chatbot_open" : "email_cta");
    let fallbackLabel = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      fallbackLabel = parsed.pathname && parsed.pathname !== "/" ? `${parsed.hostname}${parsed.pathname}` : parsed.hostname;
    } catch (_) {}
    return {
      url: rawUrl,
      label: row._id?.label || fallbackLabel || "Link",
      source: rowSource,
      buttonValue: row._id?.buttonValue || "",
      totalClicks: row.totalClicks || 0,
      uniqueRecipients,
      clickRatePct: liveSuccess > 0 ? Math.min(100, Math.round((uniqueRecipients / liveSuccess) * 100)) : 0,
      lastClickedAt: row.lastClickedAt || null,
    };
  });

  return res.json({
    success: true,
    data: {
      campaign,
      batches,
      scheduleRuns,
      queuedRecipients,
      logs,
      logStats: statsMap,
      deliveryBreakdown,
      linkStats,
      trackingBaseUrl: campaign.publicBaseUrl || process.env.TRACKING_BASE_URL || "",
    },
  });
}

/**
 * Fetches full single recipient log including renderedHtml, journeyEvents, and visual click snapshots
 */
async function getCampaignLogDetail(req, res) {
  const { logId } = req.params;
  const log = await CampaignLog.findOne({ _id: logId, companyId: req.companyId }).lean();
  if (!log) {
    throw new AppError(404, "Campaign log not found.");
  }

  let contactDoc = null;
  if (log.recipientId && mongoose.isValidObjectId(log.recipientId)) {
    contactDoc = await Contact.findOne({ _id: log.recipientId, companyId: req.companyId })
      .select("name email phone companyName designation industry city country timezone groups tags lifecycleStage source leadScore leadCategory consentStatus whatsappValid customFields")
      .lean();
  }
  if (!contactDoc && (log.recipientEmail || log.recipientPhone)) {
    const orConds = [];
    if (log.recipientEmail) orConds.push({ email: String(log.recipientEmail).trim().toLowerCase() });
    if (log.recipientPhone) orConds.push({ phone: String(log.recipientPhone).trim() });
    if (orConds.length) {
      contactDoc = await Contact.findOne({ companyId: req.companyId, deletedAt: null, $or: orConds })
        .select("name email phone companyName designation industry city country timezone groups tags lifecycleStage source leadScore leadCategory consentStatus whatsappValid customFields")
        .lean();
    }
  }

  const campaignDoc = log.campaignId
    ? await Campaign.findOne({ _id: log.campaignId, companyId: req.companyId })
        .select("campaignName channel emailConfig.templateId emailConfig.templateName emailConfig.subject whatsappConfig.templateName")
        .lean()
    : null;

  const customFields = contactDoc?.customFields && typeof contactDoc.customFields === "object"
    ? contactDoc.customFields
    : {};
  const resolvedCompanyName =
    contactDoc?.companyName ||
    customFields.company ||
    customFields.companyName ||
    customFields.organization ||
    customFields["Company Name"] ||
    "";

  const contactProfile = {
    contactId: contactDoc?._id ? String(contactDoc._id) : (log.recipientId ? String(log.recipientId) : null),
    name: contactDoc?.name || log.recipientName || "",
    email: contactDoc?.email || log.recipientEmail || "",
    phone: contactDoc?.phone || log.recipientPhone || "",
    companyName: resolvedCompanyName,
    designation: contactDoc?.designation || customFields.designation || customFields.jobTitle || customFields.role || "",
    industry: contactDoc?.industry || customFields.industry || "",
    city: contactDoc?.city || customFields.city || "",
    country: contactDoc?.country || customFields.country || "",
    groups: Array.isArray(contactDoc?.groups) ? contactDoc.groups : [],
    tags: Array.isArray(contactDoc?.tags) ? contactDoc.tags : [],
    lifecycleStage: contactDoc?.lifecycleStage || "",
    source: contactDoc?.source || "",
    leadScore: contactDoc?.leadScore ?? null,
    leadCategory: contactDoc?.leadCategory || "",
    consentStatus: contactDoc?.consentStatus || "",
    whatsappValid: contactDoc?.whatsappValid ?? null,
    customFields,
  };

  const campaignInfo = campaignDoc
    ? {
        campaignId: String(campaignDoc._id),
        campaignName: campaignDoc.campaignName,
        channel: campaignDoc.channel,
        templateName:
          campaignDoc.emailConfig?.templateName ||
          campaignDoc.whatsappConfig?.templateName ||
          "",
        subject: campaignDoc.emailConfig?.subject || "",
      }
    : null;

  return res.json({
    success: true,
    data: { log, contactProfile, campaignInfo },
  });
}

async function recalculateCampaignMetrics(campaignId) {
  if (!campaignId || !mongoose.isValidObjectId(campaignId)) return null;
  const agg = await CampaignLog.aggregate([
    { $match: { campaignId: new mongoose.Types.ObjectId(campaignId) } },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
      },
    },
  ]);
  const counts = agg.reduce((acc, row) => {
    acc[row._id] = row.count;
    return acc;
  }, {});
  const openCount = (counts.OPENED || 0) + (counts.CLICKED || 0);
  const clickCount = counts.CLICKED || 0;
  const deletedCount = counts.DELETED || 0;
  const failedCount = counts.FAILED || 0;
  const successCount = (counts.SENT || 0) + openCount;

  return Campaign.findByIdAndUpdate(
    campaignId,
    {
      $set: {
        "metrics.openCount": openCount,
        "metrics.clickCount": clickCount,
        "metrics.deletedCount": deletedCount,
        "metrics.failedCount": failedCount,
        "metrics.successCount": successCount,
      },
    },
    { returnDocument: "after" }
  ).lean();
}

/**
 * Simulate Recipient Engagement (open, click, delete) for testing & verification
 */
async function simulateLogEngagement(req, res) {
  const { logId } = req.params;
  const { action = "open" } = req.body || {};

  if (!mongoose.isValidObjectId(logId)) throw new AppError(404, "Recipient log not found.");
  const log = await CampaignLog.findOne({ _id: logId, companyId: req.companyId });
  if (!log) throw new AppError(404, "Recipient log not found.");

  if (action === "delete") {
    log.status = "DELETED";
    log.deletedAt = log.deletedAt || new Date();
  } else if (action === "click") {
    log.clickCount = (log.clickCount || 0) + 1;
    log.status = "CLICKED";
    log.deletedAt = null;
    log.clickedLinks.push({ url: "https://gitakshmi.com", clickedAt: new Date() });
  } else {
    const isFirstOpen = log.openCount === 0;
    log.openCount = (log.openCount || 0) + 1;
    log.lastOpenedAt = new Date();
    log.openDevice = log.openDevice || "Desktop";
    log.openIp = log.openIp || "127.0.0.1";
    log.deletedAt = null;
    if (isFirstOpen) {
      log.firstOpenedAt = new Date();
    }
    if (log.status !== "CLICKED") log.status = "OPENED";
  }

  await log.save();
  const updatedCampaign = await recalculateCampaignMetrics(log.campaignId);
  return res.json({
    success: true,
    message: `Recorded ${action} for ${log.recipientName || log.recipientPhone || log.recipientEmail}`,
    log,
    metrics: updatedCampaign?.metrics,
  });
}

/**
 * Soft-delete or permanently remove a single recipient log
 * DELETE /api/v1/campaigns/logs/:logId?permanent=true
 */
async function deleteCampaignLog(req, res) {
  const { logId } = req.params;
  const permanent = String(req.query.permanent || "").toLowerCase() === "true";

  if (!mongoose.isValidObjectId(logId)) throw new AppError(404, "Recipient log not found.");
  const existing = await CampaignLog.findOne({ _id: logId, companyId: req.companyId })
    .select("_id campaignId deletedAt")
    .lean();
  if (!existing) throw new AppError(404, "Recipient log not found.");

  const campaignId = existing.campaignId;
  let updatedLog = null;
  if (permanent) {
    await CampaignLog.deleteOne({ _id: existing._id, companyId: req.companyId });
  } else {
    updatedLog = await CampaignLog.findOneAndUpdate(
      { _id: existing._id, companyId: req.companyId },
      { $set: { status: "DELETED", deletedAt: existing.deletedAt || new Date() } },
      { returnDocument: "after" }
    ).lean();
  }

  const updatedCampaign = await recalculateCampaignMetrics(campaignId).catch(() => null);
  return res.json({
    success: true,
    message: permanent ? "Recipient log permanently removed." : "Recipient log moved to Deleted.",
    data: {
      deleted: true,
      permanent,
      log: permanent ? null : updatedLog,
      metrics: updatedCampaign?.metrics,
    },
  });
}

/**
 * Bulk soft-delete or permanently delete selected recipient logs for a campaign
 * POST /api/v1/campaigns/:id/logs/bulk-delete
 */
async function bulkDeleteCampaignLogs(req, res) {
  const { id } = req.params;
  const { logIds = [], permanent = false } = req.body || {};

  if (!mongoose.isValidObjectId(id)) throw new AppError(404, "Campaign not found.");
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId }).select("_id").lean();
  if (!campaign) throw new AppError(404, "Campaign not found.");

  const validLogIds = Array.isArray(logIds)
    ? logIds.filter((val) => mongoose.isValidObjectId(val)).map((val) => new mongoose.Types.ObjectId(val))
    : [];
  if (!validLogIds.length) {
    throw new AppError(400, "Select at least one recipient log to delete.");
  }

  let affectedCount = 0;
  if (permanent) {
    const delRes = await CampaignLog.deleteMany({
      _id: { $in: validLogIds },
      campaignId: campaign._id,
      companyId: req.companyId,
    });
    affectedCount = delRes.deletedCount || 0;
  } else {
    const updRes = await CampaignLog.updateMany(
      {
        _id: { $in: validLogIds },
        campaignId: campaign._id,
        companyId: req.companyId,
        status: { $ne: "DELETED" },
      },
      {
        $set: { status: "DELETED", deletedAt: new Date() },
      }
    );
    affectedCount = updRes.modifiedCount || 0;
  }

  const updatedCampaign = await recalculateCampaignMetrics(campaign._id);
  return res.json({
    success: true,
    message: permanent
      ? `Permanently removed ${affectedCount} recipient log(s).`
      : `Moved ${affectedCount} recipient log(s) to Deleted.`,
    data: {
      affectedCount,
      permanent: Boolean(permanent),
      metrics: updatedCampaign?.metrics,
    },
  });
}

/**
 * Restore a DELETED recipient log back to its engagement state (CLICKED / OPENED / SENT)
 * PUT /api/v1/campaigns/logs/:logId/restore
 */
async function restoreCampaignLog(req, res) {
  const { logId } = req.params;
  if (!mongoose.isValidObjectId(logId)) throw new AppError(404, "Recipient log not found.");

  const log = await CampaignLog.findOne({ _id: logId, companyId: req.companyId })
    .select("_id campaignId clickCount openCount firstOpenedAt errorMessage")
    .lean();
  if (!log) throw new AppError(404, "Recipient log not found.");

  let nextStatus = "SENT";
  if ((log.clickCount || 0) > 0) {
    nextStatus = "CLICKED";
  } else if ((log.openCount || 0) > 0 || log.firstOpenedAt) {
    nextStatus = "OPENED";
  } else if (log.errorMessage) {
    nextStatus = "FAILED";
  }

  const restoredLog = await CampaignLog.findOneAndUpdate(
    { _id: log._id, companyId: req.companyId },
    { $set: { status: nextStatus, deletedAt: null } },
    { returnDocument: "after" }
  ).lean();

  const updatedCampaign = await recalculateCampaignMetrics(log.campaignId).catch(() => null);
  return res.json({
    success: true,
    message: `Restored log to ${nextStatus}.`,
    data: {
      log: restoredLog,
      metrics: updatedCampaign?.metrics,
    },
  });
}

/**
 * Cancel an active or pending campaign immediately
 */
async function cancelCampaign(req, res) {
  const { id } = req.params;
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId });
  if (!campaign) {
    throw new AppError(404, "Campaign not found.");
  }

  if (["COMPLETED", "FAILED", "CANCELLED"].includes(campaign.status)) {
    throw new AppError(400, `Cannot cancel a campaign with status ${campaign.status}.`);
  }

  campaign.status = "CANCELLED";
  campaign.cancelledAt = new Date();
  await campaign.save();

  // Cancel remaining batches
  await CampaignBatch.updateMany(
    { campaignId: id, status: { $in: ["PENDING", "PROCESSING", "SCHEDULED"] } },
    { $set: { status: "CANCELLED" } }
  );

  return res.json({
    success: true,
    data: { message: "Campaign has been cancelled." },
  });
}

function mergeAndDedupeRecipients(primary = [], extra = []) {
  const seen = new Set();
  const merged = [];
  for (const r of [...primary, ...extra]) {
    if (!r) continue;
    const emailKey = r.email ? `e:${String(r.email).trim().toLowerCase()}` : "";
    const phoneDigits = r.phone ? String(r.phone).replace(/\D/g, "") : "";
    const phoneKey = phoneDigits ? `p:${phoneDigits}` : "";
    const composite = `${emailKey}|${phoneKey}`;
    if (!emailKey && !phoneKey) continue;
    if (seen.has(composite) || (emailKey && seen.has(emailKey)) || (phoneKey && seen.has(phoneKey))) {
      continue;
    }
    if (emailKey) seen.add(emailKey);
    if (phoneKey) seen.add(phoneKey);
    seen.add(composite);
    merged.push(r);
  }
  return merged;
}

async function resolveUpdatedCampaignRecipients({ companyId, campaign, audienceFilter, appendManualContacts }) {
  const effectiveFilter = audienceFilter && typeof audienceFilter === "object"
    ? audienceFilter
    : (campaign.audienceFilter || {});

  const manualTextFromFilter = Array.isArray(effectiveFilter.manualList) && effectiveFilter.manualList.length
    ? effectiveFilter.manualList.map((m) => `${m.name || ""},${m.email || ""},${m.phone || ""}`).join("\n")
    : (effectiveFilter.manualText || "");

  let baseRecipients = await resolveAudience(
    companyId,
    { ...effectiveFilter, manualText: manualTextFromFilter },
    campaign.channel
  ).catch(() => []);

  if (!baseRecipients.length && !audienceFilter) {
    const existingBatches = await CampaignBatch.find({ campaignId: campaign._id }).sort({ batchNumber: 1 }).lean();
    baseRecipients = existingBatches.flatMap((b) => b.recipients || []);
  }

  let extraRecipients = [];
  if (Array.isArray(appendManualContacts) && appendManualContacts.length > 0) {
    extraRecipients = await resolveAudience(
      companyId,
      { source: "MANUAL", manualList: appendManualContacts },
      campaign.channel
    ).catch(() => []);
  } else if (typeof appendManualContacts === "string" && appendManualContacts.trim()) {
    extraRecipients = await resolveAudience(
      companyId,
      { source: "MANUAL", manualText: appendManualContacts.trim() },
      campaign.channel
    ).catch(() => []);
  }

  const combined = mergeAndDedupeRecipients(baseRecipients, extraRecipients);
  return { combined, extraCount: extraRecipients.length, effectiveFilter };
}

async function filterNewOnlyRecipients(campaignId, recipients = []) {
  const sentLogs = await CampaignLog.find({
    campaignId,
    status: { $in: ["SENT", "OPENED", "CLICKED"] },
  })
    .select("recipientEmail recipientPhone")
    .lean();

  const existingEmails = new Set();
  const existingPhones = new Set();
  for (const log of sentLogs) {
    if (log.recipientEmail) existingEmails.add(String(log.recipientEmail).trim().toLowerCase());
    if (log.recipientPhone) {
      const digits = String(log.recipientPhone).replace(/\D/g, "");
      if (digits) existingPhones.add(digits);
    }
  }

  const filtered = recipients.filter((r) => {
    const emailMatch = r.email && existingEmails.has(String(r.email).trim().toLowerCase());
    const digits = r.phone ? String(r.phone).replace(/\D/g, "") : "";
    const phoneMatch = digits && existingPhones.has(digits);
    return !emailMatch && !phoneMatch;
  });

  return {
    filtered,
    alreadySentCount: recipients.length - filtered.length,
  };
}

/**
 * Preview live recipient counts when reconfiguring/rescheduling a campaign
 */
async function previewRescheduleAudience(req, res) {
  const { id } = req.params;
  const { audienceFilter, appendManualContacts, recipientMode = "NEW_ONLY" } = req.body || {};

  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId }).lean();
  if (!campaign) {
    throw new AppError(404, "Campaign not found.");
  }

  const { combined, extraCount } = await resolveUpdatedCampaignRecipients({
    companyId: req.companyId,
    campaign,
    audienceFilter,
    appendManualContacts,
  });

  const { filtered: newOnlyRecipients, alreadySentCount } = await filterNewOnlyRecipients(campaign._id, combined);
  const targetCount = recipientMode === "ALL" ? combined.length : newOnlyRecipients.length;

  return res.json({
    success: true,
    data: {
      totalResolved: combined.length,
      newOnlyCount: newOnlyRecipients.length,
      alreadySentCount,
      extraManualCount: extraCount,
      targetCount,
    },
  });
}

/**
 * Reschedule, edit template/content, and/or add new recipients to a campaign
 */
async function rescheduleCampaign(req, res) {
  const { id } = req.params;
  const {
    scheduledAt,
    sendNow = false,
    campaignName,
    emailConfig,
    whatsappConfig,
    audienceFilter,
    appendManualContacts,
    recipientMode = "ALL", // "NEW_ONLY" | "ALL"
  } = req.body || {};

  let parsedScheduledAt = null;
  const dispatchImmediately = Boolean(sendNow);
  if (!dispatchImmediately) {
    if (!scheduledAt) {
      throw new AppError(400, "Please provide a future date/time or choose Send Immediately.");
    }
    parsedScheduledAt = new Date(scheduledAt);
    if (Number.isNaN(parsedScheduledAt.getTime()) || parsedScheduledAt <= new Date()) {
      throw new AppError(400, "Scheduled send time must be a future date.");
    }
  }

  const lockWindow = new Date(Date.now() - 30 * 1000);
  const campaign = await Campaign.findOneAndUpdate(
    {
      _id: id,
      companyId: req.companyId,
      status: { $ne: "PROCESSING" },
      $or: [{ dispatchLockAt: null }, { dispatchLockAt: { $lte: lockWindow } }],
    },
    { $set: { dispatchLockAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!campaign) {
    const existing = await Campaign.findOne({ _id: id, companyId: req.companyId }).select("status").lean();
    if (!existing) throw new AppError(404, "Campaign not found.");
    if (existing.status === "PROCESSING") {
      throw new AppError(400, "Cannot reschedule while campaign is actively sending.");
    }
    throw new AppError(409, "Campaign reschedule is already in progress. Please wait a moment.");
  }

  try {
    const nextStatus = dispatchImmediately ? "PENDING" : "SCHEDULED";
    assertCampaignTransition(campaign.status, nextStatus);

  if (campaignName && typeof campaignName === "string" && campaignName.trim().length >= 2) {
    campaign.campaignName = campaignName.trim();
  }

  if (emailConfig && typeof emailConfig === "object") {
    const mergedEmail = {
      ...(campaign.emailConfig?.toObject ? campaign.emailConfig.toObject() : campaign.emailConfig || {}),
      ...emailConfig,
    };
    if (mergedEmail.templateId && mongoose.isValidObjectId(mergedEmail.templateId) && !mergedEmail.templateName) {
      const tmplDoc = await EmailTemplate.findOne({ _id: mergedEmail.templateId, companyId: req.companyId }).select("name").lean().catch(() => null);
      if (tmplDoc?.name) mergedEmail.templateName = tmplDoc.name;
    }
    if ((campaign.channel === "email" || campaign.channel === "both") && (!mergedEmail.subject || !mergedEmail.subject.trim())) {
      throw new AppError(400, "Email subject is required.");
    }
    campaign.emailConfig = mergedEmail;
  }

  if (whatsappConfig && typeof whatsappConfig === "object") {
    const mergedWa = {
      ...(campaign.whatsappConfig?.toObject ? campaign.whatsappConfig.toObject() : campaign.whatsappConfig || {}),
      ...whatsappConfig,
    };
    campaign.whatsappConfig = mergedWa;
  }

  const { combined, extraCount, effectiveFilter } = await resolveUpdatedCampaignRecipients({
    companyId: req.companyId,
    campaign,
    audienceFilter,
    appendManualContacts,
  });

  if (audienceFilter && typeof audienceFilter === "object") {
    campaign.audienceFilter = {
      ...(campaign.audienceFilter?.toObject ? campaign.audienceFilter.toObject() : campaign.audienceFilter || {}),
      ...effectiveFilter,
    };
  }
  if (extraCount > 0) {
    const prevManual = Array.isArray(campaign.audienceFilter?.manualList) ? campaign.audienceFilter.manualList : [];
    const extraArray = Array.isArray(appendManualContacts)
      ? appendManualContacts
      : await resolveAudience(req.companyId, { source: "MANUAL", manualText: String(appendManualContacts || "") }, campaign.channel).catch(() => []);
    campaign.audienceFilter = {
      ...(campaign.audienceFilter?.toObject ? campaign.audienceFilter.toObject() : campaign.audienceFilter || {}),
      manualList: mergeAndDedupeRecipients(prevManual, extraArray).slice(0, 5000),
    };
  }

  let finalRecipients = combined;
  if (recipientMode === "NEW_ONLY") {
    const { filtered } = await filterNewOnlyRecipients(campaign._id, combined);
    finalRecipients = filtered;
    if (!finalRecipients.length) {
      throw new AppError(400, "All selected contacts have already received this campaign. Add new contacts or switch to 'Re-send to All Recipients'.");
    }
  } else if (!finalRecipients.length) {
    throw new AppError(400, "No recipients found to reschedule this campaign.");
  }

  const { eligible: unsuppressedRecipients, suppressed: suppressedRecipients } = await filterSuppressedRecipients(
    req.companyId,
    finalRecipients
  );
  finalRecipients = unsuppressedRecipients;
  if (!finalRecipients.length) {
    throw new AppError(400, `All ${suppressedRecipients.length} resolved recipient(s) are unsubscribed or on the suppression list.`);
  }

  // Preserve completed historical batches! Only cancel previously pending/scheduled unstarted batches
  await CampaignBatch.updateMany(
    { campaignId: id, status: { $in: ["PENDING", "SCHEDULED"] } },
    { $set: { status: "CANCELLED", lastError: `Replaced by reschedule run r${(campaign.runVersion || 1) + 1}` } }
  );

  const nextVersion = (campaign.runVersion || 1) + 1;
  const nextContentVersion = (campaign.currentVersion || 1) + 1;
  const runKey = `r${nextVersion}`;
  const batchStatus = dispatchImmediately ? "PENDING" : "SCHEDULED";
  const nextRunNumber = (Array.isArray(campaign.scheduleHistory) ? campaign.scheduleHistory.length : 0) + 1;
  const triggerType = recipientMode === "NEW_ONLY" ? "RESCHEDULE_NEW_ONLY" : "RESCHEDULE_ALL";
  const runLabel = dispatchImmediately
    ? `Run #${nextRunNumber} • Immediate Resend (${recipientMode === "NEW_ONLY" ? "New Only" : "All"})`
    : `Run #${nextRunNumber} • Rescheduled (${recipientMode === "NEW_ONLY" ? "New Only" : "All"})`;
  const resolvedTmpl = campaign.emailConfig?.templateName || campaign.whatsappConfig?.templateName || "";
  const resolvedSubj = campaign.emailConfig?.subject || "";

  campaign.runVersion = nextVersion;
  campaign.currentVersion = nextContentVersion;
  campaign.dispatchLockAt = null;
  campaign.status = dispatchImmediately ? "PENDING" : "SCHEDULED";
  campaign.scheduledAt = dispatchImmediately ? null : parsedScheduledAt;
  campaign.startedAt = null;
  campaign.completedAt = null;
  campaign.cancelledAt = null;
  campaign.errorMessage = null;
  if (!Array.isArray(campaign.scheduleHistory)) campaign.scheduleHistory = [];
  if (campaign.scheduleHistory.length === 0) {
    const priorLogsCount = await CampaignLog.countDocuments({ campaignId: id });
    campaign.scheduleHistory.push({
      runNumber: 1,
      runKey: "r1",
      triggerType: "INITIAL_LAUNCH",
      runLabel: "Initial Launch",
      recipientMode: "ALL",
      templateName: resolvedTmpl,
      subject: resolvedSubj,
      recipientCount: priorLogsCount || campaign.metrics?.totalRecipients || 0,
      scheduledFor: campaign.createdAt,
      executedAt: campaign.createdAt,
      triggeredBy: campaign.createdBy || null,
      notes: "Original campaign run",
      createdAt: campaign.createdAt,
    });
  }
  const actualRunNumber = campaign.scheduleHistory.length + 1;
  campaign.scheduleHistory.push({
    runNumber: actualRunNumber,
    runKey,
    triggerType,
    runLabel: dispatchImmediately
      ? `Run #${actualRunNumber} • Immediate Resend (${recipientMode === "NEW_ONLY" ? "New Only" : "All"})`
      : `Run #${actualRunNumber} • Rescheduled (${recipientMode === "NEW_ONLY" ? "New Only" : "All"})`,
    recipientMode,
    templateName: resolvedTmpl,
    subject: resolvedSubj,
    recipientCount: finalRecipients.length,
    scheduledFor: parsedScheduledAt || new Date(),
    executedAt: dispatchImmediately ? new Date() : null,
    triggeredBy: req.user?._id || campaign.createdBy || null,
    triggeredByName: req.user?.name || req.user?.email || "",
    notes: `${finalRecipients.length} recipient(s) queued via ${recipientMode}`,
    createdAt: new Date(),
  });

  await createBatchesForCampaign({
    campaign,
    recipients: finalRecipients,
    batchStatus,
    runKey,
    triggerType,
    runLabel: `Run #${actualRunNumber}`,
    triggeredByName: req.user?.name || req.user?.email || "",
    templateName: resolvedTmpl,
    subjectSnapshot: resolvedSubj,
  });

  const existingLogTotal = await CampaignLog.countDocuments({ campaignId: id });
  if (recipientMode === "NEW_ONLY") {
    const existingLogSuccess = await CampaignLog.countDocuments({ campaignId: id, status: { $in: ["SENT", "OPENED", "CLICKED"] } });
    const existingLogFailed = await CampaignLog.countDocuments({ campaignId: id, status: "FAILED" });
    campaign.metrics = {
      ...(campaign.metrics?.toObject ? campaign.metrics.toObject() : campaign.metrics || {}),
      totalRecipients: existingLogTotal + finalRecipients.length,
      successCount: Math.max(campaign.metrics?.successCount || 0, existingLogSuccess),
      failedCount: Math.max(campaign.metrics?.failedCount || 0, existingLogFailed),
      suppressedCount: (campaign.metrics?.suppressedCount || 0) + suppressedRecipients.length,
      progress: existingLogTotal + finalRecipients.length > 0
        ? Math.min(99, Math.round(((existingLogSuccess + existingLogFailed) / (existingLogTotal + finalRecipients.length)) * 100))
        : 0,
    };
  } else {
    campaign.metrics = {
      ...(campaign.metrics?.toObject ? campaign.metrics.toObject() : campaign.metrics || {}),
      totalRecipients: existingLogTotal + finalRecipients.length,
      suppressedCount: (campaign.metrics?.suppressedCount || 0) + suppressedRecipients.length,
      progress: existingLogTotal + finalRecipients.length > 0
        ? Math.min(99, Math.round((existingLogTotal / (existingLogTotal + finalRecipients.length)) * 100))
        : 0,
    };
  }
  await campaign.save();
  await recordCampaignVersion(campaign, req.user?._id || campaign.createdBy, "Rescheduled / updated campaign");

  return res.json({
    success: true,
    data: {
      campaign,
      scheduledCount: finalRecipients.length,
      suppressedSkipped: suppressedRecipients.length,
      recipientMode,
      message: dispatchImmediately
        ? `Campaign queued for immediate delivery to ${finalRecipients.length} recipient(s).`
        : `Campaign rescheduled successfully for ${finalRecipients.length} recipient(s).`,
    },
  });
  } finally {
    await Campaign.updateOne({ _id: id }, { $set: { dispatchLockAt: null } }).catch(() => {});
  }
}

/**
 * Delete a campaign and its associated records
 */
async function deleteCampaign(req, res) {
  const { id } = req.params;
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId });
  if (!campaign) {
    throw new AppError(404, "Campaign not found.");
  }

  await Promise.all([
    Campaign.deleteOne({ _id: id }),
    CampaignBatch.deleteMany({ campaignId: id }),
    CampaignLog.deleteMany({ campaignId: id }),
  ]);

  return res.json({
    success: true,
    data: { message: "Campaign and all related logs deleted." },
  });
}

/**
 * Estimate audience count for selected filters
 */
async function getAudienceCount(req, res) {
  const { channel = "email", source = "ALL_CONTACTS", groupId, segmentId, leadStage, consentRequired = true, manualText = "", contactIds = "" } = req.query;

  const parsedContactIds = Array.isArray(contactIds)
    ? contactIds
    : typeof contactIds === "string"
      ? contactIds.split(",").map((s) => s.trim()).filter(Boolean)
      : [];

  const filter = {
    source,
    groupId: groupId || null,
    segmentId: segmentId || null,
    contactIds: parsedContactIds,
    leadStage: leadStage || null,
    consentRequired: consentRequired === "true" || consentRequired === true,
    manualText: typeof manualText === "string" ? manualText : "",
  };

  const count = await countAudience(req.companyId, filter, channel);
  return res.json({
    success: true,
    data: { count },
  });
}

/**
 * Test single message dispatch (pre-flight check)
 */
async function testSend(req, res) {
  const { channel, testEmail, testPhone, emailConfig = {}, whatsappConfig = {} } = req.body;

  if (channel === "email" && !testEmail) {
    throw new AppError(400, "Enter a valid test email address.");
  }
  if (channel === "whatsapp" && !testPhone) {
    throw new AppError(400, "Enter a valid test phone number with country code.");
  }
  if (channel === "both" && !testEmail && !testPhone) {
    throw new AppError(400, "Enter at least a test email or test phone number.");
  }

  const dummyRecipient = {
    name: "Test User",
    email: testEmail || "",
    phone: testPhone || "",
    customFields: { company: "Sample Co", course: "Demo Course" },
  };

  const dummyCampaign = {
    _id: "test-campaign",
    companyId: req.companyId,
    publicBaseUrl: getPublicBaseUrl(req),
    emailConfig,
    whatsappConfig,
    isTest: true,
  };

  const dummyBatch = { _id: "test-batch" };

  const dispatches = [];
  if ((channel === "email" || channel === "both") && testEmail) {
    dispatches.push(emailService.sendCampaignEmail(dummyCampaign, dummyBatch, dummyRecipient));
  }
  if ((channel === "whatsapp" || channel === "both") && testPhone) {
    dispatches.push(whatsappDispatcher.sendCampaignWhatsApp(dummyCampaign, dummyBatch, dummyRecipient));
  }

  await Promise.all(dispatches);

  const targets = [testEmail, testPhone].filter(Boolean).join(" & ");
  return res.json({
    success: true,
    data: { message: `Test message sent successfully to ${targets}.` },
  });
}

async function cloneCampaign(req, res) {
  const source = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!source) throw new AppError(404, "Campaign not found.");

  const companyDoc = await Company.findById(req.companyId).select("defaultTimezone sendingPolicies").lean();
  const policyRes = resolveEffectiveCampaignPolicy(companyDoc || {}, source);
  const eff = policyRes.effective;

  const cloned = await Campaign.create({
    campaignName: `${source.campaignName} (Copy)`.slice(0, 140),
    companyId: req.companyId,
    createdBy: req.user._id,
    channel: source.channel,
    objective: source.objective || "LEAD_GENERATION",
    folder: source.folder || "General",
    tags: source.tags || [],
    audienceFilter: source.audienceFilter || {},
    emailConfig: source.emailConfig || {},
    whatsappConfig: source.whatsappConfig || {},
    quietHours: eff.quietHours,
    frequencyCap: { maxPerDay: eff.maxEmailsPerContactPerDay },
    timezoneConfig: eff.timezoneConfig,
    approval: {
      required: eff.requireManagerApproval,
      status: eff.requireManagerApproval ? "PENDING" : "NOT_REQUIRED",
    },
    publicBaseUrl: source.publicBaseUrl || getPublicBaseUrl(req),
    status: "DRAFT",
    currentVersion: 1,
    metrics: { totalRecipients: 0, processedCount: 0, successCount: 0, failedCount: 0, skippedCount: 0, openCount: 0, clickCount: 0, progress: 0 },
  });

  await recordCampaignVersion(cloned, req.user._id, `Cloned from ${source.campaignName}`);
  return res.status(201).json({ success: true, data: { campaign: cloned } });
}

async function pauseCampaign(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  assertCampaignTransition(campaign.status, "PAUSED");
  campaign.status = "PAUSED";
  campaign.pausedAt = new Date();
  await campaign.save();
  await CampaignBatch.updateMany(
    { campaignId: campaign._id, status: { $in: ["PENDING", "SCHEDULED"] } },
    { $set: { status: "PAUSED" } }
  );
  return res.json({ success: true, data: { campaign, message: "Campaign paused." } });
}

async function resumeCampaign(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  if (campaign.approval?.required && campaign.approval?.status !== "APPROVED") {
    throw new AppError(403, "Campaign cannot be resumed until approved.");
  }
  const target = campaign.scheduledAt && campaign.scheduledAt > new Date() ? "SCHEDULED" : "PENDING";
  assertCampaignTransition(campaign.status, target);
  campaign.status = target;
  campaign.pausedAt = null;
  await campaign.save();
  await CampaignBatch.updateMany(
    { campaignId: campaign._id, status: { $in: ["PAUSED", "SCHEDULED"] } },
    { $set: { status: target } }
  );
  return res.json({ success: true, data: { campaign, message: `Campaign resumed (${target}).` } });
}

async function requestCampaignApproval(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  assertCampaignTransition(campaign.status, "PENDING_APPROVAL");
  campaign.status = "PENDING_APPROVAL";
  campaign.approval = {
    ...(campaign.approval || {}),
    required: true,
    status: "PENDING",
    notes: String(req.body?.notes || "").trim().slice(0, 300),
  };
  await campaign.save();
  return res.json({ success: true, data: { campaign, message: "Campaign submitted for approval." } });
}

async function approveCampaign(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  const { decision = "APPROVED", launchNow = false, notes = "" } = req.body || {};
  const isApproved = String(decision).toUpperCase() !== "REJECTED";

  campaign.approval = {
    required: true,
    status: isApproved ? "APPROVED" : "REJECTED",
    approvedBy: req.user._id,
    approvedAt: new Date(),
    notes: String(notes || "").trim().slice(0, 300),
  };

  if (!isApproved) {
    campaign.status = "DRAFT";
  } else if (launchNow) {
    campaign.status = campaign.scheduledAt && campaign.scheduledAt > new Date() ? "SCHEDULED" : "PENDING";
    await CampaignBatch.updateMany(
      { campaignId: campaign._id, status: { $in: ["SCHEDULED", "PAUSED"] } },
      { $set: { status: campaign.status } }
    );
  } else {
    campaign.status = "APPROVED";
  }
  await campaign.save();
  return res.json({ success: true, data: { campaign } });
}

async function validateCampaign(req, res) {
  let payload = req.body || {};
  if (req.params.id) {
    const existing = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
    if (!existing) throw new AppError(404, "Campaign not found.");
    payload = existing;
  }
  const result = await runCampaignPreflight(req.companyId, payload);
  return res.json({ success: true, data: result });
}

async function getCampaignVersions(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId }).select("_id").lean();
  if (!campaign) throw new AppError(404, "Campaign not found.");
  const versions = await CampaignVersion.find({ campaignId: campaign._id, companyId: req.companyId })
    .sort({ versionNumber: -1 })
    .lean();
  return res.json({ success: true, data: { versions } });
}

async function compareCampaigns(req, res) {
  const ids = String(req.query.ids || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => require("mongoose").isValidObjectId(id))
    .slice(0, 6);
  if (!ids.length) {
    return res.json({ success: true, data: { campaigns: [] } });
  }
  const campaigns = await Campaign.find({ _id: { $in: ids }, companyId: req.companyId })
    .select("campaignName channel status scheduledAt completedAt metrics folder createdAt")
    .lean();
  return res.json({ success: true, data: { campaigns } });
}

async function getDeliveryBreakdown(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId })
    .select("metrics status scheduledAt")
    .lean();
  if (!campaign) throw new AppError(404, "Campaign not found.");

  const agg = await CampaignLog.aggregate([
    { $match: { campaignId: campaign._id } },
    { $group: { _id: "$deliveryState", count: { $sum: 1 } } },
  ]);
  const states = agg.reduce((acc, item) => {
    acc[item._id || "QUEUED"] = item.count;
    return acc;
  }, {});

  return res.json({
    success: true,
    data: {
      totalRecipients: campaign.metrics?.totalRecipients || 0,
      queued: states.QUEUED || 0,
      processing: states.PROCESSING || 0,
      smtpAccepted: states.SMTP_ACCEPTED || 0,
      confirmedDelivered: states.CONFIRMED_DELIVERED || 0,
      deferred: states.DEFERRED || 0,
      failed: states.FAILED || 0,
      bounced: states.BOUNCED || 0,
      suppressed: states.SUPPRESSED || 0,
      cancelled: states.CANCELLED || 0,
    },
  });
}

async function getCampaignAnalytics(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId }).select("_id").lean();
  if (!campaign) throw new AppError(404, "Campaign not found.");
  const data = await getCampaignAdvancedAnalytics(campaign._id, req.companyId);
  return res.json({ success: true, data });
}

async function pauseRecurrence(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  if (!campaign.recurrence || campaign.recurrence.frequency === "NONE") {
    throw new AppError(400, "Campaign is not configured with a recurring schedule.");
  }
  campaign.recurrence.paused = true;
  await campaign.save();
  return res.json({ success: true, data: { recurrence: campaign.recurrence } });
}

async function resumeRecurrence(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  if (!campaign.recurrence || campaign.recurrence.frequency === "NONE") {
    throw new AppError(400, "Campaign is not configured with a recurring schedule.");
  }
  if (campaign.recurrence.cancelledAt) {
    throw new AppError(400, "Future recurring occurrences were permanently cancelled for this campaign.");
  }
  const now = new Date();
  const tz = normalizeTimezone(campaign.timezoneConfig?.campaignTimezone, DEFAULT_TIMEZONE);
  if (!campaign.recurrence.nextRunAt || campaign.recurrence.nextRunAt <= now) {
    campaign.recurrence.nextRunAt = computeNextFutureOccurrence(campaign.recurrence.nextRunAt || now, campaign.recurrence, tz, now);
  }
  campaign.recurrence.paused = false;
  await campaign.save();
  return res.json({ success: true, data: { recurrence: campaign.recurrence } });
}

async function cancelRecurrence(req, res) {
  const campaign = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");
  campaign.recurrence.paused = true;
  campaign.recurrence.cancelledAt = new Date();
  campaign.recurrence.nextRunAt = null;
  await campaign.save();
  return res.json({ success: true, data: { recurrence: campaign.recurrence } });
}

async function getCampaignOccurrences(req, res) {
  const master = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId })
    .select("campaignName recurrence timezoneConfig status scheduledAt")
    .lean();
  if (!master) throw new AppError(404, "Campaign not found.");
  const occurrences = await Campaign.find({
    companyId: req.companyId,
    "recurrence.parentCampaignId": master._id,
  })
    .select("campaignName status metrics recurrence.occurrenceIndex scheduledAt completedAt createdAt")
    .sort({ "recurrence.occurrenceIndex": -1 })
    .limit(100)
    .lean();
  return res.json({ success: true, data: { master, occurrences } });
}

async function getCampaignFollowUps(req, res) {
  const parent = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!parent) throw new AppError(404, "Campaign not found.");

  const cohorts = ["UNOPENED", "OPENED_NO_CLICK", "CLICKED_NO_REPLY", "BOUNCED_FALLBACK_WA", "ALL_NON_RESPONDERS"];
  const cohortCounts = {};
  const cohortDetails = {};
  for (const ch of cohorts) {
    const evalRes = await evaluateFollowUpCohort(parent, {
      conditionCohort: ch,
      evaluateAcrossAllPriorWaves: true,
      minGapHoursFromLastTouch: 0,
      channel: ch === "BOUNCED_FALLBACK_WA" ? "whatsapp" : "email",
    });
    cohortCounts[ch] = evalRes.eligibleRecipients.length;
    cohortDetails[ch] = {
      eligible: evalRes.eligibleRecipients.length,
      matched: evalRes.matchedCount,
      skipped: evalRes.skippedBreakdown,
    };
  }

  const childWaves = await Campaign.find({
    companyId: req.companyId,
    parentCampaignId: parent._id,
  })
    .select("campaignName channel status followUpStepIndex followUpCohort metrics scheduledAt completedAt createdAt")
    .sort({ followUpStepIndex: 1, createdAt: 1 })
    .lean();

  const ReplyThread = require("../models/ReplyThread");
  const childIds = childWaves.map((w) => w._id);
  const [parentReplies, waveReplies] = await Promise.all([
    ReplyThread.countDocuments({ companyId: req.companyId, campaignId: parent._id }),
    childIds.length
      ? ReplyThread.aggregate([
          { $match: { companyId: req.companyId, campaignId: { $in: childIds } } },
          { $group: { _id: "$campaignId", count: { $sum: 1 } } },
        ])
      : [],
  ]);
  const replyMap = new Map(waveReplies.map((r) => [String(r._id), r.count]));

  const totalWaveSuccess = childWaves.reduce((s, w) => s + (w.metrics?.successCount || 0), 0);
  const totalWaveOpens = childWaves.reduce((s, w) => s + (w.metrics?.openCount || 0), 0);
  const totalWaveClicks = childWaves.reduce((s, w) => s + (w.metrics?.clickCount || 0), 0);
  const totalWaveReplies = childWaves.reduce((s, w) => s + (replyMap.get(String(w._id)) || 0), 0);

  return res.json({
    success: true,
    data: {
      parent: {
        _id: parent._id,
        campaignName: parent.campaignName,
        status: parent.status,
        metrics: parent.metrics,
        repliesCount: parentReplies,
      },
      sequence: parent.followUpSequence || [],
      cohortCounts,
      cohortDetails,
      waves: childWaves.map((w) => ({
        ...w,
        repliesCount: replyMap.get(String(w._id)) || 0,
      })),
      uplift: {
        wavesSent: childWaves.length,
        incrementalRecipients: totalWaveSuccess,
        incrementalOpens: totalWaveOpens,
        incrementalClicks: totalWaveClicks,
        incrementalReplies: totalWaveReplies,
      },
    },
  });
}

async function createCampaignFollowUp(req, res) {
  const parent = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!parent) throw new AppError(404, "Campaign not found.");

  const body = req.body || {};

  // Mode 1: Apply 4-Layer Smart Follow-Up Sequence preset (or custom sequence list)
  if (body.action === "APPLY_4LAYER_PRESET" || Array.isArray(body.followUpSequence)) {
    const rawSeq = Array.isArray(body.followUpSequence) && body.followUpSequence.length
      ? body.followUpSequence
      : buildDefault4LayerPreset(parent);
    const normalized = normalizeFollowUpSequence(rawSeq, parent);
    const now = new Date();
    const baseFinish = parent.completedAt ? new Date(parent.completedAt) : now;
    const isParentDone = ["COMPLETED", "PARTIALLY_COMPLETED"].includes(parent.status);

    for (const st of normalized) {
      if (isParentDone && (st.delayAnchor === "PARENT_COMPLETED" || st.stepIndex === 1)) {
        st.scheduledTriggerAt = new Date(baseFinish.getTime() + st.delayHours * 3600 * 1000);
      }
    }
    parent.followUpSequence = normalized;
    await parent.save();
    return res.status(201).json({
      success: true,
      data: { followUpSequence: parent.followUpSequence, message: "Follow-up sequence configured." },
    });
  }

  // Mode 2: Add & optionally launch a single Follow-Up Wave immediately or scheduled
  const existingSteps = parent.followUpSequence || [];
  const nextIndex = existingSteps.reduce((max, s) => Math.max(max, Number(s.stepIndex || 0)), 0) + 1;
  const normalizedStep = normalizeFollowUpSequence(
    [{ ...body, stepIndex: nextIndex }],
    parent
  )[0];
  if (!normalizedStep) throw new AppError(400, "Invalid follow-up wave parameters.");

  const now = new Date();
  if (body.launchNow) {
    const companyDoc = await Company.findById(req.companyId).select("defaultTimezone sendingPolicies").lean();
    const spawnRes = await spawnFollowUpWave({
      parentCampaign: parent,
      stepConfig: normalizedStep,
      companyDoc: companyDoc || {},
      actorUserId: req.user._id,
      now,
    });

    normalizedStep.status = spawnRes.skippedEmpty ? "SKIPPED_EMPTY" : "TRIGGERED";
    normalizedStep.scheduledTriggerAt = now;
    normalizedStep.childCampaignId = spawnRes.childCampaign?._id || null;
    normalizedStep.skippedBreakdown = spawnRes.skippedBreakdown;
    parent.followUpSequence.push(normalizedStep);
    await parent.save();

    return res.status(201).json({
      success: true,
      data: {
        step: normalizedStep,
        childCampaign: spawnRes.childCampaign,
        skippedEmpty: spawnRes.skippedEmpty,
        skippedBreakdown: spawnRes.skippedBreakdown,
        message: spawnRes.skippedEmpty
          ? "No eligible recipients matched this follow-up wave after reply/conversion/cooldown guards."
          : `Follow-up wave queued for ${spawnRes.childCampaign.metrics.totalRecipients} eligible recipient(s).`,
      },
    });
  }

  const baseAnchor = parent.completedAt ? new Date(parent.completedAt) : now;
  normalizedStep.scheduledTriggerAt = new Date(baseAnchor.getTime() + normalizedStep.delayHours * 3600 * 1000);
  parent.followUpSequence.push(normalizedStep);
  await parent.save();

  return res.status(201).json({
    success: true,
    data: {
      step: normalizedStep,
      message: `Follow-up wave scheduled for ${normalizedStep.scheduledTriggerAt.toLocaleString()}.`,
    },
  });
}

async function cancelCampaignFollowUp(req, res) {
  const stepIndex = Number.parseInt(req.params.stepIndex, 10);
  if (!Number.isInteger(stepIndex) || stepIndex < 1) {
    throw new AppError(400, "Valid follow-up stepIndex is required.");
  }
  const parent = await Campaign.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!parent) throw new AppError(404, "Campaign not found.");

  const step = (parent.followUpSequence || []).find((s) => s.stepIndex === stepIndex);
  if (!step) throw new AppError(404, "Follow-up wave not found.");
  if (step.status !== "SCHEDULED") {
    throw new AppError(400, `Cannot cancel wave in status ${step.status}.`);
  }
  step.status = "CANCELLED";
  await parent.save();
  return res.json({ success: true, data: { step } });
}

function buildCampaignScheduleRuns({ campaign, batches = [], runLogsAgg = [] }) {
  const logsByRun = new Map((runLogsAgg || []).map((r) => [String(r._id || "r1"), r]));
  const batchesByRun = new Map();
  for (const b of batches || []) {
    const rk = String(b.runKey || "r1");
    if (!batchesByRun.has(rk)) batchesByRun.set(rk, []);
    batchesByRun.get(rk).push(b);
  }

  const runsByKey = new Map();
  const historyList = Array.isArray(campaign.scheduleHistory) ? campaign.scheduleHistory : [];

  if (historyList.length > 0) {
    historyList.forEach((h, idx) => {
      const rk = String(h.runKey || `r${idx + 1}`);
      runsByKey.set(rk, {
        runNumber: h.runNumber || idx + 1,
        runKey: rk,
        triggerType: h.triggerType || "INITIAL_LAUNCH",
        runLabel: h.runLabel || `Run #${h.runNumber || idx + 1}`,
        recipientMode: h.recipientMode || "ALL",
        templateName: h.templateName || "",
        subject: h.subject || "",
        recipientCount: h.recipientCount || 0,
        scheduledFor: h.scheduledFor || null,
        executedAt: h.executedAt || null,
        triggeredByName: h.triggeredByName || "",
        notes: h.notes || "",
        createdAt: h.createdAt || h.scheduledFor || campaign.createdAt,
      });
    });
  } else {
    runsByKey.set("r1", {
      runNumber: 1,
      runKey: "r1",
      triggerType: "INITIAL_LAUNCH",
      runLabel: "Initial Launch",
      recipientMode: "ALL",
      templateName: campaign.emailConfig?.templateName || campaign.whatsappConfig?.templateName || "",
      subject: campaign.emailConfig?.subject || "",
      recipientCount: campaign.metrics?.totalRecipients || 0,
      scheduledFor: campaign.scheduledAt || campaign.createdAt,
      executedAt: campaign.startedAt || campaign.completedAt || null,
      triggeredByName: "",
      notes: "",
      createdAt: campaign.createdAt,
    });
  }

  let autoSeq = runsByKey.size + 1;
  for (const rk of new Set([...batchesByRun.keys(), ...logsByRun.keys()])) {
    if (!runsByKey.has(rk)) {
      const runBatches = batchesByRun.get(rk) || [];
      const firstBatch = runBatches[0] || {};
      const logMeta = logsByRun.get(rk) || {};
      const batchRecCount = runBatches.reduce((sum, b) => sum + (b.recipients?.length || 0), 0);
      runsByKey.set(rk, {
        runNumber: autoSeq++,
        runKey: rk,
        triggerType: firstBatch.triggerType || (rk.includes("-attach-") ? "NEW_CONTACT_SCHEDULE" : "RESCHEDULE_NEW_ONLY"),
        runLabel: firstBatch.runLabel || (rk.includes("-attach-") ? "Attached New Contact" : `Run (${rk})`),
        recipientMode: "NEW_ONLY",
        templateName: firstBatch.templateName || campaign.emailConfig?.templateName || "",
        subject: firstBatch.subjectSnapshot || campaign.emailConfig?.subject || "",
        recipientCount: Math.max(batchRecCount, logMeta.totalLogs || 0),
        scheduledFor: firstBatch.scheduledFor || firstBatch.createdAt || logMeta.lastDispatchedAt || campaign.createdAt,
        executedAt: logMeta.lastDispatchedAt || firstBatch.completedAt || null,
        triggeredByName: firstBatch.triggeredByName || "",
        notes: "",
        createdAt: firstBatch.createdAt || logMeta.lastDispatchedAt || campaign.createdAt,
      });
    }
  }

  const enriched = [];
  for (const [rk, entry] of runsByKey.entries()) {
    const runBatches = batchesByRun.get(rk) || [];
    const logMeta = logsByRun.get(rk) || {};
    const statusSet = new Set(runBatches.map((b) => b.status));
    const queuedCount = runBatches
      .filter((b) => ["PENDING", "SCHEDULED", "PROCESSING", "PAUSED"].includes(b.status))
      .reduce((sum, b) => sum + (b.recipients?.length || 0), 0);
    const totalInBatches = runBatches.reduce((sum, b) => sum + (b.recipients?.length || 0), 0);
    const activeFutureDates = runBatches
      .filter((b) => b.status === "SCHEDULED" && b.scheduledFor)
      .map((b) => new Date(b.scheduledFor))
      .sort((a, b) => a - b);

    const sentCount = logMeta.sentCount || 0;
    const openedCount = logMeta.openedCount || 0;
    const clickedCount = logMeta.clickedCount || 0;
    const failedCount = logMeta.failedCount || 0;
    const deletedCount = logMeta.deletedCount || 0;

    let status = "COMPLETED";
    if (statusSet.has("PROCESSING")) status = "PROCESSING";
    else if (statusSet.has("PENDING")) status = "PENDING";
    else if (statusSet.has("SCHEDULED")) status = "SCHEDULED";
    else if (statusSet.has("PAUSED")) status = "PAUSED";
    else if (sentCount + failedCount > 0 || statusSet.has("COMPLETED")) {
      status = failedCount > 0 && sentCount > 0 ? "PARTIALLY_COMPLETED" : failedCount > 0 && sentCount === 0 ? "FAILED" : "COMPLETED";
    } else if (statusSet.has("CANCELLED")) {
      status = "CANCELLED";
    } else if (campaign.status) {
      status = campaign.status;
    }

    const sampleRecipients = [];
    for (const b of runBatches) {
      for (const r of b.recipients || []) {
        sampleRecipients.push({
          name: r.name || "",
          email: r.email || "",
          phone: r.phone || "",
        });
        if (sampleRecipients.length >= 5) break;
      }
      if (sampleRecipients.length >= 5) break;
    }

    enriched.push({
      ...entry,
      status,
      scheduledFor: activeFutureDates[0] || entry.scheduledFor,
      recipientCount: Math.max(entry.recipientCount || 0, totalInBatches, logMeta.totalLogs || 0),
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      failedCount,
      deletedCount,
      batchCount: runBatches.length,
      canCancel: statusSet.has("SCHEDULED") || statusSet.has("PENDING"),
      canSendNow: statusSet.has("SCHEDULED"),
      sampleRecipients,
    });
  }

  return enriched.sort((a, b) => (b.runNumber - a.runNumber) || (new Date(b.createdAt) - new Date(a.createdAt)));
}

async function getCampaignRunRecipients(req, res) {
  const { id, runKey } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, "Invalid campaign ID.");
  }
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId }).lean();
  if (!campaign) throw new AppError(404, "Campaign not found.");

  const safeRunKey = String(runKey || "r1").trim();
  const searchStr = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";

  const [batches, logs] = await Promise.all([
    CampaignBatch.find({ campaignId: id, companyId: req.companyId, runKey: safeRunKey }).sort({ batchNumber: 1 }).lean(),
    CampaignLog.find({ campaignId: id, companyId: req.companyId, runKey: safeRunKey })
      .select("recipientId recipientName recipientEmail recipientPhone status deliveryState openCount clickCount dispatchedAt firstOpenedAt errorMessage")
      .lean(),
  ]);

  const logByIdentity = new Map();
  for (const log of logs) {
    if (log.recipientId) logByIdentity.set(`id:${log.recipientId}`, log);
    if (log.recipientEmail) logByIdentity.set(`email:${String(log.recipientEmail).toLowerCase()}`, log);
    if (log.recipientPhone) logByIdentity.set(`phone:${String(log.recipientPhone)}`, log);
  }

  const combined = [];
  const seenKey = new Set();

  for (const b of batches) {
    for (const r of b.recipients || []) {
      const idKey = r.recipientId || r.contactId ? `id:${r.recipientId || r.contactId}` : "";
      const emailKey = r.email ? `email:${String(r.email).toLowerCase()}` : "";
      const phoneKey = r.phone ? `phone:${String(r.phone)}` : "";
      const matchedLog = (idKey && logByIdentity.get(idKey)) || (emailKey && logByIdentity.get(emailKey)) || (phoneKey && logByIdentity.get(phoneKey)) || null;
      const dedupeKey = idKey || emailKey || phoneKey || `${combined.length}`;
      if (seenKey.has(dedupeKey)) continue;
      seenKey.add(dedupeKey);

      combined.push({
        contactId: r.recipientId || r.contactId || matchedLog?.recipientId || null,
        name: r.name || matchedLog?.recipientName || "Recipient",
        email: r.email || matchedLog?.recipientEmail || "",
        phone: r.phone || matchedLog?.recipientPhone || "",
        batchId: String(b._id),
        batchStatus: b.status,
        scheduledFor: b.scheduledFor || campaign.scheduledAt || null,
        status: matchedLog ? matchedLog.status : b.status === "CANCELLED" ? "CANCELLED" : b.status === "SCHEDULED" ? "SCHEDULED" : "PENDING",
        deliveryState: matchedLog?.deliveryState || null,
        openCount: matchedLog?.openCount || 0,
        clickCount: matchedLog?.clickCount || 0,
        dispatchedAt: matchedLog?.dispatchedAt || null,
        errorMessage: matchedLog?.errorMessage || "",
        logId: matchedLog?._id || null,
      });
    }
  }

  // Fallback for legacy runs whose batch docs were removed previously
  for (const log of logs) {
    const idKey = log.recipientId ? `id:${log.recipientId}` : "";
    const emailKey = log.recipientEmail ? `email:${String(log.recipientEmail).toLowerCase()}` : "";
    const phoneKey = log.recipientPhone ? `phone:${String(log.recipientPhone)}` : "";
    const dedupeKey = idKey || emailKey || phoneKey;
    if (dedupeKey && seenKey.has(dedupeKey)) continue;
    if (dedupeKey) seenKey.add(dedupeKey);

    combined.push({
      contactId: log.recipientId || null,
      name: log.recipientName || "Recipient",
      email: log.recipientEmail || "",
      phone: log.recipientPhone || "",
      batchId: null,
      batchStatus: "COMPLETED",
      scheduledFor: log.dispatchedAt || null,
      status: log.status,
      deliveryState: log.deliveryState || null,
      openCount: log.openCount || 0,
      clickCount: log.clickCount || 0,
      dispatchedAt: log.dispatchedAt || null,
      errorMessage: log.errorMessage || "",
      logId: log._id,
    });
  }

  const filtered = searchStr
    ? combined.filter((item) =>
        `${item.name} ${item.email} ${item.phone} ${item.status}`.toLowerCase().includes(searchStr)
      )
    : combined;

  return res.json({
    success: true,
    data: {
      runKey: safeRunKey,
      total: filtered.length,
      recipients: filtered,
    },
  });
}

async function cancelCampaignRun(req, res) {
  const { id, runKey } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new AppError(400, "Invalid campaign ID.");
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");

  const result = await CampaignBatch.updateMany(
    {
      campaignId: campaign._id,
      companyId: req.companyId,
      runKey: String(runKey || ""),
      status: { $in: ["PENDING", "SCHEDULED"] },
    },
    { $set: { status: "CANCELLED", lastError: `Cancelled by ${req.user?.name || req.user?.email || "user"}` } }
  );

  if (!result.modifiedCount) {
    throw new AppError(400, "No pending or scheduled batches remain for this run.");
  }

  await recalculateCampaignMetrics(campaign._id).catch(() => null);
  const updated = await Campaign.findById(campaign._id).lean();
  return res.json({
    success: true,
    data: {
      cancelledBatches: result.modifiedCount,
      campaign: updated,
      message: "Scheduled run cancelled successfully.",
    },
  });
}

async function sendCampaignRunNow(req, res) {
  const { id, runKey } = req.params;
  if (!mongoose.isValidObjectId(id)) throw new AppError(400, "Invalid campaign ID.");
  const campaign = await Campaign.findOne({ _id: id, companyId: req.companyId });
  if (!campaign) throw new AppError(404, "Campaign not found.");

  const now = new Date();
  const result = await CampaignBatch.updateMany(
    {
      campaignId: campaign._id,
      companyId: req.companyId,
      runKey: String(runKey || ""),
      status: "SCHEDULED",
    },
    { $set: { status: "PENDING", scheduledFor: now } }
  );

  if (!result.modifiedCount) {
    throw new AppError(400, "No future scheduled batches found for this run.");
  }

  if (["SCHEDULED", "COMPLETED", "PARTIALLY_COMPLETED", "PAUSED", "FAILED"].includes(campaign.status)) {
    campaign.status = "PENDING";
    campaign.scheduledAt = null;
    await campaign.save();
  }

  return res.json({
    success: true,
    data: {
      queuedBatches: result.modifiedCount,
      message: "Run moved to immediate send queue.",
    },
  });
}

module.exports = {
  createCampaign,
  getCampaigns,
  getCampaignById,
  getCampaignRunRecipients,
  cancelCampaignRun,
  sendCampaignRunNow,
  getCampaignAnalytics,
  getCampaignFollowUps,
  createCampaignFollowUp,
  cancelCampaignFollowUp,
  getCampaignOccurrences,
  pauseRecurrence,
  resumeRecurrence,
  cancelRecurrence,
  getDeliveryBreakdown,
  getCampaignLogDetail,
  cancelCampaign,
  pauseCampaign,
  resumeCampaign,
  cloneCampaign,
  requestCampaignApproval,
  approveCampaign,
  validateCampaign,
  getCampaignVersions,
  compareCampaigns,
  rescheduleCampaign,
  previewRescheduleAudience,
  deleteCampaign,
  deleteCampaignLog,
  bulkDeleteCampaignLogs,
  restoreCampaignLog,
  getAudienceCount,
  testSend,
  simulateLogEngagement,
  recalculateCampaignMetrics,
};
