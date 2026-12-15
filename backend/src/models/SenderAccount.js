const mongoose = require("mongoose");

const senderAccountSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    displayName: { type: String, trim: true, default: "Marketing Team" },
    replyToEmail: { type: String, trim: true, lowercase: true, default: "" },
    domainId: { type: mongoose.Schema.Types.ObjectId, ref: "SenderDomain", default: null },
    verified: { type: Boolean, default: false },
    isDefault: { type: Boolean, default: false },
    dailyQuota: { type: Number, default: 2000 },
    sentToday: { type: Number, default: 0 },
  },
  { timestamps: true }
);

senderAccountSchema.index({ companyId: 1, email: 1 }, { unique: true });

module.exports = mongoose.model("SenderAccount", senderAccountSchema);
