const mongoose = require("mongoose");

const leadSchema = new mongoose.Schema({
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Company",
    required: true,
    index: true,
  },
  contactId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Contact",
    required: true,
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: "",
  },
  stage: {
    type: String,
    enum: ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"],
    default: "NEW",
    required: true,
  },
  value: {
    type: Number,
    min: 0,
    max: 1000000000,
    default: 0,
  },
  assignedAgentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    index: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  archivedAt: {
    type: Date,
    default: null,
  },
  lastEmailStatus: {
    type: String,
    enum: ["", "sent", "opened", "clicked", "failed"],
    default: "",
  },
  emailOpenCount: {
    type: Number,
    default: 0,
  },
  lastEmailOpenedAt: {
    type: Date,
    default: null,
  },
  location: {
    type: String,
    default: "",
  },
  templateName: {
    type: String,
    default: "",
  },
  sourceGroup: {
    type: String,
    default: "",
  },
  groupValidated: {
    type: Boolean,
    default: false,
  },
  groupValidationStatus: {
    type: String,
    default: "",
  },
  contactGroups: {
    type: [String],
    default: [],
  },
  chatInterest: {
    type: String,
    default: "",
  },
  chatSessionId: {
    type: String,
    trim: true,
    default: "",
  },
  externalCrmSync: {
    status: {
      type: String,
      enum: ["PENDING", "SYNCED", "FAILED", "DISCONNECTED"],
      default: "PENDING",
    },
    syncedAt: { type: Date, default: null },
    externalInquiryId: { type: String, default: "" },
    externalLeadId: { type: String, default: "" },
    lastError: { type: String, default: "" },
    attempts: { type: Number, default: 0 },
  },
  conversationTranscript: [
    {
      sender: { type: String },
      text: { type: String },
      timestamp: { type: Date, default: Date.now },
    },
  ],
}, {
  timestamps: true,
});

leadSchema.index({ companyId: 1, stage: 1, updatedAt: -1 });
leadSchema.index({ companyId: 1, chatSessionId: 1 }, { sparse: true });

module.exports = mongoose.models.Lead || mongoose.model("Lead", leadSchema);
