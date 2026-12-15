const path = require("path");
const fs = require("fs");
const qrcode = require("qrcode");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  fetchLatestWaWebVersion,
} = require("@whiskeysockets/baileys");
const { AppError } = require("../utils/helpers");

// In-memory active sessions: companyId -> session object
const activeSessions = new Map();

/**
 * Gets the session storage path on disk for a company.
 */
function getSessionPath(companyId) {
  const dir = path.join(__dirname, "../../sessions", String(companyId));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  } else {
    // If creds.json is 0 bytes, remove it to avoid broken states
    const credsFile = path.join(dir, "creds.json");
    if (fs.existsSync(credsFile)) {
      try {
        const stat = fs.statSync(credsFile);
        if (stat.size === 0) fs.unlinkSync(credsFile);
      } catch (_) {}
    }
  }
  return dir;
}

/**
 * Starts or restarts a clean WhatsApp Web socket session.
 */
async function startSession(companyId) {
  const id = String(companyId);

  // 1. Cleanly terminate any previously existing socket
  const old = activeSessions.get(id);
  if (old && old.sock) {
    try {
      old.sock.ev.removeAllListeners();
      old.sock.end(undefined);
    } catch (_) {}
  }

  const session = {
    sock: null,
    qr: null,
    status: "INITIALIZING",
    phone: null,
    connectedAt: null,
    initializing: true,
  };
  activeSessions.set(id, session);

  try {
    const sessionPath = getSessionPath(id);
    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);

    let version = [2, 3000, 1055549427];
    try {
      const fetched = await fetchLatestWaWebVersion();
      if (fetched?.version) version = fetched.version;
    } catch (_) {}

    const sock = makeWASocket({
      version,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      auth: state,
      browser: Browsers.windows("Chrome"),
      connectTimeoutMs: 45000,
      defaultQueryTimeoutMs: 45000,
      keepAliveIntervalMs: 25000,
    });

    session.sock = sock;

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          session.qr = await qrcode.toDataURL(qr, {
            errorCorrectionLevel: "M",
            margin: 2,
            scale: 6,
          });
          session.status = "QR_READY";
          session.initializing = false;
        } catch (err) {
          console.error("QR Code data URL generation error:", err.message);
        }
      }

      if (connection === "open") {
        session.status = "CONNECTED";
        session.qr = null;
        session.initializing = false;
        const rawJid = sock.user?.id || "";
        session.phone = rawJid.split(":")[0]?.replace("@s.whatsapp.net", "") || null;
        session.connectedAt = new Date();
        console.log(`✅ [WHATSAPP WEB CONNECTED]: Workspace ${id} (+${session.phone})`);
      }

      if (connection === "close") {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        console.log(`ℹ️ [WHATSAPP WEB CLOSED]: Workspace ${id}, code: ${statusCode}`);
        session.initializing = false;

        if (statusCode === DisconnectReason.loggedOut) {
          await disconnectSession(id);
        } else {
          session.status = "DISCONNECTED";
          session.sock = null;
          // Auto-reconnect after 3 seconds if not deliberately logged out
          setTimeout(() => {
            console.log(`🔄 [WHATSAPP WEB AUTO-RECONNECT]: Reconnecting workspace ${id}...`);
            startSession(id).catch((recErr) => {
              console.warn(`[WHATSAPP WEB RECONNECT FAILED]:`, recErr.message);
            });
          }, 3000);
        }
      }
    });

    // 2. Track message delivery and read receipts (opens) in real-time
    sock.ev.on("messages.update", async (updates) => {
      try {
        const CampaignLog = require("../models/CampaignLog");
        const Campaign = require("../models/Campaign");
        const Message = require("../models/Message");

        for (const item of updates) {
          const { key, update } = item;
          if (!update || !key?.id) continue;

          const messageId = key.id;

          // Baileys status codes:
          // 0=ERROR, 1=PENDING, 2=SERVER_ACK(sent✓), 3=DELIVERY_ACK(delivered✓✓grey), 4=READ(seen✓✓green), 5=PLAYED
          // Note: Baileys can pass status as a number or as a string enum
          const rawStatus = update.status;
          const statusNum = typeof rawStatus === "number" ? rawStatus : null;
          const statusStr = typeof rawStatus === "string" ? rawStatus.toUpperCase() : "";

          let newMessageStatus = null;
          if (statusNum === 2 || statusStr === "SERVER_ACK") newMessageStatus = "SENT";
          else if (statusNum === 3 || statusStr === "DELIVERY_ACK") newMessageStatus = "DELIVERED";
          else if (statusNum >= 4 || statusStr === "READ" || statusStr === "PLAYED" || update.readTimestamp) newMessageStatus = "READ";

          if (newMessageStatus) {
            console.log(`📬 [BAILEYS STATUS UPDATE]: msgId=${messageId} status=${rawStatus} → ${newMessageStatus}`);

            // Protect status progression: READ (4) > DELIVERED (3) > SENT (2) > QUEUED (1)
            const existingMsg = await Message.findOne({ providerMessageId: messageId }).catch(() => null);
            if (existingMsg) {
              const statusRank = { QUEUED: 1, SENT: 2, DELIVERED: 3, READ: 4 };
              if ((statusRank[newMessageStatus] || 0) >= (statusRank[existingMsg.status] || 0)) {
                existingMsg.status = newMessageStatus;
                await existingMsg.save();
                console.log(`✅ [INBOX MSG UPDATED]: ${messageId} → ${newMessageStatus} (contact: ${existingMsg.contactId})`);
              }
            }
          }

          // For READ status: also mark CampaignLog as OPENED
          if (newMessageStatus === "READ") {
            const rawPhone = key.remoteJid ? key.remoteJid.split("@")[0].replace(/\D/g, "") : "";
            let log = await CampaignLog.findOne({
              companyId: id,
              channel: "whatsapp",
              messageId,
            }).catch(() => null);

            if (!log && rawPhone) {
              log = await CampaignLog.findOne({
                companyId: id,
                channel: "whatsapp",
                status: "SENT",
                $or: [{ recipientPhone: `+${rawPhone}` }, { recipientPhone: rawPhone }],
              }).sort({ createdAt: -1 }).catch(() => null);
            }

            if (log && log.status !== "OPENED" && log.status !== "CLICKED") {
              log.status = "OPENED";
              log.openCount = Math.max(1, log.openCount || 0);
              log.firstOpenedAt = log.firstOpenedAt || new Date();
              log.lastOpenedAt = new Date();
              log.openDevice = log.openDevice || "Mobile";
              await log.save();

              await Campaign.findByIdAndUpdate(log.campaignId, {
                $inc: { "metrics.openCount": 1 },
              });
              console.log(`📱 [WHATSAPP READ RECEIPT]: Message ${messageId} marked OPENED for recipient ${log.recipientPhone}`);
            }
          }
        }
      } catch (evtErr) {
        console.warn("Error processing WhatsApp message update event:", evtErr.message);
      }
    });

    // 3. Track message receipts (read/played)
    sock.ev.on("message-receipt.update", async (receipts) => {
      try {
        const CampaignLog = require("../models/CampaignLog");
        const Campaign = require("../models/Campaign");
        const Message = require("../models/Message");

        for (const item of receipts) {
          const { key, receipt } = item;
          const messageId = key?.id;
          const isReadReceipt = Boolean(
            receipt?.readTimestamp ||
            receipt?.playedTimestamp ||
            receipt?.type === "read" ||
            receipt?.type === "read-self"
          );
          if (messageId && isReadReceipt) {
            console.log(`📱 [WHATSAPP READ RECEIPT RECEIVED]: msgId=${messageId} type=${receipt?.type || "timestamp"}`);

            // Update the shared inbox Message record to READ
            await Message.findOneAndUpdate(
              { providerMessageId: messageId },
              { status: "READ" },
              { new: true }
            ).catch(() => null);

            const jidCandidate = receipt?.userJid || key?.remoteJid || "";
            const rawPhone = jidCandidate ? jidCandidate.split("@")[0].replace(/\D/g, "") : "";
            let log = await CampaignLog.findOne({
              companyId: id,
              channel: "whatsapp",
              messageId,
            }).catch(() => null);

            if (!log && rawPhone) {
              log = await CampaignLog.findOne({
                companyId: id,
                channel: "whatsapp",
                status: "SENT",
                $or: [{ recipientPhone: `+${rawPhone}` }, { recipientPhone: rawPhone }],
              }).sort({ createdAt: -1 }).catch(() => null);
            }

            if (log && log.status !== "OPENED" && log.status !== "CLICKED") {
              log.status = "OPENED";
              log.openCount = Math.max(1, log.openCount || 0);
              log.firstOpenedAt = log.firstOpenedAt || new Date();
              log.lastOpenedAt = new Date();
              log.openDevice = log.openDevice || "Mobile";
              await log.save();

              await Campaign.findByIdAndUpdate(log.campaignId, {
                $inc: { "metrics.openCount": 1 },
              });
              console.log(`📱 [WHATSAPP RECEIPT READ]: Message ${messageId} opened by recipient ${log.recipientPhone}`);
            }
          }
        }
      } catch (err) {
        console.warn("Error processing message-receipt.update:", err.message);
      }
    });

    // 4. Track recipient replies (guarantees recipient opened and engaged with the message)
    sock.ev.on("messages.upsert", async ({ messages }) => {
      try {
        const CampaignLog = require("../models/CampaignLog");
        const Campaign = require("../models/Campaign");
        const Message = require("../models/Message");
        const Contact = require("../models/Contact");
        const User = require("../models/User");

        for (const msg of messages || []) {
          if (msg.key?.fromMe) continue;
          const remoteJid = msg.key?.remoteJid || "";
          const phone = remoteJid.split("@")[0].replace(/\D/g, "");
          if (phone) {
            // Find contact for this phone number
            const contact = await Contact.findOne({
              companyId: id,
              $or: [{ phone: `+${phone}` }, { phone }],
            });

            if (contact) {
              // Since recipient replied, all previous OUTBOUND messages are definitely READ
              await Message.updateMany(
                {
                  companyId: id,
                  contactId: contact._id,
                  direction: "OUTBOUND",
                  status: { $in: ["SENT", "DELIVERED", "QUEUED"] },
                },
                { status: "READ" },
              );

              // Also store incoming message in Shared Inbox
              const incomingText =
                msg.message?.conversation ||
                msg.message?.extendedTextMessage?.text ||
                msg.message?.imageMessage?.caption ||
                "";

              if (incomingText) {
                // Ensure default agent/owner for sentBy
                const defaultUser =
                  (contact.assignedAgentId ? await User.findById(contact.assignedAgentId) : null) ||
                  (await User.findOne({ companyId: id, role: "COMPANY_OWNER" })) ||
                  (await User.findOne({ companyId: id }));

                if (defaultUser) {
                  const existingMsg = await Message.findOne({
                    providerMessageId: msg.key?.id,
                  });

                  if (!existingMsg) {
                    await Message.create({
                      companyId: id,
                      contactId: contact._id,
                      direction: "INBOUND",
                      type: "TEXT",
                      content: incomingText,
                      status: "RECEIVED",
                      providerMessageId: msg.key?.id || `wa-in-${Date.now()}`,
                      sentBy: defaultUser._id,
                    });
                    console.log(`💬 [WHATSAPP INBOUND MSG]: Saved incoming message from +${phone} to inbox`);
                  }
                }
              }
            }

            const log = await CampaignLog.findOne({
              companyId: id,
              channel: "whatsapp",
              $or: [{ recipientPhone: `+${phone}` }, { recipientPhone: phone }],
              status: "SENT",
            }).sort({ createdAt: -1 });

            if (log) {
              log.status = "OPENED";
              log.openCount = Math.max(1, log.openCount || 0);
              log.firstOpenedAt = log.firstOpenedAt || new Date();
              log.lastOpenedAt = new Date();
              log.openDevice = log.openDevice || "Mobile";
              await log.save();

              await Campaign.findByIdAndUpdate(log.campaignId, {
                $inc: { "metrics.openCount": 1 },
              });
              console.log(`💬 [WHATSAPP REPLY OPEN]: Recipient +${phone} replied, marked campaign log as OPENED`);
            }
          }
        }
      } catch (err) {
        console.warn("Error processing incoming reply:", err.message);
      }
    });

    // 5. Track chat read / opening sync events from phone
    sock.ev.on("chats.update", async (chatUpdates) => {
      try {
        const Message = require("../models/Message");
        const Contact = require("../models/Contact");
        const CampaignLog = require("../models/CampaignLog");
        const Campaign = require("../models/Campaign");

        for (const update of chatUpdates) {
          const rawJid = update.id || "";
          const phone = rawJid.split("@")[0].replace(/\D/g, "");
          if (!phone) continue;

          // If unreadCount is 0, or readTimestamp is present: the user opened and saw the chat!
          if (update.unreadCount === 0 || update.readTimestamp || update.unread === false) {
            console.log(`📱 [CHAT OPENED SYNC]: Chat with +${phone} opened/read on phone`);
            const contact = await Contact.findOne({
              companyId: id,
              $or: [{ phone: `+${phone}` }, { phone }],
            });

            if (contact) {
              await Message.updateMany(
                {
                  companyId: id,
                  contactId: contact._id,
                  direction: "OUTBOUND",
                  status: { $in: ["SENT", "DELIVERED", "QUEUED"] },
                },
                { status: "READ" },
              );
            }

            const log = await CampaignLog.findOne({
              companyId: id,
              channel: "whatsapp",
              $or: [{ recipientPhone: `+${phone}` }, { recipientPhone: phone }],
              status: "SENT",
            }).sort({ createdAt: -1 });

            if (log) {
              log.status = "OPENED";
              log.openCount = Math.max(1, log.openCount || 0);
              log.firstOpenedAt = log.firstOpenedAt || new Date();
              log.lastOpenedAt = new Date();
              log.openDevice = log.openDevice || "Mobile";
              await log.save();

              await Campaign.findByIdAndUpdate(log.campaignId, {
                $inc: { "metrics.openCount": 1 },
              });
              console.log(`📱 [CAMPAIGN LOG OPENED VIA CHAT SYNC]: +${phone} in campaign ${log.campaignId}`);
            }
          }
        }
      } catch (err) {
        console.warn("Error processing chats.update:", err.message);
      }
    });

    // 6. Track presence (when recipient is active/typing in chat)
    sock.ev.on("presence.update", async ({ id: jid, presences }) => {
      try {
        const phone = (jid || "").split("@")[0].replace(/\D/g, "");
        if (!phone) return;

        const isUserActive = Object.values(presences || {}).some(
          (p) => p.lastKnownPresence === "composing" || p.lastKnownPresence === "recording" || p.lastKnownPresence === "available"
        );

        if (isUserActive) {
          const Message = require("../models/Message");
          const Contact = require("../models/Contact");
          const CampaignLog = require("../models/CampaignLog");
          const Campaign = require("../models/Campaign");

          const contact = await Contact.findOne({
            companyId: id,
            $or: [{ phone: `+${phone}` }, { phone }],
          });

          if (contact) {
            await Message.updateMany(
              {
                companyId: id,
                contactId: contact._id,
                direction: "OUTBOUND",
                status: { $in: ["SENT", "DELIVERED", "QUEUED"] },
              },
              { status: "READ" },
            );
          }

          const log = await CampaignLog.findOne({
            companyId: id,
            channel: "whatsapp",
            $or: [{ recipientPhone: `+${phone}` }, { recipientPhone: phone }],
            status: "SENT",
          }).sort({ createdAt: -1 });

          if (log) {
            log.status = "OPENED";
            log.openCount = Math.max(1, log.openCount || 0);
            log.firstOpenedAt = log.firstOpenedAt || new Date();
            log.lastOpenedAt = new Date();
            log.openDevice = log.openDevice || "Mobile";
            await log.save();

            await Campaign.findByIdAndUpdate(log.campaignId, {
              $inc: { "metrics.openCount": 1 },
            });
            console.log(`📱 [CAMPAIGN LOG OPENED VIA PRESENCE]: +${phone} active in chat`);
          }
        }
      } catch (err) {
        console.warn("Error in presence.update:", err.message);
      }
    });

    // Wait up to 3 seconds for QR or open connection so caller receives it synchronously
    for (let i = 0; i < 12; i++) {
      if (session.qr || session.status === "CONNECTED") break;
      await new Promise((r) => setTimeout(r, 250));
    }

    return session;
  } catch (err) {
    session.initializing = false;
    session.status = "DISCONNECTED";
    console.error(`Failed to initialize WhatsApp Web for workspace ${id}:`, err);
    throw err;
  }
}

