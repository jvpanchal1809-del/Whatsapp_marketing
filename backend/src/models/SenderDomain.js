const mongoose = require("mongoose");
const crypto = require("crypto");

const senderDomainSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    domain: { type: String, required: true, trim: true, lowercase: true },
    dkimSelector: { type: String, trim: true, default: "selector1" },
    verificationToken: { type: String, default: () => `gitakshmi-verify=${crypto.randomBytes(12).toString("hex")}` },
    verified: { type: Boolean, default: false },
    spfValid: { type: Boolean, default: false },
    spfRecord: { type: String, default: "" },
    dkimValid: { type: Boolean, default: false },
    dkimRecord: { type: String, default: "" },
    dmarcValid: { type: Boolean, default: false },
    dmarcRecord: { type: String, default: "" },
    trackingCname: { type: String, default: "" },
    lastCheckedAt: { type: Date, default: null },
    status: { type: String, enum: ["PENDING", "VERIFIED", "PARTIAL", "WARNING"], default: "PENDING" },
  },
  { timestamps: true }
);

senderDomainSchema.index({ companyId: 1, domain: 1 }, { unique: true });

module.exports = mongoose.model("SenderDomain", senderDomainSchema);
