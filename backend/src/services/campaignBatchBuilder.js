const Company = require("../models/Company");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignVersion = require("../models/CampaignVersion");
const {
  DEFAULT_TIMEZONE,
  normalizeTimezone,
  resolveContactTimezone,
  computeScheduledUtcForTimezone,
} = require("./timezoneService");

const BATCH_SIZE = 50;
const BATCH_INSERT_CHUNK = 200; // Insert 200 batches (10k recipients) per DB roundtrip

async function recordCampaignVersion(campaign, userId = null, notes = "") {
  const versionNumber = Number(campaign.currentVersion || 1);
  await CampaignVersion.findOneAndUpdate(
    { campaignId: campaign._id, versionNumber },
    {
      $setOnInsert: {
        campaignId: campaign._id,
        companyId: campaign.companyId,
        versionNumber,
        campaignName: campaign.campaignName,
        channel: campaign.channel,
        subject: campaign.emailConfig?.subject || "",
        previewText: campaign.emailConfig?.previewText || "",
        htmlMessage: campaign.emailConfig?.htmlMessage || "",
        plainText: campaign.emailConfig?.plainText || "",
        fromName: campaign.emailConfig?.fromName || "",
        replyTo: campaign.emailConfig?.replyTo || "",
        whatsappConfig: campaign.whatsappConfig || {},
        audienceFilter: campaign.audienceFilter || {},
        notes,
        createdBy: userId || campaign.createdBy || null,
      },
    },
    { upsert: true }
  ).catch(() => {});
}

/**
 * Slices recipients into 50-item CampaignBatch documents respecting RECIPIENT_LOCAL IANA timezones
 * and streams insertMany in bounded chunks so large audiences keep low memory footprint.
 */
async function createBatchesForCampaign({
  campaign,
  recipients = [],
  batchStatus = "PENDING",
  runKey = "r1",
  company = null,
  triggerType = "INITIAL_LAUNCH",
  runLabel = "",
  triggeredByName = "",
  templateName = "",
  subjectSnapshot = "",
}) {
  if (!recipients.length) return 0;

  const companyDoc = company || (await Company.findById(campaign.companyId).select("defaultTimezone").lean().catch(() => null));
  const tzMode = campaign.timezoneConfig?.mode === "RECIPIENT_LOCAL" ? "RECIPIENT_LOCAL" : "CAMPAIGN_TZ";
  const campTz = normalizeTimezone(campaign.timezoneConfig?.campaignTimezone || companyDoc?.defaultTimezone, DEFAULT_TIMEZONE);
  const referenceDate = campaign.scheduledAt ? new Date(campaign.scheduledAt) : new Date();

  const maxBatchDoc = await CampaignBatch.findOne({ campaignId: campaign._id }).sort({ batchNumber: -1 }).select("batchNumber").lean();
  let batchNumber = (maxBatchDoc?.batchNumber || 0) + 1;
  let totalInserted = 0;
  const resolvedTemplate = templateName || campaign.emailConfig?.templateName || campaign.whatsappConfig?.templateName || "";
  const resolvedSubject = subjectSnapshot || campaign.emailConfig?.subject || "";

  if (tzMode === "RECIPIENT_LOCAL") {
    const groupsByTz = new Map();
    for (const r of recipients) {
      const tz = resolveContactTimezone(r, companyDoc, campaign);
      const list = groupsByTz.get(tz);
      if (list) list.push(r);
      else groupsByTz.set(tz, [r]);
    }

    let pendingInsert = [];
    for (const [tz, tzRecipients] of groupsByTz.entries()) {
      const scheduledFor = computeScheduledUtcForTimezone({
        referenceDate,
        campaignTimezone: campTz,
        targetTimezone: tz,
        sendAtLocalTime: campaign.timezoneConfig?.sendAtLocalTime || "",
        advanceIfPast: Boolean(campaign.scheduledAt),
      });

      for (let i = 0; i < tzRecipients.length; i += BATCH_SIZE) {
        pendingInsert.push({
          campaignId: campaign._id,
          companyId: campaign.companyId,
          batchNumber: batchNumber++,
          runKey,
          triggerType,
          runLabel,
          triggeredByName,
          templateName: resolvedTemplate,
          subjectSnapshot: resolvedSubject,
          timezoneGroup: tz,
          scheduledFor,
          recipients: tzRecipients.slice(i, i + BATCH_SIZE),
          status: batchStatus,
        });
        if (pendingInsert.length >= BATCH_INSERT_CHUNK) {
          await CampaignBatch.insertMany(pendingInsert, { ordered: false });
          totalInserted += pendingInsert.length;
          pendingInsert = [];
        }
      }
    }
    if (pendingInsert.length) {
      await CampaignBatch.insertMany(pendingInsert, { ordered: false });
      totalInserted += pendingInsert.length;
    }
    return totalInserted;
  }

  let pendingInsert = [];
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    pendingInsert.push({
      campaignId: campaign._id,
      companyId: campaign.companyId,
      batchNumber: batchNumber++,
      runKey,
      triggerType,
      runLabel,
      triggeredByName,
      templateName: resolvedTemplate,
      subjectSnapshot: resolvedSubject,
      timezoneGroup: campTz,
      scheduledFor: campaign.scheduledAt || null,
      recipients: recipients.slice(i, i + BATCH_SIZE),
      status: batchStatus,
    });
    if (pendingInsert.length >= BATCH_INSERT_CHUNK) {
      await CampaignBatch.insertMany(pendingInsert, { ordered: false });
      totalInserted += pendingInsert.length;
      pendingInsert = [];
    }
  }
  if (pendingInsert.length) {
    await CampaignBatch.insertMany(pendingInsert, { ordered: false });
    totalInserted += pendingInsert.length;
  }
  return totalInserted;
}

module.exports = {
  BATCH_SIZE,
  recordCampaignVersion,
  createBatchesForCampaign,
};