/**
 * Gets the current session or creates/refreshes a clean one.
 */
async function getOrCreateSession(companyId) {
  const id = String(companyId);
  const session = activeSessions.get(id);

  if (session && session.sock) {
    if (session.status === "CONNECTED" || (session.status === "QR_READY" && session.qr)) {
      return session;
    }
    if (session.initializing) {
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 300));
        if (session.qr || session.status === "CONNECTED") return session;
      }
    }
  }

  return startSession(id);
}

/**
 * Returns current status and QR code.
 */
async function getSessionStatus(companyId) {
  try {
    const session = await getOrCreateSession(companyId);
    return {
      connected: session.status === "CONNECTED",
      status: session.status,
      phone: session.phone,
      qrCode: session.qr,
      connectedAt: session.connectedAt,
    };
  } catch (err) {
    return {
      connected: false,
      status: "DISCONNECTED",
      phone: null,
      qrCode: null,
      connectedAt: null,
    };
  }
}

/**
 * Disconnects and removes stored credentials for a company.
 */
async function disconnectSession(companyId) {
  const compIdStr = String(companyId);
  const session = activeSessions.get(compIdStr);

  if (session?.sock) {
    try {
      session.sock.ev.removeAllListeners();
      session.sock.logout().catch(() => {});
      session.sock.end(new Error("User disconnected"));
    } catch (_) {}
  }

  activeSessions.delete(compIdStr);

  const sessionPath = path.join(__dirname, "../../sessions", compIdStr);
  if (fs.existsSync(sessionPath)) {
    try {
      fs.rmSync(sessionPath, { recursive: true, force: true });
    } catch (_) {}
  }

  return { connected: false };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForConnectedSession(compIdStr, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = activeSessions.get(compIdStr);
    if (!current || current.status === "QR_READY") return null;
    if (current.status === "CONNECTED" && current.sock) return current;
    await sleep(500);
  }
  const finalSession = activeSessions.get(compIdStr);
  return finalSession?.status === "CONNECTED" && finalSession?.sock ? finalSession : null;
}

