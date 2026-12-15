const mongoose = require("mongoose");

const replyMessageSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    threadId: { type: mongoose.Schema.Types.ObjectId, ref: "ReplyThread", required: true, index: true },
    direction: { type: String, enum: ["INBOUND", "OUTBOUND"], required: true },
    fromEmail: { type: String, default: "" },
    toEmail: { type: String, default: "" },
    subject: { type: String, default: "" },
    bodyText: { type: String, default: "" },
    messageId: { type: String, default: "", index: true },
    inReplyTo: { type: String, default: "" },
    isAutoReply: { type: Boolean, default: false },
    receivedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ReplyMessage", replyMessageSchema);
