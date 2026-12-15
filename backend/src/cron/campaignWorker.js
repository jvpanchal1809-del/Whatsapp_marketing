const cron = require("node-cron");
const os = require("os");
const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignLog = require("../models/CampaignLog");
const DeliveryAttempt = require("../models/DeliveryAttempt");
const Company = require("../models/Company");
const { syncDeletedEmailsFromImap } = require("../services/imapSyncService");
const emailService = require("../services/emailService");
const whatsappDispatcher = require("../services/whatsappDispatcher");
const { computeNextBackoffMs } = require("../services/smtpProviderService");
const { processDueWorkflowExecutions } = require("../services/automationEngineService");
const { resolveAudience } = require("../services/audienceService");
const { createBatchesForCampaign, recordCampaignVersion } = require("../services/campaignBatchBuilder");
const {
  resolveEffectiveCampaignPolicy,
  isEffectiveQuietHoursActive,
  claimDailyFrequencySlot,
  releaseDailyFrequencySlot,
} = require("../services/sendingPolicyService");
const {
  syncFollowUpAnchorsOnCompletion,
  processDueFollowUps,
} = require("../services/campaignFollowUpService");
const {
  DEFAULT_TIMEZONE,
  normalizeTimezone,
  computeNextFutureOccurrence,
  isTimezoneInQuietHours,
} = require("../services/timezoneService");

let lastWorkerHeartbeatAt = new Date();

function isInQuietHours(quietHours, timeZone = DEFAULT_TIMEZONE, refDate = new Date()) {
  return isTimezoneInQuietHours(quietHours, timeZone, refDate);
}

const MAX_CONCURRENT = parseInt(process.env.MAX_CONCURRENT_BATCHES || "3", 10);
const THROTTLE_MS = parseInt(process.env.EMAIL_DELAY_MS || "800", 10);
const BATCH_LEASE_MS = 5 * 60 * 1000;
const WORKER_ID = `${os.hostname()}-${process.pid}`;

let cronTask = null;
let imapCronTask = null;
let isShuttingDown = false;

function initCampaignCron() {
  if (cronTask) return;

  cronTask = cron.schedule("*/15 * * * * *", async () => {
    if (isShuttingDown) return;
    lastWorkerHeartbeatAt = new Date();
    try {
      await recoverStuckBatches();
      await triggerScheduledCampaigns();
      await processRecurringCampaigns();
      await processDueFollowUps();
      await processPendingBatches();
      await processTransientRetries();
      await processDueWorkflowExecutions();
    } catch (err) {
      console.error("[CAMPAIGN WORKER CRON ERROR]", err.message);
    }
  });

  if (!imapCronTask) {
    imapCronTask = cron.schedule("*/2 * * * *", async () => {
      if (isShuttingDown) return;
      try {
        await syncDeletedEmailsFromImap();
      } catch (err) {
        console.error("[IMAP SYNC CRON ERROR]", err.message);
      }
    });
  }

  console.log(`⚡ Campaign Worker Engine initialized (worker=${WORKER_ID}, interval=15s).`);
}

function stopCampaignCron() {
  isShuttingDown = true;
  if (cronTask) cronTask.stop();
  if (imapCronTask) imapCronTask.stop();
}

/**
 * 1. Crash Recovery: Reset batches with expired leases or stuck > 10 minutes back to PENDING
 */
async function recoverStuckBatches() {
  const now = new Date();
  const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1000);
  const result = await CampaignBatch.updateMany(
    {
      status: "PROCESSING",
      $or: [
        { leaseExpiresAt: { $lte: now } },
        { leaseExpiresAt: null, updatedAt: { $lte: tenMinutesAgo } },
      ],
    },
    { $set: { status: "PENDING", workerId: null, leaseExpiresAt: null }, $inc: { retryCount: 1 } }
  );

  if (result.modifiedCount > 0) {
    console.warn(`[RECOVERY] Recovered ${result.modifiedCount} expired/stuck batches back to PENDING.`);
  }
}

/**
 * 2. Activate Scheduled Campaigns & due timezone batches whose UTC time has arrived
 */
