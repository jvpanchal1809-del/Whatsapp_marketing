const Campaign = require("../models/Campaign");
const { AppError } = require("../utils/helpers");

const CAMPAIGN_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "SCHEDULED",
  "QUEUED",
  "PENDING",
  "PROCESSING",
  "PAUSED",
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "FAILED",
  "CANCELLED",
];

const CAMPAIGN_TRANSITIONS = {
  DRAFT: new Set(["PENDING_APPROVAL", "APPROVED", "SCHEDULED", "QUEUED", "PENDING", "CANCELLED"]),
  PENDING_APPROVAL: new Set(["APPROVED", "DRAFT", "CANCELLED"]),
  APPROVED: new Set(["SCHEDULED", "QUEUED", "PENDING", "CANCELLED"]),
  SCHEDULED: new Set(["QUEUED", "PENDING", "PAUSED", "CANCELLED", "DRAFT"]),
  QUEUED: new Set(["PENDING", "PROCESSING", "PAUSED", "CANCELLED", "FAILED"]),
  PENDING: new Set(["PROCESSING", "PAUSED", "CANCELLED", "FAILED"]),
  PROCESSING: new Set(["PAUSED", "COMPLETED", "PARTIALLY_COMPLETED", "FAILED", "CANCELLED"]),
  PAUSED: new Set(["SCHEDULED", "QUEUED", "PENDING", "PROCESSING", "CANCELLED"]),
  COMPLETED: new Set(["SCHEDULED", "QUEUED", "PENDING"]), // Allowed only via intentional Reschedule
  PARTIALLY_COMPLETED: new Set(["SCHEDULED", "QUEUED", "PENDING", "CANCELLED"]),
  FAILED: new Set(["SCHEDULED", "QUEUED", "PENDING", "DRAFT", "CANCELLED"]),
  CANCELLED: new Set(["SCHEDULED", "QUEUED", "PENDING", "DRAFT"]),
};

function canTransitionCampaignStatus(fromStatus, toStatus) {
  if (!fromStatus || fromStatus === toStatus) return true;
  const allowed = CAMPAIGN_TRANSITIONS[fromStatus];
  return Boolean(allowed && allowed.has(toStatus));
}

function assertCampaignTransition(fromStatus, toStatus) {
  if (!canTransitionCampaignStatus(fromStatus, toStatus)) {
    throw new AppError(409, `Invalid campaign state transition: ${fromStatus} -> ${toStatus}`);
  }
}

async function transitionCampaignStatus(campaignId, toStatus, extraUpdates = {}) {
  const campaign = await Campaign.findById(campaignId).select("status");
  if (!campaign) {
    throw new AppError(404, "Campaign not found.");
  }
  assertCampaignTransition(campaign.status, toStatus);

  return Campaign.findOneAndUpdate(
    { _id: campaignId, status: campaign.status },
    { $set: { status: toStatus, ...extraUpdates } },
    { returnDocument: "after" }
  );
}

module.exports = {
  CAMPAIGN_STATUSES,
  CAMPAIGN_TRANSITIONS,
  canTransitionCampaignStatus,
  assertCampaignTransition,
  transitionCampaignStatus,
};
