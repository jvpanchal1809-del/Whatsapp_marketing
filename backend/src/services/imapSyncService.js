const tls = require("tls");
const net = require("net");
const CampaignLog = require("../models/CampaignLog");
const Campaign = require("../models/Campaign");
const ImapSyncState = require("../models/ImapSyncState");
const { suppressRecipient } = require("./suppressionService");
const { recordBounceAndEnforceSafety } = require("./deliverabilityService");
const { recordInboundEmailReply } = require("./unifiedInboxService");

function escapeImapString(value = "") {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildMessageIdCandidates(messageIds = []) {
  const candidates = new Set();
  for (const raw of messageIds || []) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) continue;
    const bare = trimmed.replace(/^<|>$/g, "").trim();
    if (!bare) continue;
    candidates.add(`<${bare}>`);
    candidates.add(bare);
    candidates.add(`<${bare.toLowerCase()}>`);
    candidates.add(bare.toLowerCase());
  }
  return Array.from(candidates);
}

/**
 * Marks matching CampaignLog records as OPENED when \Seen is set in INBOX.
 */
async function markLogsOpenedByMessageIds(messageIds = [], logIds = []) {
  const cleanIds = buildMessageIdCandidates(messageIds);
  const cleanLogIds = (logIds || []).filter((id) => /^[a-f0-9]{24}$/i.test(String(id || "")));
  if (!cleanIds.length && !cleanLogIds.length) return 0;

  const orConditions = [];
  if (cleanIds.length) orConditions.push({ messageId: { $in: cleanIds } });
  if (cleanLogIds.length) orConditions.push({ _id: { $in: cleanLogIds } });

  const matchingLogs = await CampaignLog.find({
    channel: "email",
    $or: orConditions,
    status: "SENT",
  });

  if (!matchingLogs.length) return 0;

  const now = new Date();
  const campaignIncrements = {};
  for (const log of matchingLogs) {
    const isFirstOpen = (log.openCount || 0) === 0;
    log.status = "OPENED";
    log.openCount = Math.max(1, log.openCount || 0);
    log.firstOpenedAt = log.firstOpenedAt || now;
    log.lastOpenedAt = now;
    await log.save();
    if (isFirstOpen && log.campaignId) {
      const cId = String(log.campaignId);
      campaignIncrements[cId] = (campaignIncrements[cId] || 0) + 1;
    }
  }

  await Promise.all(
    Object.entries(campaignIncrements).map(([campaignId, inc]) =>
      Campaign.findByIdAndUpdate(campaignId, { $inc: { "metrics.openCount": inc } })
    )
  );

  return matchingLogs.length;
}

/**
 * Marks matching CampaignLog records as DELETED by email Message-ID or X-Campaign-Log-Id.
 * When monitoredAccountEmail is provided, restricts updates to logs addressed to that exact mailbox
 * so sender-mailbox deletions never misclassify customer logs as deleted.
 */
async function markLogsDeletedByMessageIds(messageIds = [], logIds = [], monitoredAccountEmail = "") {
  const cleanIds = buildMessageIdCandidates(messageIds);
  const cleanLogIds = (logIds || []).filter((id) => /^[a-f0-9]{24}$/i.test(String(id || "")));
  if (!cleanIds.length && !cleanLogIds.length) return 0;

  const orConditions = [];
  if (cleanIds.length) orConditions.push({ messageId: { $in: cleanIds } });
  if (cleanLogIds.length) orConditions.push({ _id: { $in: cleanLogIds } });

  const cleanMonitoredEmail = String(monitoredAccountEmail || "").trim().toLowerCase();
  const query = {
    channel: "email",
    $or: orConditions,
    status: { $ne: "DELETED" },
  };
  if (cleanMonitoredEmail) {
    query.recipientEmail = cleanMonitoredEmail;
  }

  const matchingLogs = await CampaignLog.find(query);

  if (!matchingLogs.length) return 0;

  const now = new Date();
  const campaignIncrements = {};
  for (const log of matchingLogs) {
    log.status = "DELETED";
    log.deletedAt = now;
    log.imapSyncMeta = {
      ...(log.imapSyncMeta || {}),
      source: "imap_recipient_trash",
      trashDetectedAt: now,
    };
    await log.save();
    if (log.campaignId) {
      const cId = String(log.campaignId);
      campaignIncrements[cId] = (campaignIncrements[cId] || 0) + 1;
    }
  }

  await Promise.all(
    Object.entries(campaignIncrements).map(([campaignId, inc]) =>
      Campaign.findByIdAndUpdate(campaignId, { $inc: { "metrics.deletedCount": inc } })
    )
  );

  return matchingLogs.length;
}