async function triggerScheduledCampaigns(now = new Date()) {
  const dueCampaigns = await Campaign.find({
    status: "SCHEDULED",
    $or: [{ scheduledAt: { $lte: now } }, { "timezoneConfig.mode": "RECIPIENT_LOCAL" }],
  }).select("_id scheduledAt timezoneConfig");

  for (const camp of dueCampaigns) {
    const dueBatchesRes = await CampaignBatch.updateMany(
      {
        campaignId: camp._id,
        status: "SCHEDULED",
        $or: [{ scheduledFor: null }, { scheduledFor: { $lte: now } }],
      },
      { $set: { status: "PENDING" } }
    );
    const hasPendingBatch = (dueBatchesRes.modifiedCount || 0) > 0 || (await CampaignBatch.exists({ campaignId: camp._id, status: "PENDING" }));
    const hasFutureScheduledBatch = await CampaignBatch.exists({ campaignId: camp._id, status: "SCHEDULED", scheduledFor: { $gt: now } });
    if (((camp.scheduledAt && camp.scheduledAt <= now) || (hasPendingBatch && !hasFutureScheduledBatch))) {
      await Campaign.updateOne({ _id: camp._id, status: "SCHEDULED" }, { $set: { status: "PENDING" } });
    }
  }

  // Promote due attached contact batches on COMPLETED / PARTIALLY_COMPLETED / timezone campaigns
  const extraDueBatchCampaignIds = await CampaignBatch.find({
    status: "SCHEDULED",
    scheduledFor: { $lte: now },
  }).distinct("campaignId");

  if (extraDueBatchCampaignIds.length) {
    const promotableCampaigns = await Campaign.find({
      _id: { $in: extraDueBatchCampaignIds },
      status: { $in: ["PENDING", "QUEUED", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
    }).select("_id status").lean();

    if (promotableCampaigns.length) {
      await CampaignBatch.updateMany(
        {
          campaignId: { $in: promotableCampaigns.map((c) => c._id) },
          status: "SCHEDULED",
          scheduledFor: { $lte: now },
        },
        { $set: { status: "PENDING" } }
      );
      const finishedIds = promotableCampaigns
        .filter((c) => ["COMPLETED", "PARTIALLY_COMPLETED"].includes(c.status))
        .map((c) => c._id);
      if (finishedIds.length) {
        await Campaign.updateMany({ _id: { $in: finishedIds } }, { $set: { status: "PENDING" } });
      }
    }
  }
}

/**
 * 2B. Atomically trigger recurring campaign occurrences without duplicate spawns or missed backfills
 */
async function processRecurringCampaigns(now = new Date()) {
  const dueMasters = await Campaign.find({
    "recurrence.frequency": { $in: ["DAILY", "WEEKLY", "MONTHLY", "CUSTOM"] },
    "recurrence.paused": false,
    "recurrence.cancelledAt": null,
    "recurrence.nextRunAt": { $lte: now },
    status: { $nin: ["DRAFT", "PENDING_APPROVAL", "CANCELLED", "PAUSED"] },
  }).lean();

  const companyIds = [...new Set(dueMasters.map((m) => String(m.companyId)).filter(Boolean))];
  const companyDocs = companyIds.length
    ? await Company.find({ _id: { $in: companyIds } }).select("defaultTimezone sendingPolicies").lean()
    : [];
  const companyMap = new Map(companyDocs.map((co) => [String(co._id), co]));

  for (const master of dueMasters) {
    const rec = master.recurrence || {};
    if (rec.endDate && now.getTime() > new Date(rec.endDate).getTime()) {
      await Campaign.updateOne({ _id: master._id }, { $set: { "recurrence.nextRunAt": null } });
      continue;
    }
    const maxOcc = Number(rec.maxOccurrences || 0);
    const currentCount = Number(rec.occurrenceCount || 0);
    if (maxOcc > 0 && currentCount >= maxOcc) {
      await Campaign.updateOne({ _id: master._id }, { $set: { "recurrence.nextRunAt": null } });
      continue;
    }

    const masterCompany = companyMap.get(String(master.companyId)) || {};
    const masterPolicy = resolveEffectiveCampaignPolicy(masterCompany, master).effective;
    const campTz = normalizeTimezone(masterPolicy.timezoneConfig?.campaignTimezone || master.timezoneConfig?.campaignTimezone, DEFAULT_TIMEZONE);
    const nextFuture = computeNextFutureOccurrence(rec.nextRunAt, rec, campTz, now);
    const nextOccCount = currentCount + 1;
    const hasMore = Boolean(nextFuture) && (maxOcc <= 0 || nextOccCount < maxOcc);

    const claimed = await Campaign.findOneAndUpdate(
      {
        _id: master._id,
        "recurrence.nextRunAt": rec.nextRunAt,
        "recurrence.paused": false,
        "recurrence.cancelledAt": null,
      },
      {
        $set: { "recurrence.nextRunAt": hasMore ? nextFuture : null },
        $inc: { "recurrence.occurrenceCount": 1 },
      },
      { returnDocument: "after" }
    );
    if (!claimed) continue; // Another worker atomically claimed this slot

    const occurrenceIndex = Number(claimed.recurrence?.occurrenceCount || 1);
    const occurrenceKey = `${master._id}:${occurrenceIndex}`;

    let recipients = [];
    try {
      recipients = await resolveAudience(master.companyId, master.audienceFilter || {}, master.channel);
    } catch (err) {
      console.warn(`[RECURRING AUDIENCE ERROR] Master ${master._id}:`, err.message);
      recipients = [];
    }

    if (!recipients.length) continue;

    try {
      const child = await Campaign.create({
        campaignName: `${master.campaignName} (#${occurrenceIndex})`.slice(0, 140),
        companyId: master.companyId,
        createdBy: master.createdBy,
        channel: master.channel,
        objective: master.objective,
        folder: master.folder || "General",
        tags: master.tags || [],
        quietHours: masterPolicy.quietHours,
        frequencyCap: { maxPerDay: masterPolicy.maxEmailsPerContactPerDay },
        timezoneConfig: masterPolicy.timezoneConfig,
        recurrence: {
          frequency: "NONE",
          intervalDays: 1,
          parentCampaignId: master._id,
          occurrenceIndex,
          occurrenceKey,
        },
        approval: { required: false, status: "NOT_REQUIRED" },
        publicBaseUrl: master.publicBaseUrl || "",
        audienceFilter: master.audienceFilter || {},
        emailConfig: master.emailConfig || {},
        whatsappConfig: master.whatsappConfig || {},
        metrics: { totalRecipients: recipients.length, processedCount: 0, successCount: 0, failedCount: 0, skippedCount: 0, openCount: 0, clickCount: 0, progress: 0 },
        currentVersion: 1,
        status: "PENDING",
        scheduledAt: now,
      });

      await recordCampaignVersion(child, master.createdBy, `Recurring occurrence #${occurrenceIndex} from campaign ${master._id}`);
      await createBatchesForCampaign({
        campaign: child,
        recipients,
        batchStatus: "PENDING",
        runKey: "r1",
        company: masterCompany,
      });
    } catch (err) {
      if (err?.code === 11000) {
        console.warn(`[RECURRING DUPLICATE GUARD] Occurrence key ${occurrenceKey} already exists; skipped.`);
      } else {
        console.error(`[RECURRING SPAWN ERROR] Master ${master._id}:`, err.message);
      }
    }
  }
}

/**
 * 3. Atomically claim and process available batch slots (worker-safe against race conditions)
 */
async function processPendingBatches(now = new Date()) {
  const runningCount = await CampaignBatch.countDocuments({ status: "PROCESSING" });
  const availableSlots = MAX_CONCURRENT - runningCount;
  if (availableSlots <= 0) return;

  const pendingBatchCampaignIds = await CampaignBatch.find({ status: "PENDING" }).distinct("campaignId");
  const activeCampaigns = await Campaign.find({
    $or: [
      { status: { $in: ["PENDING", "QUEUED", "PROCESSING"] } },
      ...(pendingBatchCampaignIds.length
        ? [{ _id: { $in: pendingBatchCampaignIds }, status: { $nin: ["DRAFT", "PENDING_APPROVAL", "PAUSED", "CANCELLED"] } }]
        : []),
    ],
  }).select("_id companyId quietHours frequencyCap timezoneConfig approval").lean();

  const batchCompanyIds = [...new Set(activeCampaigns.map((c) => String(c.companyId)).filter(Boolean))];
  const batchCompanyDocs = batchCompanyIds.length
    ? await Company.find({ _id: { $in: batchCompanyIds } }).select("defaultTimezone sendingPolicies").lean()
    : [];
  const batchCompanyMap = new Map(batchCompanyDocs.map((co) => [String(co._id), co]));

  const campaignMap = new Map();
  const runnableCampaigns = activeCampaigns.filter((c) => {
    const companyDoc = batchCompanyMap.get(String(c.companyId)) || {};
    const policyRes = resolveEffectiveCampaignPolicy(companyDoc, c);
    campaignMap.set(String(c._id), { campaign: c, policyRes });
    if (policyRes.effective.timezoneConfig.mode === "RECIPIENT_LOCAL") return true; // checked per-batch timezone below
    const tz = policyRes.effective.timezoneConfig.campaignTimezone || DEFAULT_TIMEZONE;
    return !isEffectiveQuietHoursActive(policyRes, tz, now);
  });
  if (!runnableCampaigns.length) return;

  const activeCampaignIds = runnableCampaigns.map((c) => c._id);

  for (let slot = 0; slot < availableSlots; slot++) {
    if (isShuttingDown) break;
    const claimTime = new Date();
    const claimedBatch = await CampaignBatch.findOneAndUpdate(
      {
        status: "PENDING",
        campaignId: { $in: activeCampaignIds },
        $or: [{ scheduledFor: null }, { scheduledFor: { $lte: claimTime } }],
      },
      {
        $set: {
          status: "PROCESSING",
          workerId: WORKER_ID,
          leaseExpiresAt: new Date(claimTime.getTime() + BATCH_LEASE_MS),
          startedAt: claimTime,
        },
      },
      { sort: { scheduledFor: 1, createdAt: 1 }, returnDocument: "after" }
    );

    if (!claimedBatch) break;

    const entry = campaignMap.get(String(claimedBatch.campaignId));
    if (entry && isEffectiveQuietHoursActive(entry.policyRes, claimedBatch.timezoneGroup || entry.policyRes.effective.timezoneConfig.campaignTimezone || DEFAULT_TIMEZONE, claimTime)) {
      // Hold batch cleanly back to PENDING until local quiet hours end
      await CampaignBatch.updateOne(
        { _id: claimedBatch._id },
        { $set: { status: "PENDING", workerId: null, leaseExpiresAt: null } }
      );
      continue;
    }

    await Campaign.updateOne(
      { _id: claimedBatch.campaignId, status: { $in: ["PENDING", "QUEUED"] } },
      { $set: { status: "PROCESSING", startedAt: claimTime } }
    );

    executeSingleBatch(claimedBatch).catch((err) =>
      console.error(`[BATCH EXECUTION ERROR] Batch ${claimedBatch._id}:`, err.message)
    );
  }
}

/**
 * 4. Execute all recipients in a single batch with pause/cancel guards and lease renewal
 */
async function executeSingleBatch(batch) {
  const campaign = await Campaign.findById(batch.campaignId);
  if (!campaign || campaign.status === "CANCELLED" || campaign.status === "PAUSED") {
    batch.status = campaign?.status === "PAUSED" ? "PAUSED" : "CANCELLED";
    batch.workerId = null;
    batch.leaseExpiresAt = null;
    await batch.save();
    return;
  }

  const companyDoc = await Company.findById(campaign.companyId).select("defaultTimezone sendingPolicies").lean();
  const policyRes = resolveEffectiveCampaignPolicy(companyDoc || {}, campaign);
  const maxPerDay = Number(policyRes.effective.maxEmailsPerContactPerDay || 0);
  const capTimezone = policyRes.effective.workspaceCapTimezone || DEFAULT_TIMEZONE;
  const provRatePerMin = Number(policyRes.effective.providerMaxEmailsPerMinute || 0);
  const policyThrottleMs = provRatePerMin > 0 ? Math.ceil(60000 / provRatePerMin) : 0;
  const effectiveThrottleMs = Math.max(THROTTLE_MS, policyThrottleMs);

  let success = 0;
  let failed = 0;
  let skipped = 0;

  for (const recipient of batch.recipients) {
    if (isShuttingDown) {
      batch.status = "PENDING";
      batch.workerId = null;
      batch.leaseExpiresAt = null;
      await batch.save();
      return;
    }

    const freshCampaign = await Campaign.findById(campaign._id).select("status");
    if (freshCampaign && (freshCampaign.status === "CANCELLED" || freshCampaign.status === "PAUSED")) {
      batch.status = freshCampaign.status;
      batch.workerId = null;
      batch.leaseExpiresAt = null;
      await batch.save();
      return;
    }

    // Renew lease heartbeat periodically
    await CampaignBatch.updateOne(
      { _id: batch._id, workerId: WORKER_ID },
      { $set: { leaseExpiresAt: new Date(Date.now() + BATCH_LEASE_MS) } }
    ).catch(() => {});

    // Atomic per-contact daily frequency cap across all workspace campaigns (resets midnight in workspace timezone)
    let skipEmailDueToCap = false;
    let claimedSlot = null;
    if (maxPerDay > 0 && (campaign.channel === "email" || campaign.channel === "both") && recipient.email) {
      claimedSlot = await claimDailyFrequencySlot({
        companyId: campaign.companyId,
        email: recipient.email,
        maxPerDay,
        timeZone: capTimezone,
      });
      if (!claimedSlot.allowed) {
        skipEmailDueToCap = true;
        const runKey = batch.runKey || `r${campaign.runVersion || 1}`;
        const emailNorm = String(recipient.email).trim().toLowerCase();
        const skipKey = `email:${runKey}:${emailNorm}`;
        await CampaignLog.updateOne(
          { campaignId: campaign._id, idempotencyKey: skipKey },
          {
            $setOnInsert: {
              campaignId: campaign._id,
              batchId: batch._id,
              companyId: campaign.companyId,
              recipientId: recipient.recipientId || null,
              channel: "email",
              recipientEmail: emailNorm,
              recipientPhone: recipient.phone || "",
              recipientName: recipient.name || "",
              idempotencyKey: skipKey,
              runKey,
              campaignVersion: campaign.currentVersion || campaign.runVersion || 1,
              status: "SKIPPED",
              deliveryState: "FREQUENCY_CAPPED",
              errorMessage: `Skipped by workspace frequency cap (${maxPerDay}/day in ${capTimezone} for ${claimedSlot.dateKey})`,
            },
          },
          { upsert: true }
        ).catch(() => {});

        if (campaign.channel === "email") {
          skipped++;
          continue;
        }
      }
    }

    let recipientSuccess = false;

    if (!skipEmailDueToCap && (campaign.channel === "email" || campaign.channel === "both") && recipient.email) {
      try {
        const res = await emailService.sendCampaignEmail(campaign, batch, recipient);
        if (res && res.success) {
          recipientSuccess = true;
        } else if (res && res.suppressed && claimedSlot && !claimedSlot.unlimited) {
          // Local suppression blocked before SMTP send — do not consume daily cap slot
          await releaseDailyFrequencySlot({
            companyId: campaign.companyId,
            email: recipient.email,
            dateKey: claimedSlot.dateKey,
          });
        }
      } catch (err) {
        console.warn(`[WORKER EMAIL FAIL] Recipient ${recipient.email}:`, err.message);
      }
    }

    if ((campaign.channel === "whatsapp" || campaign.channel === "both") && recipient.phone) {
      try {
        const res = await whatsappDispatcher.sendCampaignWhatsApp(campaign, batch, recipient);
        if (res && res.success) recipientSuccess = true;
      } catch (err) {
        console.warn(`[WORKER WHATSAPP FAIL] Recipient ${recipient.phone}:`, err.message);
      }
    }

    if (recipientSuccess) success++;
    else if (skipEmailDueToCap && campaign.channel === "both" && !recipient.phone) skipped++;
    else failed++;

    if (effectiveThrottleMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, effectiveThrottleMs));
    }
  }

  batch.processedCount = success + failed + skipped;
  batch.successCount = success;
  batch.failedCount = failed;
  batch.skippedCount = skipped;
  batch.status = "COMPLETED";
  batch.workerId = null;
  batch.leaseExpiresAt = null;
  batch.completedAt = new Date();
  await batch.save();

  await recalculateCampaignMetrics(campaign._id);
}

