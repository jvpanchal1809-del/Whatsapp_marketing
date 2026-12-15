const mongoose = require("mongoose");

const landingPageSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    builderMode: {
      type: String,
      enum: ["VISUAL_BLOCKS", "CUSTOM_HTML"],
      default: "VISUAL_BLOCKS",
    },
    heroHeadline: { type: String, default: "Transform Your Operations with Gitakshmi" },
    heroBody: { type: String, default: "Book a customized enterprise walkthrough with our solution architects." },
    ctaText: { type: String, default: "Request Demo" },
    sections: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    customHtml: { type: String, default: "" },
    customCss: { type: String, default: "" },
    theme: {
      primaryColor: { type: String, default: "#0f766e" },
      accentColor: { type: String, default: "#1d4ed8" },
      backgroundColor: { type: String, default: "#f8fafc" },
      surfaceColor: { type: String, default: "#ffffff" },
      textColor: { type: String, default: "#0f172a" },
      fontFamily: { type: String, default: "Inter, system-ui, -apple-system, sans-serif" },
      maxWidth: { type: Number, default: 1080 },
    },
    seoTitle: { type: String, default: "" },
    seoDescription: { type: String, default: "" },
    ogImageUrl: { type: String, default: "" },
    formId: { type: mongoose.Schema.Types.ObjectId, ref: "FormDefinition", default: null },
    status: { type: String, enum: ["DRAFT", "PUBLISHED"], default: "PUBLISHED" },
    visitsCount: { type: Number, default: 0 },
    uniqueVisitorsCount: { type: Number, default: 0 },
    ctaClicksCount: { type: Number, default: 0 },
    conversionsCount: { type: Number, default: 0 },
    avgScrollDepthPct: { type: Number, default: 0 },
    avgTimeOnPageSec: { type: Number, default: 0 },
    totalTimeSamples: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("LandingPage", landingPageSchema);
