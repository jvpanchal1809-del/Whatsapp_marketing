const mongoose = require("mongoose");

const variantSchema = new mongoose.Schema(
  {
    label: { type: String, default: "Variant" },
    subject: { type: String, default: "" },
    previewText: { type: String, default: "" },
    htmlMessage: { type: String, default: "" },
    fromName: { type: String, default: "" },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: "EmailTemplate", default: null },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    sentCount: { type: Number, default: 0 },
    uniqueOpens: { type: Number, default: 0 },
    uniqueClicks: { type: Number, default: 0 },
    replies: { type: Number, default: 0 },
    conversions: { type: Number, default: 0 },
  },
  { _id: false }
);

const abTestSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, default: "", maxlength: 600 },
    objective: { type: String, default: "" },
    sourceCampaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    testVariable: { type: String, enum: ["SUBJECT", "PREHEADER", "CONTENT", "SENDER"], default: "SUBJECT" },
    status: { type: String, enum: ["DRAFT", "RUNNING", "EVALUATING", "WINNER_SELECTED", "INCONCLUSIVE", "COMPLETED"], default: "DRAFT", index: true },
    samplePct: { type: Number, default: 20, min: 10, max: 100 },
    variantARatioPct: { type: Number, default: 50, min: 10, max: 90 },
    variantBRatioPct: { type: Number, default: 50, min: 10, max: 90 },
    winnerMetric: { type: String, enum: ["UNIQUE_CLICKS", "CONVERSIONS", "REPLY_RATE", "OPEN_RATE"], default: "UNIQUE_CLICKS" },
    testDurationHours: { type: Number, default: 24, min: 1, max: 336 },
    confidenceThresholdPct: { type: Number, default: 90, min: 80, max: 99 },
    autoRollout: { type: Boolean, default: true },
    fallbackPolicy: { type: String, enum: ["MANUAL_REVIEW", "KEEP_PAUSED"], default: "MANUAL_REVIEW" },
    audienceFilter: { type: mongoose.Schema.Types.Mixed, default: {} },
    variantA: { type: variantSchema, default: () => ({ label: "Variant A" }) },
    variantB: { type: variantSchema, default: () => ({ label: "Variant B" }) },
    holdoutCount: { type: Number, default: 0 },
    winnerCampaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    winner: { type: String, enum: ["PENDING", "A", "B", "INCONCLUSIVE"], default: "PENDING" },
    statisticalConfidencePct: { type: Number, default: 0 },
    launchedAt: { type: Date, default: null },
    evaluatedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ABTest", abTestSchema);
