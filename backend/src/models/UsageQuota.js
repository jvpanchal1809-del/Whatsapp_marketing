const mongoose = require("mongoose");

const usageQuotaSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    monthKey: { type: String, required: true }, // YYYY-MM
    emailsSent: { type: Number, default: 0 },
    emailsLimit: { type: Number, default: 50000 },
    contactsLimit: { type: Number, default: 100000 },
    automationEnrollments: { type: Number, default: 0 },
  },
  { timestamps: true }
);

usageQuotaSchema.index({ companyId: 1, monthKey: 1 }, { unique: true });

module.exports = mongoose.model("UsageQuota", usageQuotaSchema);
