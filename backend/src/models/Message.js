const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema({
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
  direction: {
    type: String,
    enum: ["INBOUND", "OUTBOUND"],
    required: true,
  },
  type: {
    type: String,
    enum: ["TEXT", "TEMPLATE", "UNSUPPORTED"],
    required: true,
  },
  content: {
    type: String,
    required: true,
    maxlength: 4096,
  },
  status: {
    type: String,
    enum: ["QUEUED", "SENT", "FAILED", "DELIVERED", "READ", "RECEIVED"],
    required: true,
  },
  providerMessageId: {
    type: String,
    default: "",
  },
  providerStatus: {
    type: String,
    maxlength: 80,
    default: "",
  },
  templateName: {
    type: String,
    default: "",
  },
  error: {
    type: String,
    maxlength: 500,
    default: "",
  },
  sentBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
}, {
  timestamps: true,
});

messageSchema.index({ companyId: 1, contactId: 1, createdAt: -1 });
messageSchema.index({ companyId: 1, providerMessageId: 1 }, { sparse: true });

module.exports = mongoose.models.Message || mongoose.model("Message", messageSchema);
