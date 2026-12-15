const mongoose = require("mongoose");

const crmTaskSchema = new mongoose.Schema({
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Company",
    required: true,
    index: true,
  },
  leadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Lead",
    default: null,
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
  dueAt: {
    type: Date,
    default: null,
  },
  status: {
    type: String,
    enum: ["OPEN", "COMPLETED", "CANCELLED"],
    default: "OPEN",
    required: true,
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
}, {
  timestamps: true,
});

crmTaskSchema.index({ companyId: 1, assignedAgentId: 1, status: 1, dueAt: 1 });

module.exports = mongoose.models.CrmTask || mongoose.model("CrmTask", crmTaskSchema);
