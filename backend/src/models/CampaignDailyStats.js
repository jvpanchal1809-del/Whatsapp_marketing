const mongoose = require("mongoose");

const campaignDailyStatsSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", required: true, index: true },
    dateStr: { type: String, required: true, index: true }, // YYYY-MM-DD
    totalOpens: { type: Number, default: 0 },
    humanOpens: { type: Number, default: 0 },
    proxyOpens: { type: Number, default: 0 },
    totalClicks: { type: Number, default: 0 },
    humanClicks: { type: Number, default: 0 },
    conversions: { type: Number, default: 0 },
    conversionValue: { type: Number, default: 0 },
  },
  { timestamps: true }
);

campaignDailyStatsSchema.index({ campaignId: 1, dateStr: 1 }, { unique: true });

module.exports = mongoose.model("CampaignDailyStats", campaignDailyStatsSchema);
