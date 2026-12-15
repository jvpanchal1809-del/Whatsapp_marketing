const express = require("express");
const crypto = require("crypto");
const AuditLog = require("../models/AuditLog");
const ApiKey = require("../models/ApiKey");
const UsageQuota = require("../models/UsageQuota");
const Company = require("../models/Company");
const Contact = require("../models/Contact");
const CampaignLog = require("../models/CampaignLog");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");
const { AppError } = require("../utils/helpers");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);

router.get("/audit-logs", async (req, res) => {
  const logs = await AuditLog.find({ companyId: req.companyId })
    .sort({ createdAt: -1 })
    .limit(150)
    .lean();
  return res.json({ success: true, data: { logs } });
});

router.get("/api-keys", async (req, res) => {
  const keys = await ApiKey.find({ companyId: req.companyId })
    .select("-keyHash")
    .sort({ createdAt: -1 })
    .lean();
  return res.json({ success: true, data: { keys } });
});

router.post("/api-keys", verifyClientOrigin, async (req, res) => {
  const { name, scopes = ["campaigns:read", "contacts:read"] } = req.body || {};
  if (!name || String(name).trim().length < 2) throw new AppError(400, "API key label is required.");

  const rawSecret = `gtks_live_${crypto.randomBytes(24).toString("hex")}`;
  const keyHash = crypto.createHash("sha256").update(rawSecret).digest("hex");
  const keyPrefix = rawSecret.slice(0, 14);

  const keyDoc = await ApiKey.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: String(name).trim().slice(0, 100),
    keyPrefix,
    keyHash,
    scopes: Array.isArray(scopes) ? scopes : ["campaigns:read"],
  });

  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "API_KEY_CREATED",
    resourceType: "ApiKey",
    resourceId: keyDoc._id.toString(),
    details: `Created API key "${keyDoc.name}" (${keyPrefix}...)`,
  }).catch(() => {});

  return res.status(201).json({
    success: true,
    data: {
      apiKey: { _id: keyDoc._id, name: keyDoc.name, keyPrefix, scopes: keyDoc.scopes },
      rawKeyOnce: rawSecret,
    },
  });
});

router.delete("/api-keys/:id", verifyClientOrigin, async (req, res) => {
  await ApiKey.updateOne({ _id: req.params.id, companyId: req.companyId }, { $set: { revokedAt: new Date() } });
  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "API_KEY_REVOKED",
    resourceType: "ApiKey",
    resourceId: req.params.id,
  }).catch(() => {});
  return res.json({ success: true, data: { revoked: true } });
});

router.get("/quotas", async (req, res) => {
  const monthKey = new Date().toISOString().slice(0, 7);
  const startOfMonth = new Date(`${monthKey}-01T00:00:00.000Z`);

  const [contactsCount, emailsThisMonth, quotaDoc] = await Promise.all([
    Contact.countDocuments({ companyId: req.companyId, deletedAt: null }),
    CampaignLog.countDocuments({ companyId: req.companyId, channel: "email", createdAt: { $gte: startOfMonth } }),
    UsageQuota.findOneAndUpdate(
      { companyId: req.companyId, monthKey },
      { $setOnInsert: { companyId: req.companyId, monthKey } },
      { upsert: true, returnDocument: "after" }
    ).lean(),
  ]);

  return res.json({
    success: true,
    data: {
      monthKey,
      contactsUsed: contactsCount,
      contactsLimit: quotaDoc.contactsLimit,
      emailsSentThisMonth: emailsThisMonth,
      emailsLimit: quotaDoc.emailsLimit,
    },
  });
});

router.put("/security/2fa-policy", verifyClientOrigin, async (req, res) => {
  const requireTwoFactorForTeam = Boolean(req.body?.requireTwoFactorForTeam);
  await Company.updateOne({ _id: req.companyId }, { $set: { requireTwoFactorForTeam } });
  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "ORG_2FA_POLICY_UPDATED",
    resourceType: "Company",
    resourceId: req.companyId.toString(),
    details: `Set organization-level 2FA enforcement to ${requireTwoFactorForTeam ? "REQUIRED" : "OPTIONAL"}`,
  }).catch(() => {});

  return res.json({
    success: true,
    data: { requireTwoFactorForTeam },
  });
});

module.exports = router;
