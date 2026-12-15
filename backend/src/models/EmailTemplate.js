const mongoose = require("mongoose");

const emailTemplateSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    category: {
      type: String,
      enum: ["MARKETING", "ONBOARDING", "TRANSACTIONAL", "NEWSLETTER", "ANNOUNCEMENT"],
      default: "MARKETING",
      index: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
    },
    previewText: {
      type: String,
      default: "",
    },
    htmlContent: {
      type: String,
      default: "",
    },
    designJson: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    plainText: {
      type: String,
      default: "",
    },
    variables: {
      type: [String],
      default: [],
    },
    isPrebuilt: {
      type: Boolean,
      default: false,
    },
    isOmnichannel: {
      type: Boolean,
      default: false,
    },
    channelScope: {
      type: String,
      enum: ["EMAIL", "WHATSAPP", "BOTH"],
      default: "EMAIL",
      index: true,
    },
    whatsappContent: {
      header: { type: String, default: "" },
      body: { type: String, default: "" },
      footer: { type: String, default: "" },
      buttons: [
        {
          type: { type: String, enum: ["QUICK_REPLY", "URL", "PHONE_NUMBER"], default: "URL" },
          text: { type: String, default: "" },
          url: { type: String, default: "" },
          phone_number: { type: String, default: "" },
        },
      ],
    },
    usageCount: {
      type: Number,
      default: 0,
    },
    folder: {
      type: String,
      trim: true,
      default: "General",
    },
    currentVersion: {
      type: Number,
      default: 1,
    },
    approvalStatus: {
      type: String,
      enum: ["APPROVED", "DRAFT", "PENDING_APPROVAL"],
      default: "APPROVED",
    },
    shareToken: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

emailTemplateSchema.index({ companyId: 1, name: 1 });

module.exports = mongoose.model("EmailTemplate", emailTemplateSchema);
