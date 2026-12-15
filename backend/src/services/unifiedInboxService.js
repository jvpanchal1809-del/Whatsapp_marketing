const ReplyThread = require("../models/ReplyThread");
const ReplyMessage = require("../models/ReplyMessage");
const Contact = require("../models/Contact");
const WorkflowExecution = require("../models/WorkflowExecution");
const { applyBehavioralScore } = require("./leadScoringService");

async function recordInboundEmailReply({
  companyId,
  campaignId = null,
  logId = null,
  contactId = null,
  fromEmail = "",
  toEmail = "",
  subject = "",
  bodyText = "",
  messageId = "",
  inReplyTo = "",
  isAutoReply = false,
} = {}) {
  if (!companyId || !fromEmail) return null;
  const cleanFrom = String(fromEmail).trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, "$1");

  let resolvedContactId = contactId;
  if (!resolvedContactId) {
    const contact = await Contact.findOne({ companyId, email: cleanFrom, deletedAt: null }).select("_id").lean();
    if (contact) resolvedContactId = contact._id;
  }

  let thread = await ReplyThread.findOne({
    companyId,
    fromEmail: cleanFrom,
    ...(campaignId ? { campaignId } : {}),
  });

  if (!thread) {
    thread = await ReplyThread.create({
      companyId,
      contactId: resolvedContactId || null,
      campaignId: campaignId || null,
      logId: logId || null,
      fromEmail: cleanFrom,
      subject: String(subject || "Reply").slice(0, 200),
      status: "NEW",
      unread: true,
      isAutoReply: Boolean(isAutoReply),
      replyCount: 1,
      lastMessageAt: new Date(),
    });
  } else {
    thread.unread = true;
    thread.replyCount = (thread.replyCount || 0) + 1;
    thread.lastMessageAt = new Date();
    if (thread.status === "RESOLVED" || thread.status === "CLOSED") {
      thread.status = "OPEN";
    }
    await thread.save();
  }

  const msg = await ReplyMessage.create({
    companyId,
    threadId: thread._id,
    direction: "INBOUND",
    fromEmail: cleanFrom,
    toEmail: String(toEmail || "").trim().toLowerCase(),
    subject: String(subject || "").slice(0, 200),
    bodyText: String(bodyText || "").slice(0, 8000),
    messageId: String(messageId || ""),
    inReplyTo: String(inReplyTo || ""),
    isAutoReply: Boolean(isAutoReply),
    receivedAt: new Date(),
  });

  // Meaningful human replies increase behavioral score & pause active waiting follow-up workflows
  if (!isAutoReply && resolvedContactId) {
    await applyBehavioralScore(companyId, resolvedContactId, "REPLY", { humanConfidence: "HIGH", urlOrLabel: subject }).catch(() => {});
    await WorkflowExecution.updateMany(
      { companyId, contactId: resolvedContactId, status: { $in: ["ACTIVE", "WAITING"] } },
      { $set: { status: "EXITED", exitReason: "Exited on customer email reply" } }
    ).catch(() => {});
  }

  return { thread, message: msg };
}

module.exports = { recordInboundEmailReply };
