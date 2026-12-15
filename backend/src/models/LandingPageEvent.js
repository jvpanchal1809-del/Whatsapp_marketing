const mongoose = require("mongoose");

const landingPageEventSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    landingPageId: { type: mongoose.Schema.Types.ObjectId, ref: "LandingPage", default: null, index: true },
    formId: { type: mongoose.Schema.Types.ObjectId, ref: "FormDefinition", default: null, index: true },
    eventType: {
      type: String,
      enum: ["PAGE_VIEW", "CTA_CLICK", "FORM_VIEW", "FORM_START", "FORM_SUBMIT", "SCROLL_MILESTONE", "PAGE_EXIT"],
      required: true,
      index: true,
    },
    visitorId: { type: String, default: "", index: true },
    sessionId: { type: String, default: "", index: true },
    trackingToken: { type: String, default: "" },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null },
    utmSource: { type: String, default: "" },
    utmMedium: { type: String, default: "" },
    utmCampaign: { type: String, default: "" },
    utmTerm: { type: String, default: "" },
    utmContent: { type: String, default: "" },
    referrer: { type: String, default: "" },
    pageUrl: { type: String, default: "" },
    ctaLabel: { type: String, default: "" },
    ctaTargetUrl: { type: String, default: "" },
    sectionType: { type: String, default: "" },
    scrollDepthPct: { type: Number, default: 0 },
    timeOnPageSec: { type: Number, default: 0 },
    deviceType: { type: String, default: "" },
    browser: { type: String, default: "" },
    os: { type: String, default: "" },
    ipAddress: { type: String, default: "" },
  },
  { timestamps: true }
);

landingPageEventSchema.index({ companyId: 1, landingPageId: 1, eventType: 1, createdAt: -1 });
landingPageEventSchema.index({ companyId: 1, formId: 1, eventType: 1, createdAt: -1 });
landingPageEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });

module.exports = mongoose.model("LandingPageEvent", landingPageEventSchema);
