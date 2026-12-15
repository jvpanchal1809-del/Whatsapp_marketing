const mongoose = require("mongoose");

const suppressionListSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    reason: {
      type: String,
      enum: ["UNSUBSCRIBED", "HARD_BOUNCE", "SPAM_COMPLAINT", "INVALID_EMAIL", "MANUAL_BLOCK", "CONSENT_REVOKED"],
      required: true,
      index: true,
    },
    source: {
      type: String,
      default: "email_unsubscribe",
      trim: true,
    },
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      default: null,
    },
    notes: {
      type: String,
      default: "",
      maxlength: 300,
    },
    suppressedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

suppressionListSchema.index(
  { companyId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $gt: "" } } }
);
suppressionListSchema.index(
  { companyId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $gt: "" } } }
);

module.exports = mongoose.models.SuppressionList || mongoose.model("SuppressionList", suppressionListSchema);