function parseFetchResponses(raw = "") {
  const seenIds = new Set();
  const seenLogIds = new Set();
  const allIds = new Set();
  const allLogIds = new Set();
  const blocks = raw.split(/\*\s+\d+\s+FETCH\s+\(/i);
  for (const block of blocks.slice(1)) {
    const idMatch = block.match(/Message-ID:\s*<?([^\s<>]+@[^\s<>]+)>?/i);
    const logIdMatch = block.match(/X-Campaign-Log-Id:\s*([a-f0-9]{24})/i);
    const isSeen = /\\Seen\b/i.test(block);

    if (idMatch) {
      const msgId = `<${idMatch[1].trim()}>`;
      allIds.add(msgId);
      if (isSeen) seenIds.add(msgId);
    }
    if (logIdMatch) {
      const logId = logIdMatch[1].trim();
      allLogIds.add(logId);
      if (isSeen) seenLogIds.add(logId);
    }
  }
  return {
    seenIds: Array.from(seenIds),
    seenLogIds: Array.from(seenLogIds),
    allIds: Array.from(allIds),
    allLogIds: Array.from(allLogIds),
  };
}

/**
 * Lightweight IMAP reader using Node tls/net.
 * Scans INBOX for \Seen (OPENED) and ALL Trash folders (including Outlook Deleted Items) for DELETED.
 */
function fetchMailboxActivity({ host, port = 993, user, pass, secure = true }) {
  return new Promise((resolve, reject) => {
    const connector = secure ? tls.connect : net.connect;
    const socket = connector({ host, port, rejectUnauthorized: false });
    let buffer = "";
    let step = 0; // 0: greeting, 1: login, 2: select INBOX, 3: fetch INBOX, 4: select Trash, 5: fetch Trash
    const trashFolders = [
      "[Gmail]/Trash",
      "[Gmail]/Bin",
      "Deleted Items",
      "Trash",
      "Deleted",
      "Deleted Messages",
      "INBOX.Trash",
      "INBOX.Deleted Items",
    ];
    let trashIdx = 0;
    const seenInboxIds = new Set();
    const seenInboxLogIds = new Set();
    const trashIds = new Set();
    const trashLogIds = new Set();

    const finish = (err) => {
      try {
        socket.end("A999 LOGOUT\r\n");
      } catch (_) {}
      socket.destroy();
      if (err) reject(err);
      else {
        resolve({
          seenInboxIds: Array.from(seenInboxIds),
          seenInboxLogIds: Array.from(seenInboxLogIds),
          trashIds: Array.from(trashIds),
          trashLogIds: Array.from(trashLogIds),
        });
      }
    };

    const timer = setTimeout(() => finish(new Error("IMAP sync timed out")), 15000);

    socket.on("error", (err) => {
      clearTimeout(timer);
      finish(err);
    });

    const selectNextTrash = () => {
      if (trashIdx < trashFolders.length) {
        step = 4;
        socket.write(`A004 SELECT "${trashFolders[trashIdx]}"\r\n`);
      } else {
        clearTimeout(timer);
        finish();
      }
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");

      if (step === 0 && /\*\s+OK/i.test(buffer)) {
        step = 1;
        buffer = "";
        socket.write(`A001 LOGIN "${escapeImapString(user)}" "${escapeImapString(pass)}"\r\n`);
      } else if (step === 1 && /(?:^|\r?\n)A001\s+OK\b/i.test(buffer)) {
        step = 2;
        buffer = "";
        socket.write('A002 SELECT "INBOX"\r\n');
      } else if (step === 1 && /(?:^|\r?\n)A001\s+(NO|BAD)\b/i.test(buffer)) {
        clearTimeout(timer);
        finish(new Error("IMAP login failed"));
      } else if (step === 2 && /(?:^|\r?\n)A002\s+OK\b/i.test(buffer)) {
        const existsMatch = buffer.match(/\*\s+(\d+)\s+EXISTS/i);
        const count = existsMatch ? Number(existsMatch[1]) : 0;
        buffer = "";
        if (count > 0) {
          step = 3;
          const startSeq = Math.max(1, count - 199);
          socket.write(`A003 FETCH ${startSeq}:${count} (FLAGS BODY.PEEK[HEADER.FIELDS (MESSAGE-ID X-CAMPAIGN-LOG-ID)])\r\n`);
        } else {
          selectNextTrash();
        }
      } else if (step === 2 && /(?:^|\r?\n)A002\s+(NO|BAD)\b/i.test(buffer)) {
        buffer = "";
        selectNextTrash();
      } else if (step === 3 && /(?:^|\r?\n)A003\s+(OK|NO|BAD)\b/i.test(buffer)) {
        const { seenIds, seenLogIds } = parseFetchResponses(buffer);
        seenIds.forEach((id) => seenInboxIds.add(id));
        seenLogIds.forEach((id) => seenInboxLogIds.add(id));
        buffer = "";
        selectNextTrash();
      } else if (step === 4 && /(?:^|\r?\n)A004\s+OK\b/i.test(buffer)) {
        const existsMatch = buffer.match(/\*\s+(\d+)\s+EXISTS/i);
        const count = existsMatch ? Number(existsMatch[1]) : 0;
        buffer = "";
        if (count > 0) {
          step = 5;
          const startSeq = Math.max(1, count - 199);
          socket.write(`A005 FETCH ${startSeq}:${count} (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID X-CAMPAIGN-LOG-ID)])\r\n`);
        } else {
          trashIdx += 1;
          selectNextTrash();
        }
      } else if (step === 4 && /(?:^|\r?\n)A004\s+(NO|BAD)\b/i.test(buffer)) {
        trashIdx += 1;
        buffer = "";
        selectNextTrash();
      } else if (step === 5 && /(?:^|\r?\n)A005\s+(OK|NO|BAD)\b/i.test(buffer)) {
        const { allIds, allLogIds } = parseFetchResponses(buffer);
        allIds.forEach((id) => trashIds.add(id));
        allLogIds.forEach((id) => trashLogIds.add(id));
        buffer = "";
        trashIdx += 1;
        selectNextTrash();
      }
    });
  });
}

