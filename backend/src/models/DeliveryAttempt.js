const mongoose = require("mongoose");

const deliveryAttemptSchema = new mongoose.Schema(
  {
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", required: true, index: true },
    batchId: { type: mongoose.Schema.Types.ObjectId, ref: "CampaignBatch", default: null },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    logId: { type: mongoose.Schema.Types.ObjectId, ref: "CampaignLog", default: null, index: true },
    channel: { type: String, enum: ["email", "whatsapp"], default: "email" },
    recipientEmail: { type: String, default: "" },
    recipientPhone: { type: String, default: "" },
    attemptNumber: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ["SMTP_ACCEPTED", "CONFIRMED_DELIVERED", "DEFERRED", "FAILED", "BOUNCED", "SUPPRESSED", "CANCELLED"],
      required: true,
      index: true,
    },
    errorCategory: {
      type: String,
      enum: ["NONE", "TRANSIENT", "PERMANENT", "AMBIGUOUS_TIMEOUT", "SUPPRESSED"],
      default: "NONE",
    },
    errorCode: { type: String, default: "" },
    errorMessage: { type: String, default: "" },
    retryable: { type: Boolean, default: false, index: true },
    nextRetryAt: { type: Date, default: null, index: true },
    workerId: { type: String, default: "" },
    attemptedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

deliveryAttemptSchema.index({ retryable: 1, nextRetryAt: 1 });
deliveryAttemptSchema.index({ campaignId: 1, recipientEmail: 1, attemptNumber: 1 });

module.exports = mongoose.model("DeliveryAttempt", deliveryAttemptSchema);
