const express = require("express");
const mongoose = require("mongoose");
const ReplyThread = require("../models/ReplyThread");
const ReplyMessage = require("../models/ReplyMessage");
const ImapSyncState = require("../models/ImapSyncState");
const Lead = require("../models/Lead");
const Contact = require("../models/Contact");
const emailService = require("../services/emailService");
const { syncImapRepliesAndBounces } = require("../services/imapSyncService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");
const { AppError } = require("../utils/helpers");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "AGENT"), requireCompany);

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getImapConfigurationSummary() {
  const accounts = [];
  if (process.env.IMAP_USER && process.env.IMAP_HOST) {
    accounts.push({ host: process.env.IMAP_HOST, user: process.env.IMAP_USER });
  }
  if (process.env.IMAP_ACCOUNTS) {
    try {
      const parsed = JSON.parse(process.env.IMAP_ACCOUNTS);
      if (Array.isArray(parsed)) {
        for (const a of parsed) {
          if (a?.user && a?.host) accounts.push({ host: a.host, user: a.user });
        }
      }
    } catch {
      // invalid JSON ignored
    }
  }
  return {
    configured: accounts.length > 0,
    accountCount: accounts.length,
    accounts,
  };
}

router.get("/sync-status", async (req, res) => {
  const cfg = getImapConfigurationSummary();
  const states = await ImapSyncState.find({}).sort({ lastSyncedAt: -1 }).select("host user folder lastUid lastSyncedAt").lean();
  return res.json({
    success: true,
    data: {
      configured: cfg.configured,
      accountCount: cfg.accountCount,
      accounts: cfg.accounts,
      states,
      lastSyncedAt: states[0]?.lastSyncedAt || null,
    },
  });
});

router.post("/sync-now", verifyClientOrigin, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER"), async (req, res) => {
  const cfg = getImapConfigurationSummary();
  if (!cfg.configured) {
    return res.json({
      success: true,
      data: { synced: false, configured: false, reason: "IMAP_HOST / IMAP_USER environment variables are not configured." },
    });
  }
  const summary = await syncImapRepliesAndBounces().catch((err) => ({ error: err.message }));
  return res.json({ success: true, data: { synced: !summary?.error, configured: true, summary } });
});

router.get("/threads", async (req, res) => {
  const { status = "ALL", search = "", folder = "all", campaignId = "" } = req.query;
  const baseQuery = { companyId: req.companyId };
  if (req.user.role === "AGENT") {
    baseQuery.$or = [{ assignedAgentId: req.user._id }, { assignedAgentId: null }];
  }

  const query = { ...baseQuery };
  if (campaignId && mongoose.isValidObjectId(campaignId)) {
    query.campaignId = campaignId;
  }

  if (folder === "unread") query.unread = true;
  else if (folder === "mine") query.assignedAgentId = req.user._id;
  else if (folder === "unassigned") query.assignedAgentId = null;
  else if (folder === "ooo") query.isAutoReply = true;
  else if (folder === "unmatched") query.contactId = null;
  else if (folder === "resolved") query.status = { $in: ["RESOLVED", "CLOSED"] };

  if (status && status !== "ALL") {
    query.status = status.toUpperCase();
  }
  if (search && typeof search === "string" && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { fromEmail: { $regex: escaped, $options: "i" } },
          { subject: { $regex: escaped, $options: "i" } },
        ],
      },
    ];
  }

  const [threads, totalAll, unreadCount, unassignedCount, oooCount, resolvedCount] = await Promise.all([
    ReplyThread.find(query)
      .populate("contactId", "name email phone companyName leadScore leadCategory productInterests groups")
      .populate("campaignId", "campaignName")
      .populate("assignedAgentId", "name email")
      .sort({ lastMessageAt: -1 })
      .limit(150)
      .lean(),
    ReplyThread.countDocuments(baseQuery),
    ReplyThread.countDocuments({ ...baseQuery, unread: true }),
    ReplyThread.countDocuments({ ...baseQuery, assignedAgentId: null }),
    ReplyThread.countDocuments({ ...baseQuery, isAutoReply: true }),
    ReplyThread.countDocuments({ ...baseQuery, status: { $in: ["RESOLVED", "CLOSED"] } }),
  ]);

  return res.json({
    success: true,
    data: {
      threads,
      folderCounts: {
        all: totalAll,
        unread: unreadCount,
        unassigned: unassignedCount,
        ooo: oooCount,
        resolved: resolvedCount,
      },
    },
  });
});

router.get("/threads/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError(404, "Thread not found.");
  const thread = await ReplyThread.findOne({ _id: req.params.id, companyId: req.companyId })
    .populate("contactId", "name email phone companyName industry leadScore leadCategory productInterests groups tags")
    .populate("campaignId", "campaignName channel status")
    .populate("assignedAgentId", "name email");
  if (!thread) throw new AppError(404, "Thread not found.");
  if (thread.unread) {
    thread.unread = false;
    await thread.save();
  }
  const messages = await ReplyMessage.find({ threadId: thread._id, companyId: req.companyId }).sort({ receivedAt: 1 }).lean();
  const crmLeads = thread.contactId?._id
    ? await Lead.find({ companyId: req.companyId, contactId: thread.contactId._id, archivedAt: null })
        .sort({ updatedAt: -1 })
        .limit(5)
        .select("title stage value updatedAt")
        .lean()
    : [];
  return res.json({ success: true, data: { thread, messages, crmLeads } });
});

