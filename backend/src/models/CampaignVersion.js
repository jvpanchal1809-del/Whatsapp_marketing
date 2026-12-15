const mongoose = require("mongoose");

const campaignVersionSchema = new mongoose.Schema(
  {
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    versionNumber: { type: Number, required: true, default: 1 },
    campaignName: { type: String, default: "" },
    channel: { type: String, enum: ["email", "whatsapp", "both"], required: true },
    subject: { type: String, default: "" },
    previewText: { type: String, default: "" },
    htmlMessage: { type: String, default: "" },
    plainText: { type: String, default: "" },
    fromName: { type: String, default: "" },
    replyTo: { type: String, default: "" },
    whatsappConfig: { type: mongoose.Schema.Types.Mixed, default: {} },
    audienceFilter: { type: mongoose.Schema.Types.Mixed, default: {} },
    notes: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

campaignVersionSchema.index({ campaignId: 1, versionNumber: 1 }, { unique: true });

module.exports = mongoose.model("CampaignVersion", campaignVersionSchema);
