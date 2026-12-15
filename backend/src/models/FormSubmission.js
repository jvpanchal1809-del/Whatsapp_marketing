const mongoose = require("mongoose");

const formSubmissionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    formId: { type: mongoose.Schema.Types.ObjectId, ref: "FormDefinition", required: true, index: true },
    landingPageId: { type: mongoose.Schema.Types.ObjectId, ref: "LandingPage", default: null, index: true },
    landingPageSlug: { type: String, default: "" },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    consentGiven: { type: Boolean, default: true },
    visitorId: { type: String, default: "" },
    sessionId: { type: String, default: "" },
    trackingToken: { type: String, default: "" },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    utmSource: { type: String, default: "" },
    utmMedium: { type: String, default: "" },
    utmCampaign: { type: String, default: "" },
    utmTerm: { type: String, default: "" },
    utmContent: { type: String, default: "" },
    referrer: { type: String, default: "" },
    landingUrl: { type: String, default: "" },
    deviceType: { type: String, default: "" },
    browser: { type: String, default: "" },
    os: { type: String, default: "" },
    tagsApplied: { type: [String], default: [] },
    crmSyncStatus: {
      type: String,
      enum: ["NOT_CONFIGURED", "SYNCED", "DISCONNECTED", "FAILED"],
      default: "NOT_CONFIGURED",
    },
    ipAddress: { type: String, default: "" },
    submittedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

formSubmissionSchema.index({ companyId: 1, formId: 1, submittedAt: -1 });

module.exports = mongoose.model("FormSubmission", formSubmissionSchema);