function getConfiguredMailboxes() {
  const accounts = [];
  const seen = new Set();
  const addAccount = (acc) => {
    if (!acc?.host || !acc?.user || !acc?.pass) return;
    const key = `${String(acc.host).trim().toLowerCase()}:${String(acc.user).trim().toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    accounts.push({
      host: String(acc.host).trim(),
      port: Number(acc.port) || 993,
      user: String(acc.user).trim(),
      pass: String(acc.pass),
      secure: acc.secure !== false,
    });
  };

  if (process.env.IMAP_HOST && process.env.IMAP_USER && process.env.IMAP_PASS) {
    addAccount({
      host: process.env.IMAP_HOST,
      port: Number(process.env.IMAP_PORT) || 993,
      user: process.env.IMAP_USER,
      pass: process.env.IMAP_PASS,
      secure: process.env.IMAP_SECURE !== "false",
    });
  }

  if (process.env.IMAP_ACCOUNTS) {
    try {
      const parsed = JSON.parse(process.env.IMAP_ACCOUNTS);
      if (Array.isArray(parsed)) parsed.forEach(addAccount);
    } catch (_) {}
  }

  return accounts;
}

function parseImapRepliesAndBounces(raw = "") {
  const events = [];
  const blocks = String(raw || "").split(/\*\s+\d+\s+FETCH\s+\(/i);

  for (const block of blocks.slice(1)) {
    const uidMatch = block.match(/\bUID\s+(\d+)\b/i);
    const uid = uidMatch ? Number(uidMatch[1]) : null;
    const msgIdMatch = block.match(/^Message-ID:\s*<?([^\s<>]+@[^\s<>]+)>?/im);
    const inReplyToMatch = block.match(/^In-Reply-To:\s*<?([^\s<>]+@[^\s<>]+)>?/im);
    const referencesMatch = block.match(/^References:\s*([^\r\n]+)/im);
    const fromMatch = block.match(/^From:\s*([^\r\n]+)/im);
    const subjectMatch = block.match(/^Subject:\s*([^\r\n]+)/im);
    const autoSubmittedMatch = block.match(/^Auto-Submitted:\s*([^\r\n]+)/im);
    const autoSuppressMatch = block.match(/^X-Auto-Response-Suppress:\s*([^\r\n]+)/im);
    const finalRecipMatch = block.match(/Final-Recipient:\s*(?:rfc822;)?\s*([^\s;\r\n]+@[^\s;\r\n]+)/im);
    const statusCodeMatch = block.match(/\b(5\d\d\s+5\.\d+\.\d+|4\d\d\s+4\.\d+\.\d+)\b/);

    const from = (fromMatch?.[1] || "").trim();
    const subject = (subjectMatch?.[1] || "").trim();
    const messageId = msgIdMatch ? `<${msgIdMatch[1].trim()}>` : "";
    const inReplyTo = inReplyToMatch ? `<${inReplyToMatch[1].trim()}>` : "";

    const refIds = [];
    if (inReplyTo) refIds.push(inReplyTo);
    if (referencesMatch) {
      const matches = referencesMatch[1].matchAll(/<([^>\s]+@[^>\s]+)>/g);
      for (const m of matches) refIds.push(`<${m[1].trim()}>`);
    }

    const isAutoReply = Boolean(
      (autoSubmittedMatch && !/^no\b/i.test(autoSubmittedMatch[1].trim())) ||
      autoSuppressMatch ||
      /\b(out of office|automatic reply|auto[- ]?reply|vacation|ooo)\b/i.test(subject)
    );

    const isBounce = Boolean(
      /(mailer-daemon|postmaster@|noreply-dmarc)/i.test(from) ||
      /(undeliverable|delivery status notification|mail delivery failed|returned mail|delivery failure)/i.test(subject) ||
      statusCodeMatch
    );

    events.push({
      uid,
      messageId,
      refIds: Array.from(new Set(refIds)),
      from,
      subject,
      isAutoReply,
      isBounce,
      isHardBounce: Boolean(statusCodeMatch && /^5/.test(statusCodeMatch[1])) || /550|user unknown|does not exist|no such user|mailbox unavailable/i.test(block),
      bounceRecipient: (finalRecipMatch?.[1] || "").trim().toLowerCase(),
      bounceReason: (statusCodeMatch?.[1] || (isBounce ? subject : "")).slice(0, 240),
    });
  }

  return events;
}

function fetchInboxRepliesAndBounces({ host, port = 993, user, pass, secure = true, lastUid = 0 }) {
  return new Promise((resolve, reject) => {
    const connector = secure ? tls.connect : net.connect;
    const socket = connector({ host, port, rejectUnauthorized: false });
    let buffer = "";
    let step = 0; // 0: greeting, 1: login, 2: select INBOX, 3: fetch
    let uidValidity = null;

    const finish = (err, parsed = []) => {
      try { socket.end("A999 LOGOUT\r\n"); } catch (_) {}
      socket.destroy();
      if (err) reject(err);
      else resolve({ uidValidity, events: parsed });
    };

    const timer = setTimeout(() => finish(new Error("IMAP sync timed out")), 15000);
    socket.on("error", (err) => {
      clearTimeout(timer);
      finish(err);
    });

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (step === 0 && /\*\s+OK/i.test(buffer)) {
        step = 1;
        buffer = "";
        socket.write(`A001 LOGIN "${escapeImapString(user)}" "${escapeImapString(pass)}"\r\n`);
      } else if (step === 1 && /(?:^|\r?\n)A001\s+OK\b/i.test(buffer)) {
        step = 2;
        buffer = "";
        socket.write('A002 SELECT "INBOX"\r\n');
      } else if (step === 1 && /(?:^|\r?\n)A001\s+(NO|BAD)\b/i.test(buffer)) {
        clearTimeout(timer);
        finish(new Error("IMAP login failed"));
      } else if (step === 2 && /(?:^|\r?\n)A002\s+OK\b/i.test(buffer)) {
        const uvMatch = buffer.match(/UIDVALIDITY\s+(\d+)/i);
        uidValidity = uvMatch ? Number(uvMatch[1]) : null;
        const existsMatch = buffer.match(/\*\s+(\d+)\s+EXISTS/i);
        const count = existsMatch ? Number(existsMatch[1]) : 0;
        buffer = "";
        if (count > 0) {
          step = 3;
          const range = lastUid > 0 ? `${lastUid + 1}:*` : `${Math.max(1, count - 99)}:${count}`;
          const cmd = lastUid > 0 ? "UID FETCH" : "FETCH";
          socket.write(`A003 ${cmd} ${range} (UID FLAGS BODY.PEEK[HEADER.FIELDS (MESSAGE-ID IN-REPLY-TO REFERENCES FROM SUBJECT AUTO-SUBMITTED X-AUTO-RESPONSE-SUPPRESS)] BODY.PEEK[TEXT]<0.1024>)\r\n`);
        } else {
          clearTimeout(timer);
          finish(null, []);
        }
      } else if (step === 2 && /(?:^|\r?\n)A002\s+(NO|BAD)\b/i.test(buffer)) {
        clearTimeout(timer);
        finish(null, []);
      } else if (step === 3 && /(?:^|\r?\n)A003\s+(OK|NO|BAD)\b/i.test(buffer)) {
        const events = parseImapRepliesAndBounces(buffer);
        clearTimeout(timer);
        finish(null, events);
      }
    });
  });
}

/**
 * Synchronizes authentic recipient replies (via In-Reply-To / References) and DSN bounces
 * from configured IMAP mailboxes using UID checkpoints.
 * NOTE: Deliberately does NOT misclassify sender mailbox \Seen or Trash flags as recipient opens/deletes.
 */
async function syncImapRepliesAndBounces() {
  const accounts = getConfiguredMailboxes();
  if (!accounts.length) return 0;

  let totalUpdated = 0;
  for (const account of accounts) {
    try {
      const state = await ImapSyncState.findOne({ host: account.host, user: account.user, folder: "INBOX" }).lean().catch(() => null);
      const { uidValidity, events } = await fetchInboxRepliesAndBounces({
        ...account,
        lastUid: state?.lastUid || 0,
      });

      let maxUid = state?.lastUid || 0;
      for (const ev of events) {
        if (ev.uid && ev.uid <= (state?.lastUid || 0) && (!uidValidity || uidValidity === state?.uidValidity)) {
          continue;
        }
        if (ev.uid && ev.uid > maxUid) maxUid = ev.uid;

        const msgCandidates = buildMessageIdCandidates(ev.refIds);
        if (ev.isBounce) {
          const bounceOr = [];
          if (msgCandidates.length) bounceOr.push({ messageId: { $in: msgCandidates } });
          if (ev.bounceRecipient) bounceOr.push({ recipientEmail: ev.bounceRecipient, channel: "email" });
          if (bounceOr.length) {
            const matchedLog = await CampaignLog.findOne({ $or: bounceOr }).sort({ dispatchedAt: -1 });
            if (matchedLog && matchedLog.deliveryState !== "BOUNCED") {
              matchedLog.deliveryState = "BOUNCED";
              matchedLog.status = "FAILED";
              matchedLog.errorMessage = ev.bounceReason || "Email bounced (DSN)";
              matchedLog.imapSyncMeta = {
                ...(matchedLog.imapSyncMeta || {}),
                source: "imap_bounce",
                lastUid: ev.uid,
                bounceDetectedAt: new Date(),
                bounceReason: ev.bounceReason || "Bounced",
              };
              await matchedLog.save();
              await recordBounceAndEnforceSafety(matchedLog.companyId, {
                campaignId: matchedLog.campaignId,
                logId: matchedLog._id,
                email: ev.bounceRecipient || matchedLog.recipientEmail,
                bounceType: ev.isHardBounce ? "HARD" : "SOFT",
                diagnosticCode: ev.bounceReason || "Bounced",
                source: "imap_bounce",
              }).catch(() => {});
              totalUpdated += 1;
            }
          }
          continue;
        }

        if (msgCandidates.length) {
          const replyLog = await CampaignLog.findOne({ messageId: { $in: msgCandidates }, channel: "email" });
          if (replyLog && (!replyLog.imapSyncMeta?.replyMessageId || replyLog.imapSyncMeta.replyMessageId !== ev.messageId)) {
            replyLog.imapSyncMeta = {
              ...(replyLog.imapSyncMeta || {}),
              source: "imap_reply",
              lastUid: ev.uid,
              replyDetectedAt: new Date(),
              replyMessageId: ev.messageId,
              replySubject: ev.subject,
              isAutoReply: ev.isAutoReply,
            };
            await replyLog.save();
            await recordInboundEmailReply({
              companyId: replyLog.companyId,
              campaignId: replyLog.campaignId,
              logId: replyLog._id,
              contactId: replyLog.recipientId,
              fromEmail: ev.from || replyLog.recipientEmail,
              subject: ev.subject || "Reply",
              messageId: ev.messageId,
              isAutoReply: Boolean(ev.isAutoReply),
            }).catch(() => {});
            totalUpdated += 1;
          }
        }
      }

      if (maxUid > (state?.lastUid || 0) || (uidValidity && uidValidity !== state?.uidValidity)) {
        await ImapSyncState.findOneAndUpdate(
          { host: account.host, user: account.user, folder: "INBOX" },
          { $set: { uidValidity, lastUid: maxUid, lastSyncedAt: new Date() } },
          { upsert: true }
        ).catch(() => {});
      }
    } catch (err) {
      console.warn(`[IMAP SYNC NOTICE] ${account.user}:`, err.message);
    }
  }
  return totalUpdated;
}

function fetchMailboxTrashOnly({ host, port = 993, user, pass, secure = true }) {
  return new Promise((resolve, reject) => {
    const connector = secure ? tls.connect : net.connect;
    const socket = connector({ host, port, rejectUnauthorized: false });
    let buffer = "";
    let step = 0; // 0: greeting, 1: login, 4: select Trash, 5: fetch Trash
    const trashFolders = [
      "Trash",
      "Deleted Items",
      "[Gmail]/Trash",
      "[Gmail]/Bin",
      "Deleted",
      "Deleted Messages",
      "INBOX.Trash",
      "INBOX.Deleted Items",
    ];
    let trashIdx = 0;
    const trashIds = new Set();
    const trashLogIds = new Set();

    const finish = (err) => {
      try {
        socket.end("A999 LOGOUT\r\n");
      } catch (_) {}
      socket.destroy();
      if (err) reject(err);
      else resolve({ trashIds: Array.from(trashIds), trashLogIds: Array.from(trashLogIds) });
    };

    const timer = setTimeout(() => finish(new Error("IMAP trash sync timed out")), 10000);
    socket.on("error", (err) => {
      clearTimeout(timer);
      finish(err);
    });

    const selectNextTrash = () => {
      if (trashIdx < trashFolders.length) {
        step = 4;
        socket.write(`A004 SELECT "${trashFolders[trashIdx]}"\r\n`);
      } else {
        clearTimeout(timer);
        finish();
      }
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (step === 0 && /\*\s+OK/i.test(buffer)) {
        step = 1;
        buffer = "";
        socket.write(`A001 LOGIN "${escapeImapString(user)}" "${escapeImapString(pass)}"\r\n`);
      } else if (step === 1 && /(?:^|\r?\n)A001\s+OK\b/i.test(buffer)) {
        buffer = "";
        selectNextTrash();
      } else if (step === 1 && /(?:^|\r?\n)A001\s+(NO|BAD)\b/i.test(buffer)) {
        clearTimeout(timer);
        finish(new Error("IMAP login failed"));
      } else if (step === 4 && /(?:^|\r?\n)A004\s+OK\b/i.test(buffer)) {
        const existsMatch = buffer.match(/\*\s+(\d+)\s+EXISTS/i);
        const count = existsMatch ? Number(existsMatch[1]) : 0;
        buffer = "";
        if (count > 0) {
          step = 5;
          const startSeq = Math.max(1, count - 199);
          socket.write(`A005 FETCH ${startSeq}:${count} (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID X-CAMPAIGN-LOG-ID)])\r\n`);
        } else {
          trashIdx += 1;
          selectNextTrash();
        }
      } else if (step === 4 && /(?:^|\r?\n)A004\s+(NO|BAD)\b/i.test(buffer)) {
        trashIdx += 1;
        buffer = "";
        selectNextTrash();
      } else if (step === 5 && /(?:^|\r?\n)A005\s+(OK|NO|BAD)\b/i.test(buffer)) {
        const { allIds, allLogIds } = parseFetchResponses(buffer);
        allIds.forEach((id) => trashIds.add(id));
        allLogIds.forEach((id) => trashLogIds.add(id));
        buffer = "";
        // Primary Trash/Deleted folder found and scanned; stop probing aliases
        clearTimeout(timer);
        finish();
      }
    });
  });
}

async function syncDeletedEmailsFromImap() {
  const accounts = getConfiguredMailboxes();
  if (!accounts.length) return 0;

  const [replyRes, ...trashResults] = await Promise.allSettled([
    syncImapRepliesAndBounces(),
    ...accounts.map(async (account) => {
      const { trashIds, trashLogIds } = await fetchMailboxTrashOnly(account);
      if (trashIds.length || trashLogIds.length) {
        return markLogsDeletedByMessageIds(trashIds, trashLogIds, account.user);
      }
      return 0;
    }),
  ]);

  let total = replyRes.status === "fulfilled" ? replyRes.value || 0 : 0;
  for (let i = 0; i < trashResults.length; i++) {
    const r = trashResults[i];
    if (r.status === "fulfilled") total += r.value || 0;
    else console.warn(`[IMAP TRASH SYNC NOTICE] ${accounts[i]?.user}:`, r.reason?.message || r.reason);
  }
  return total;
}

module.exports = {
  getConfiguredMailboxes,
  markLogsOpenedByMessageIds,
  markLogsDeletedByMessageIds,
  parseFetchResponses,
  parseImapRepliesAndBounces,
  syncImapRepliesAndBounces,
  syncDeletedEmailsFromImap,
};
