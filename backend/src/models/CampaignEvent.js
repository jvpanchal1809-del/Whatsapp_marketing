const mongoose = require("mongoose");

const campaignEventSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null, index: true },
    logId: { type: mongoose.Schema.Types.ObjectId, ref: "CampaignLog", default: null, index: true },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null, index: true },
    eventType: {
      type: String,
      enum: ["OPEN", "CLICK", "PAGE_VIEW", "SCROLL_MILESTONE", "BUTTON_CLICK", "FORM_SUBMIT", "CONVERSION", "UNSUBSCRIBE", "REPLY", "BOUNCE"],
      required: true,
      index: true,
    },
    source: { type: String, default: "email_pixel" },
    url: { type: String, default: "" },
    label: { type: String, default: "" },
    device: { type: String, default: "Desktop" },
    privacyProxy: { type: Boolean, default: false },
    botSuspected: { type: Boolean, default: false },
    humanConfidence: {
      type: String,
      enum: ["HIGH", "MEDIUM", "LOW_PROXY", "BOT_SUSPECTED"],
      default: "HIGH",
      index: true,
    },
    utmSource: { type: String, default: "" },
    utmMedium: { type: String, default: "" },
    utmCampaign: { type: String, default: "" },
    conversionValue: { type: Number, default: 0 },
    eventHash: { type: String, default: "", index: true },
    occurredAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

campaignEventSchema.index({ companyId: 1, campaignId: 1, occurredAt: -1 });
campaignEventSchema.index({ companyId: 1, contactId: 1, occurredAt: -1 });

module.exports = mongoose.model("CampaignEvent", campaignEventSchema);