function buildImagePayload(src) {
  if (!src || typeof src !== "string") return null;
  const dataUriMatch = src.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/);
  if (dataUriMatch) {
    return Buffer.from(dataUriMatch[1], "base64");
  }
  if (/^https?:\/\//i.test(src)) {
    return { url: src };
  }
  return null;
}

/**
 * Sends a plain, templated, or media+caption message via WhatsApp Web socket.
 */
async function sendTextMessage(companyId, rawPhone, messageText, images = []) {
  const compIdStr = String(companyId);
  let session = activeSessions.get(compIdStr);

  if (!session || session.status === "QR_READY") {
    throw new AppError(
      400,
      "WhatsApp Web is not connected. Please scan the QR code in Settings > WhatsApp Connection.",
    );
  }

  if (session.status !== "CONNECTED" || !session.sock) {
    session = await waitForConnectedSession(compIdStr, 10000);
  }

  if (!session || session.status !== "CONNECTED" || !session.sock) {
    throw new AppError(
      400,
      "WhatsApp Web is not connected. Please scan the QR code in Settings > WhatsApp Connection.",
    );
  }

  // Normalize phone number (digits only, ensure 91 if 10-digit Indian number)
  let clean = String(rawPhone || "").replace(/\D/g, "");
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  const jid = `${clean}@s.whatsapp.net`;

  console.log(`📤 [WHATSAPP WEB DISPATCH]: Sending message to ${jid}`);

  const mediaPayloads = Array.isArray(images)
    ? images.map(buildImagePayload).filter(Boolean)
    : [];

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const current = activeSessions.get(compIdStr);
      const sockToUse = current?.status === "CONNECTED" && current?.sock ? current.sock : session.sock;

      let sent;
      if (mediaPayloads.length > 0) {
        sent = await sockToUse.sendMessage(jid, {
          image: mediaPayloads[0],
          caption: messageText || "",
        });
        for (let i = 1; i < mediaPayloads.length; i += 1) {
          await sockToUse.sendMessage(jid, { image: mediaPayloads[i] });
        }
      } else {
        sent = await sockToUse.sendMessage(jid, { text: messageText });
      }

      const messageId = sent?.key?.id || `wa-web-${Date.now()}`;

      return {
        success: true,
        messageId,
      };
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || "").toLowerCase();
      const isTransient = msg.includes("connection closed") || msg.includes("timed out") || msg.includes("stream errored") || msg.includes("not open");
      if (attempt < 2 && isTransient) {
        console.warn(`⚠️ [WHATSAPP WEB RETRY]: Transient error (${err.message}) for ${jid}, waiting for reconnect...`);
        await sleep(3500);
        const recovered = await waitForConnectedSession(compIdStr, 10000);
        if (recovered) {
          session = recovered;
          continue;
        }
      }
      throw err;
    }
  }

  throw lastError;
}

module.exports = {
  getSessionStatus,
  disconnectSession,
  sendTextMessage,
  initSession: startSession,
};
