function findConversationForPhone(conversations, phone) {
  const phoneDigits = String(phone).replace(/\D/g, "");
  return conversations.find((conversation) => {
    const pending = [conversation];
    while (pending.length) {
      const current = pending.shift();
      if (!current || typeof current !== "object") continue;
      if (Array.isArray(current)) {
        pending.push(...current);
        continue;
      }
      for (const [key, value] of Object.entries(current)) {
        if (/^(phone|number|wa_id|contact_phone)$/i.test(key)
          && (typeof value === "string" || typeof value === "number")
          && String(value).replace(/\D/g, "") === phoneDigits) return true;
        if (value && typeof value === "object") pending.push(value);
      }
    }
    return false;
  }) || null;
}

function messageText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) return value.map(messageText).filter(Boolean).join("\n");
  for (const key of ["body", "text", "caption", "title", "content", "description"]) {
    const result = messageText(value[key]);
    if (result) return result;
  }
  return "";
}

function normalizeConversationMessages(messages, { companyId, contactId }) {
  return messages.map((item, index) => {
    const message = item && typeof item === "object" ? item : {};
    const senderDirection = String(message.direction || message.sender_type || "").toLowerCase();
    const outgoing = message.from_me === true || message.fromMe === true
      || ["outbound", "outgoing", "agent", "business"].includes(senderDirection);
    const type = String(message.type || message.message_type || message.messageType || "TEXT").toUpperCase();
    const content = [message.text, message.content, message.body, message.message, message.caption]
      .map(messageText)
      .find(Boolean) || ({ IMAGE: "Image attachment", VIDEO: "Video attachment", AUDIO: "Audio attachment", VOICE: "Voice message", DOCUMENT: "Document attachment", LOCATION: "Location shared", STICKER: "Sticker", CONTACTS: "Contact shared" }[type] || (type === "TEXT" ? "" : `${type.charAt(0)}${type.slice(1).toLowerCase()} message`));
    const timestamp = message.created_at || message.sent_at || message.timestamp || message.time || "";
    const providerMessageId = String(message.id || message.message_id || message._id || `wacm-${index}`);
    return {
      _id: providerMessageId,
      id: providerMessageId,
      companyId,
      contactId,
      direction: outgoing ? "OUTBOUND" : "INBOUND",
      type,
      content,
      status: String(message.status || "RECEIVED").toUpperCase(),
      providerMessageId,
      providerStatus: String(message.status || ""),
      createdAt: timestamp,
      source: "WACM",
    };
  });
}

module.exports = { findConversationForPhone, normalizeConversationMessages };