router.put("/threads/:id/status", verifyClientOrigin, async (req, res) => {
  const { status, assignedAgentId, unread } = req.body || {};
  const thread = await ReplyThread.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!thread) throw new AppError(404, "Thread not found.");
  if (status && ["NEW", "OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"].includes(status)) {
    thread.status = status;
  }
  if (assignedAgentId !== undefined) {
    thread.assignedAgentId = assignedAgentId && mongoose.isValidObjectId(assignedAgentId) ? assignedAgentId : null;
  }
  if (typeof unread === "boolean") {
    thread.unread = unread;
  }
  await thread.save();
  return res.json({ success: true, data: { thread } });
});

router.post("/threads/:id/notes", verifyClientOrigin, async (req, res) => {
  const thread = await ReplyThread.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!thread) throw new AppError(404, "Thread not found.");
  const text = String(req.body?.text || "").trim().slice(0, 1000);
  if (!text) throw new AppError(400, "Note text is required.");
  thread.notes.push({ text, authorId: req.user._id, authorName: req.user.name || req.user.email });
  await thread.save();
  return res.status(201).json({ success: true, data: { notes: thread.notes } });
});

router.post("/threads/:id/reply", verifyClientOrigin, async (req, res) => {
  const thread = await ReplyThread.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!thread) throw new AppError(404, "Thread not found.");
  const bodyText = String(req.body?.bodyText || "").trim();
  if (!bodyText) throw new AppError(400, "Reply message cannot be empty.");

  const priorMessages = await ReplyMessage.find({ threadId: thread._id, companyId: req.companyId })
    .sort({ receivedAt: -1 })
    .limit(10)
    .select("messageId")
    .lean();
  const messageIds = priorMessages.map((m) => m.messageId).filter(Boolean);
  const inReplyTo = messageIds[0] || undefined;
  const references = messageIds.length ? messageIds.reverse().join(" ") : undefined;

  const subject = req.body?.subject || (thread.subject.startsWith("Re:") ? thread.subject : `Re: ${thread.subject}`);
  const safeHtml = `<p>${escapeHtml(bodyText).replace(/\n/g, "<br/>")}</p>`;
  const sendRes = await emailService.sendTransactionalEmail({
    to: thread.fromEmail,
    subject,
    text: bodyText,
    html: safeHtml,
    inReplyTo,
    references,
  });

  const msg = await ReplyMessage.create({
    companyId: req.companyId,
    threadId: thread._id,
    direction: "OUTBOUND",
    fromEmail: process.env.EMAIL_FROM || process.env.SMTP_USER || "team@gitakshmi.com",
    toEmail: thread.fromEmail,
    subject,
    bodyText,
    messageId: sendRes.messageId || "",
    inReplyTo: inReplyTo || "",
    receivedAt: new Date(),
  });

  thread.status = "IN_PROGRESS";
  thread.lastMessageAt = new Date();
  thread.replyCount = (thread.replyCount || 0) + 1;
  await thread.save();

  return res.status(201).json({ success: true, data: { message: msg, thread } });
});

router.post("/threads/:id/create-crm-lead", verifyClientOrigin, async (req, res) => {
  const thread = await ReplyThread.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!thread) throw new AppError(404, "Thread not found.");

  let contactId = thread.contactId;
  if (!contactId) {
    let contact = await Contact.findOne({ companyId: req.companyId, email: thread.fromEmail, deletedAt: null });
    if (!contact) {
      contact = await Contact.create({
        companyId: req.companyId,
        name: thread.fromEmail.split("@")[0],
        email: thread.fromEmail,
        source: "EMAIL_REPLY",
        assignedAgentId: req.user.role === "AGENT" ? req.user._id : null,
      });
    }
    contactId = contact._id;
    thread.contactId = contactId;
    await thread.save();
  }

  const title = String(req.body?.title || `Email Reply: ${thread.subject || thread.fromEmail}`).slice(0, 160);
  const stage = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"].includes(req.body?.stage)
    ? req.body.stage
    : "QUALIFIED";
  const value = Math.max(0, Math.min(1000000000, Number(req.body?.value || 0)));

  const lead = await Lead.create({
    companyId: req.companyId,
    contactId,
    createdBy: req.user._id,
    assignedAgentId: req.user.role === "AGENT" ? req.user._id : thread.assignedAgentId || null,
    title,
    stage,
    value,
    notes: String(req.body?.notes || `Converted from Reply Thread: ${thread.subject}`).slice(0, 2000),
  });

  return res.status(201).json({ success: true, data: { lead } });
});

module.exports = router;
