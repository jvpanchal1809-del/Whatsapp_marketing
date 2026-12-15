const mongoose = require("mongoose");

const componentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["HEADER", "BODY", "FOOTER", "BUTTONS"],
      required: true,
    },
    format: {
      type: String,
      enum: ["TEXT", "IMAGE", "VIDEO", "DOCUMENT", "LOCATION"],
      default: "TEXT",
    },
    text: { type: String, default: "" },
    example: { type: mongoose.Schema.Types.Mixed },
    buttons: [
      {
        type: { type: String, enum: ["QUICK_REPLY", "URL", "PHONE_NUMBER", "OTP"] },
        text: { type: String },
        url: { type: String },
        phone_number: { type: String },
      },
    ],
  },
  { _id: false }
);

const whatsappTemplateSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    templateId: { type: String, required: true },
    name: { type: String, required: true },
    language: { type: String, default: "en" },
    category: {
      type: String,
      enum: ["MARKETING", "UTILITY", "AUTHENTICATION", "ONBOARDING", "NEWSLETTER", "ANNOUNCEMENT", "TRANSACTIONAL"],
      default: "MARKETING",
    },
    status: {
      type: String,
      enum: ["APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED"],
      default: "APPROVED",
    },
    components: [componentSchema],
    variableCount: { type: Number, default: 0 },
    headerVariableCount: { type: Number, default: 0 },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

whatsappTemplateSchema.index({ companyId: 1, name: 1, language: 1 }, { unique: true });
whatsappTemplateSchema.index({ status: 1 });

module.exports = mongoose.model("WhatsAppTemplate", whatsappTemplateSchema);
