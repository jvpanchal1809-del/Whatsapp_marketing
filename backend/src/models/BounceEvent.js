const mongoose = require("mongoose");

const bounceEventSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null, index: true },
    logId: { type: mongoose.Schema.Types.ObjectId, ref: "CampaignLog", default: null },
    email: { type: String, trim: true, lowercase: true, default: "", index: true },
    bounceType: { type: String, enum: ["HARD", "SOFT", "COMPLAINT"], required: true, index: true },
    diagnosticCode: { type: String, default: "" },
    source: { type: String, default: "smtp_dsn" },
    occurredAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("BounceEvent", bounceEventSchema);
