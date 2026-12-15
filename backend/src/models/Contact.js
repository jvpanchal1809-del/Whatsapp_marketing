const mongoose = require("mongoose");

const contactSchema = new mongoose.Schema({
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Company",
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120,
  },
  phone: {
    type: String,
    required: false,
    trim: true,
    maxlength: 16,
    default: "",
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: 254,
    default: "",
  },
  groups: {
    type: [String],
    default: [],
  },
  tags: {
    type: [String],
    default: [],
  },
  customFields: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({}),
  },
  consentStatus: {
    type: String,
    enum: ["UNKNOWN", "OPTED_IN", "OPTED_OUT"],
    default: "UNKNOWN",
    required: true,
  },
  consentSource: {
    type: String,
    trim: true,
    maxlength: 120,
    default: "",
  },
  consentAt: Date,
  whatsappValid: {
    type: Boolean,
    default: null,
  },
  whatsappCheckStatus: {
    type: String,
    enum: ["NOT_CHECKED", "PENDING", "COMPLETED"],
    default: "NOT_CHECKED",
  },
  assignedAgentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  wacmContactId: {
    type: String,
    trim: true,
    default: "",
  },
  deletedAt: {
    type: Date,
    default: null,
  },
  lifecycleStage: {
    type: String,
    enum: ["SUBSCRIBER", "LEAD", "MQL", "SQL", "OPPORTUNITY", "CUSTOMER", "EVANGELIST"],
    default: "LEAD",
    index: true,
  },
  source: { type: String, trim: true, maxlength: 120, default: "" },
  companyName: { type: String, trim: true, maxlength: 160, default: "" },
  designation: { type: String, trim: true, maxlength: 120, default: "" },
  industry: { type: String, trim: true, maxlength: 120, default: "" },
  city: { type: String, trim: true, maxlength: 120, default: "" },
  country: { type: String, trim: true, maxlength: 120, default: "" },
  timezone: { type: String, trim: true, maxlength: 64, default: "" },
  subscriptionTopics: { type: [String], default: [] },
  productInterests: { type: [String], default: [] },
  leadScore: { type: Number, default: 0, index: true },
  leadCategory: {
    type: String,
    enum: ["UNENGAGED", "PASSIVE", "COLD", "WARM", "HOT", "HIGH_INTENT"],
    default: "UNENGAGED",
  },
  lastEngagedAt: { type: Date, default: null, index: true },
  notes: [
    {
      text: { type: String, required: true, maxlength: 1000 },
      authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      authorName: { type: String, default: "" },
      createdAt: { type: Date, default: Date.now },
    },
  ],
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
}, {
  timestamps: true,
});

contactSchema.index(
  { companyId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null, phone: { $gt: "" } } },
);
contactSchema.index({ companyId: 1, email: 1 });
contactSchema.index({ companyId: 1, assignedAgentId: 1, updatedAt: -1 });
contactSchema.index({ companyId: 1, deletedAt: 1, lifecycleStage: 1 });
contactSchema.index({ companyId: 1, deletedAt: 1, leadScore: -1 });
contactSchema.index({ companyId: 1, deletedAt: 1, industry: 1 });
contactSchema.index({ companyId: 1, deletedAt: 1, tags: 1 });

module.exports = mongoose.models.Contact || mongoose.model("Contact", contactSchema);
