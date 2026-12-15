const mongoose = require("mongoose");

const companySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 120,
  },
  status: {
    type: String,
    enum: ["ACTIVE", "BLOCKED"],
    default: "ACTIVE",
    required: true,
  },
  whatsappIntegration: {
    wacmTokenEncrypted: {
      type: String,
      select: false,
    },
    wacmCompanyId: {
      type: String,
      select: false,
    },
    wacmTokenFingerprint: {
      type: String,
      select: false,
    },
    wacmConfiguredAt: Date,
  },
  smtpConfig: {
    enabled: {
      type: Boolean,
      default: false,
    },
    host: {
      type: String,
      trim: true,
      default: "",
    },
    port: {
      type: Number,
      default: 587,
    },
    secure: {
      type: Boolean,
      default: false,
    },
    user: {
      type: String,
      trim: true,
      default: "",
    },
    passEncrypted: {
      type: String,
      select: false,
      default: "",
    },
    fromName: {
      type: String,
      trim: true,
      default: "",
    },
    fromEmail: {
      type: String,
      trim: true,
      default: "",
    },
    replyTo: {
      type: String,
      trim: true,
      default: "",
    },
    configuredAt: {
      type: Date,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
  },
  templatesSeeded: {
    type: Boolean,
    default: false,
  },
  starterV2Initialized: {
    type: Boolean,
    default: false,
  },
  defaultTimezone: {
    type: String,
    trim: true,
    maxlength: 64,
    default: "Asia/Kolkata",
  },
  sendingPolicies: {
    maxEmailsPerContactPerDay: {
      type: Number,
      default: 0, // 0 = off / unlimited
      min: 0,
      max: 100,
    },
    defaultTimezone: {
      type: String,
      trim: true,
      maxlength: 64,
      default: "Asia/Kolkata",
    },
    defaultTimezoneMode: {
      type: String,
      enum: ["CAMPAIGN_TZ", "RECIPIENT_LOCAL"],
      default: "CAMPAIGN_TZ",
    },
    quietHours: {
      enabled: { type: Boolean, default: false },
      startHour: { type: Number, default: 21, min: 0, max: 23 },
      endHour: { type: Number, default: 8, min: 0, max: 23 },
    },
    requireManagerApproval: {
      type: Boolean,
      default: false,
    },
    providerMaxEmailsPerMinute: {
      type: Number,
      default: 0, // 0 = default runtime throttle
      min: 0,
      max: 5000,
    },
    allowCampaignFrequencyOverride: {
      type: Boolean,
      default: true,
    },
    allowCampaignQuietHoursOverride: {
      type: Boolean,
      default: true,
    },
    allowCampaignTimezoneOverride: {
      type: Boolean,
      default: true,
    },
    allowCampaignApprovalOverride: {
      type: Boolean,
      default: true,
    },
  },
  requireTwoFactorForTeam: {
    type: Boolean,
    default: false,
  },
  customFieldDefinitions: {
    type: [{
      key: { type: String, required: true, trim: true, maxlength: 80 },
      description: { type: String, trim: true, maxlength: 200, default: "" },
    }],
    default: [],
  },
}, {
  timestamps: true,
});

companySchema.index(
  { "whatsappIntegration.wacmCompanyId": 1 },
  { unique: true, sparse: true },
);
companySchema.index(
  { "whatsappIntegration.wacmTokenFingerprint": 1 },
  { unique: true, sparse: true },
);

module.exports = mongoose.models.Company || mongoose.model("Company", companySchema);