/**
 * 5. Update overall campaign metrics and mark COMPLETED when done
 */
async function recalculateCampaignMetrics(campaignId) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) return;

  const batches = await CampaignBatch.find({ campaignId });
  let totalProcessed = 0;
  let totalSuccess = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let allBatchesFinished = true;

  for (const b of batches) {
    if (b.status === "COMPLETED") {
      totalProcessed += b.processedCount;
      totalSuccess += b.successCount;
      totalFailed += b.failedCount;
      totalSkipped += b.skippedCount || 0;
    } else if (b.status !== "CANCELLED") {
      allBatchesFinished = false;
    }
  }

  const CampaignLog = require("../models/CampaignLog");
  const [openCount, clickCount, logSuccessCount, logFailedCount, totalLogCount] = await Promise.all([
    CampaignLog.countDocuments({
      campaignId,
      $or: [{ status: { $in: ["OPENED", "CLICKED"] } }, { openCount: { $gt: 0 } }],
    }),
    CampaignLog.countDocuments({
      campaignId,
      $or: [{ status: "CLICKED" }, { clickCount: { $gt: 0 } }],
    }),
    CampaignLog.countDocuments({
      campaignId,
      status: { $in: ["SENT", "OPENED", "CLICKED"] },
    }),
    CampaignLog.countDocuments({
      campaignId,
      status: "FAILED",
    }),
    CampaignLog.countDocuments({ campaignId }),
  ]);

  const effectiveSuccess = Math.max(totalSuccess, logSuccessCount);
  const effectiveFailed = Math.max(totalFailed, logFailedCount);
  const effectiveProcessed = Math.max(totalProcessed, logSuccessCount + logFailedCount + totalSkipped);
  const effectiveExpected = Math.max(campaign.metrics?.totalRecipients || 0, totalLogCount, 1);
  const reconciledProgress = Math.min(100, Math.round((effectiveProcessed / effectiveExpected) * 100));

  campaign.metrics.totalRecipients = effectiveExpected;
  campaign.metrics.processedCount = effectiveProcessed;
  campaign.metrics.successCount = effectiveSuccess;
  campaign.metrics.failedCount = effectiveFailed;
  campaign.metrics.skippedCount = totalSkipped;
  campaign.metrics.openCount = openCount;
  campaign.metrics.clickCount = clickCount;
  campaign.metrics.progress = reconciledProgress;

  if (allBatchesFinished && !["CANCELLED", "PAUSED"].includes(campaign.status)) {
    campaign.status = effectiveFailed > 0 && effectiveSuccess > 0
      ? "PARTIALLY_COMPLETED"
      : (effectiveFailed > 0 && effectiveSuccess === 0 ? "FAILED" : "COMPLETED");
    campaign.completedAt = new Date();
  }

  await campaign.save();
  if (["COMPLETED", "PARTIALLY_COMPLETED"].includes(campaign.status)) {
    await syncFollowUpAnchorsOnCompletion(campaign).catch(() => {});
  }
}

