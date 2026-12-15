const mongoose = require("mongoose");

const consentHistorySchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    contactId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Contact",
      default: null,
      index: true,
    },
    email: { type: String, trim: true, lowercase: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    action: {
      type: String,
      enum: ["OPTED_IN", "OPTED_OUT", "UNSUBSCRIBED", "DOUBLE_OPT_IN", "SUPPRESSED", "RESTORED"],
      required: true,
    },
    channel: {
      type: String,
      enum: ["email", "whatsapp", "both"],
      default: "email",
    },
    source: { type: String, default: "" },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
    ipAddress: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    notes: { type: String, default: "" },
    recordedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

consentHistorySchema.index({ companyId: 1, contactId: 1, recordedAt: -1 });
consentHistorySchema.index({ companyId: 1, email: 1, recordedAt: -1 });

module.exports = mongoose.models.ConsentHistory || mongoose.model("ConsentHistory", consentHistorySchema);
