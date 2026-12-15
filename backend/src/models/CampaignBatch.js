const mongoose = require("mongoose");

const campaignBatchSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
      index: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    batchNumber: {
      type: Number,
      required: true,
    },

    // Sliced recipients list (up to 50 items per batch)
    recipients: [
      {
        recipientId: { type: mongoose.Schema.Types.ObjectId, default: null },
        name: { type: String, default: "" },
        email: { type: String, default: "" },
        phone: { type: String, default: "" },
        timezone: { type: String, default: "" },
        groups: { type: [String], default: [] },
        customFields: { type: Map, of: String, default: {} },
      },
    ],

    status: {
      type: String,
      enum: ["PENDING", "SCHEDULED", "PROCESSING", "PAUSED", "COMPLETED", "FAILED", "CANCELLED"],
      default: "PENDING",
      index: true,
    },

    runKey: { type: String, default: "r1" },
    triggerType: { type: String, default: "INITIAL_LAUNCH" },
    runLabel: { type: String, default: "" },
    triggeredByName: { type: String, default: "" },
    templateName: { type: String, default: "" },
    subjectSnapshot: { type: String, default: "" },
    scheduledFor: { type: Date, default: null, index: true },
    timezoneGroup: { type: String, default: "" },
    workerId: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null, index: true },

    processedCount: { type: Number, default: 0 },
    successCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
    lastError: { type: String, default: null },

    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

campaignBatchSchema.index({ status: 1, scheduledFor: 1, createdAt: 1 });
campaignBatchSchema.index({ campaignId: 1, status: 1 });
campaignBatchSchema.index({ campaignId: 1, runKey: 1 });

module.exports = mongoose.model("CampaignBatch", campaignBatchSchema);
