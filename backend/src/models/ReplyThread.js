const mongoose = require("mongoose");

const replyThreadSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null, index: true },
    campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null, index: true },
    logId: { type: mongoose.Schema.Types.ObjectId, ref: "CampaignLog", default: null },
    fromEmail: { type: String, trim: true, lowercase: true, required: true, index: true },
    subject: { type: String, trim: true, default: "" },
    status: { type: String, enum: ["NEW", "OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"], default: "NEW", index: true },
    unread: { type: Boolean, default: true },
    isAutoReply: { type: Boolean, default: false },
    assignedAgentId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    notes: [
      {
        text: String,
        authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        authorName: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],
    replyCount: { type: Number, default: 1 },
    lastMessageAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

replyThreadSchema.index({ companyId: 1, status: 1, lastMessageAt: -1 });

module.exports = mongoose.model("ReplyThread", replyThreadSchema);