function getWorkerHealthStatus() {
  return {
    workerId: WORKER_ID,
    running: Boolean(cronTask) && !isShuttingDown,
    lastHeartbeatAt: lastWorkerHeartbeatAt,
    maxConcurrentBatches: MAX_CONCURRENT,
  };
}

async function processTransientRetries() {
  const MAX_RETRIES = 3;
  const now = new Date();
  const due = await DeliveryAttempt.find({
    retryable: true,
    errorCategory: "TRANSIENT",
    attemptNumber: { $lt: MAX_RETRIES },
    nextRetryAt: { $lte: now },
  })
    .sort({ nextRetryAt: 1 })
    .limit(10);

  for (const attempt of due) {
    const claimed = await DeliveryAttempt.findOneAndUpdate(
      { _id: attempt._id, retryable: true },
      { $set: { retryable: false } },
      { returnDocument: "after" }
    );
    if (!claimed) continue;

    const campaign = await Campaign.findById(claimed.campaignId);
    if (!campaign || ["PAUSED", "CANCELLED"].includes(campaign.status)) continue;

    const batch = claimed.batchId ? await CampaignBatch.findById(claimed.batchId) : { _id: "retry-batch", runKey: `r${campaign.runVersion || 1}` };
    const nextAttemptNum = (claimed.attemptNumber || 1) + 1;

    try {
      await emailService.sendCampaignEmail(campaign, batch || { _id: "retry-batch", runKey: `r${campaign.runVersion || 1}` }, {
        email: claimed.recipientEmail,
        phone: claimed.recipientPhone,
        name: claimed.recipientEmail?.split("@")[0] || "Customer",
      });
    } catch (err) {
      if (nextAttemptNum < MAX_RETRIES) {
        await DeliveryAttempt.create({
          campaignId: campaign._id,
          batchId: claimed.batchId,
          companyId: claimed.companyId,
          logId: claimed.logId,
          channel: "email",
          recipientEmail: claimed.recipientEmail,
          recipientPhone: claimed.recipientPhone,
          attemptNumber: nextAttemptNum,
          status: "DEFERRED",
          errorCategory: "TRANSIENT",
          errorMessage: err.message,
          retryable: true,
          nextRetryAt: new Date(Date.now() + computeNextBackoffMs(nextAttemptNum)),
          workerId: WORKER_ID,
        }).catch(() => {});
      }
    }
  }
}

module.exports = {
  initCampaignCron,
  stopCampaignCron,
  recoverStuckBatches,
  triggerScheduledCampaigns,
  processRecurringCampaigns,
  processPendingBatches,
  executeSingleBatch,
  recalculateCampaignMetrics,
  getWorkerHealthStatus,
  processTransientRetries,
  processDueFollowUps,
};
