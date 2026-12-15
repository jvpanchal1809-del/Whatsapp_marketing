const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
  },
  phone: {
    type: String,
    required: true,
    trim: true,
    maxlength: 32,
  },
  passwordHash: {
    type: String,
    required: true,
    select: false,
  },
  role: {
    type: String,
    enum: ["SUPER_ADMIN", "COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "CAMPAIGN_APPROVER", "ANALYST", "READ_ONLY", "AGENT"],
    required: true,
  },
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Company",
    default: null,
  },
  status: {
    type: String,
    enum: ["ACTIVE", "BLOCKED"],
    default: "ACTIVE",
    required: true,
  },
  twoFactorEnabled: {
    type: Boolean,
    default: false,
  },
  twoFactorSecretEncrypted: {
    type: String,
    select: false,
    default: "",
  },
  twoFactorPendingSecretEncrypted: {
    type: String,
    select: false,
    default: "",
  },
  twoFactorRecoveryCodeHashes: {
    type: [String],
    select: false,
    default: [],
  },
  twoFactorLastUsedStep: {
    type: Number,
    select: false,
    default: -1,
  },
  twoFactorFailedAttempts: {
    type: Number,
    select: false,
    default: 0,
  },
  twoFactorLockedUntil: {
    type: Date,
    select: false,
    default: null,
  },
  twoFactorEnabledAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
});

userSchema.index({ email: 1 }, { unique: true });
userSchema.pre("validate", function validateCompanyRole() {
  if (this.role === "SUPER_ADMIN" && this.companyId) {
    throw new Error("SUPER_ADMIN accounts cannot belong to a company.");
  }

  if (this.role !== "SUPER_ADMIN" && !this.companyId) {
    throw new Error(`${this.role} accounts must belong to a company.`);
  }
});

module.exports = mongoose.models.User || mongoose.model("User", userSchema);