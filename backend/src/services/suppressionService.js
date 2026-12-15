const mongoose = require("mongoose");
const SuppressionList = require("../models/SuppressionList");
const ConsentHistory = require("../models/ConsentHistory");
const Contact = require("../models/Contact");

async function isRecipientSuppressed(companyId, { email = "", phone = "" } = {}) {
  if (!companyId || !mongoose.isValidObjectId(companyId)) return { suppressed: false, reason: "" };
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();

  const or = [];
  if (cleanEmail) or.push({ email: cleanEmail });
  if (cleanPhone) or.push({ phone: cleanPhone });
  if (!or.length) return { suppressed: false, reason: "" };

  const match = await SuppressionList.findOne({ companyId, $or: or }).select("reason source suppressedAt").lean();
  if (match) {
    return { suppressed: true, reason: match.reason, source: match.source, suppressedAt: match.suppressedAt };
  }

  // Also check explicit OPTED_OUT consent on active contact
  const contactOr = [];
  if (cleanEmail) contactOr.push({ email: cleanEmail });
  if (cleanPhone) contactOr.push({ phone: cleanPhone });
  const optedOutContact = await Contact.findOne({
    companyId,
    deletedAt: null,
    consentStatus: "OPTED_OUT",
    $or: contactOr,
  }).select("_id").lean();

  if (optedOutContact) {
    return { suppressed: true, reason: "CONSENT_REVOKED", source: "contact_consent" };
  }
  return { suppressed: false, reason: "" };
}

async function filterSuppressedRecipients(companyId, recipients = []) {
  if (!companyId || !mongoose.isValidObjectId(companyId) || !Array.isArray(recipients) || !recipients.length) {
    return { eligible: recipients || [], suppressed: [] };
  }

  const emails = [...new Set(recipients.map((r) => String(r.email || "").trim().toLowerCase()).filter(Boolean))];
  const phones = [...new Set(recipients.map((r) => String(r.phone || "").trim()).filter(Boolean))];
  if (!emails.length && !phones.length) return { eligible: recipients, suppressed: [] };

  const blockedEmails = new Set();
  const blockedPhones = new Set();
  const CHUNK_SIZE = 2000;

  for (let i = 0; i < emails.length; i += CHUNK_SIZE) {
    const emailChunk = emails.slice(i, i + CHUNK_SIZE);
    const [sDocs, cDocs] = await Promise.all([
      SuppressionList.find({ companyId, email: { $in: emailChunk } }).select("email").lean(),
      Contact.find({ companyId, deletedAt: null, consentStatus: "OPTED_OUT", email: { $in: emailChunk } }).select("email").lean(),
    ]);
    for (const s of sDocs) if (s.email) blockedEmails.add(String(s.email).trim().toLowerCase());
    for (const c of cDocs) if (c.email) blockedEmails.add(String(c.email).trim().toLowerCase());
  }

  for (let i = 0; i < phones.length; i += CHUNK_SIZE) {
    const phoneChunk = phones.slice(i, i + CHUNK_SIZE);
    const [sDocs, cDocs] = await Promise.all([
      SuppressionList.find({ companyId, phone: { $in: phoneChunk } }).select("phone").lean(),
      Contact.find({ companyId, deletedAt: null, consentStatus: "OPTED_OUT", phone: { $in: phoneChunk } }).select("phone").lean(),
    ]);
    for (const s of sDocs) if (s.phone) blockedPhones.add(String(s.phone).trim());
    for (const c of cDocs) if (c.phone) blockedPhones.add(String(c.phone).trim());
  }

  const eligible = [];
  const suppressed = [];
  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    const em = r.email ? String(r.email).trim().toLowerCase() : "";
    const ph = r.phone ? String(r.phone).trim() : "";
    if ((em && blockedEmails.has(em)) || (ph && blockedPhones.has(ph))) {
      suppressed.push(r);
    } else {
      eligible.push(r);
    }
  }
  return { eligible, suppressed };
}

async function suppressRecipient({
  companyId,
  email = "",
  phone = "",
  reason = "UNSUBSCRIBED",
  source = "email_unsubscribe",
  campaignId = null,
  contactId = null,
  ipAddress = "",
  userAgent = "",
  notes = "",
}) {
  if (!companyId) return null;
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();
  if (!cleanEmail && !cleanPhone) return null;

  const query = cleanEmail
    ? { companyId, email: cleanEmail }
    : { companyId, phone: cleanPhone };

  const record = await SuppressionList.findOneAndUpdate(
    query,
    {
      $set: {
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        reason,
        source,
        campaignId: campaignId || null,
        notes: String(notes || "").slice(0, 300),
        suppressedAt: new Date(),
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  // Sync Contact consentStatus = OPTED_OUT for matching records (never delete historical data)
  const contactOr = [];
  if (cleanEmail) contactOr.push({ email: cleanEmail });
  if (cleanPhone) contactOr.push({ phone: cleanPhone });
  if (contactOr.length) {
    await Contact.updateMany(
      { companyId, $or: contactOr },
      { $set: { consentStatus: "OPTED_OUT" } }
    ).catch(() => {});
  }

  await ConsentHistory.create({
    companyId,
    contactId: contactId || null,
    email: cleanEmail,
    phone: cleanPhone,
    action: reason === "UNSUBSCRIBED" ? "UNSUBSCRIBED" : "SUPPRESSED",
    channel: cleanEmail && cleanPhone ? "both" : cleanEmail ? "email" : "whatsapp",
    source,
    campaignId: campaignId || null,
    ipAddress: String(ipAddress || "").slice(0, 120),
    userAgent: String(userAgent || "").slice(0, 300),
    notes,
  }).catch(() => {});

  return record;
}

async function removeSuppression(companyId, { email = "", phone = "" } = {}) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = String(phone || "").trim();
  const or = [];
  if (cleanEmail) or.push({ email: cleanEmail });
  if (cleanPhone) or.push({ phone: cleanPhone });
  if (!or.length) return 0;
  const res = await SuppressionList.deleteMany({ companyId, $or: or });
  return res.deletedCount || 0;
}

module.exports = {
  isRecipientSuppressed,
  filterSuppressedRecipients,
  suppressRecipient,
  removeSuppression,
};
