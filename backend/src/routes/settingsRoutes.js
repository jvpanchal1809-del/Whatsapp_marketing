const express = require("express");
const Company = require("../models/Company");
const AuditLog = require("../models/AuditLog");
const smtpSettingsController = require("../controllers/smtpSettingsController");
const { isValidIanaTimezone, DEFAULT_TIMEZONE } = require("../services/timezoneService");
const { normalizeSendingPolicies, getProviderSendingLimits } = require("../services/sendingPolicyService");
const { AppError } = require("../utils/helpers");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();
const adminOnly = authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN");

router.use(authenticate, requireCompany);

router.get("/smtp", adminOnly, smtpSettingsController.getSmtpConfig);
router.put("/smtp", adminOnly, verifyClientOrigin, smtpSettingsController.updateSmtpConfig);
router.post("/smtp/test", adminOnly, verifyClientOrigin, smtpSettingsController.testSmtpConfig);
router.delete("/smtp", adminOnly, verifyClientOrigin, smtpSettingsController.resetSmtpConfig);

router.get("/timezone", adminOnly, async (req, res) => {
  const company = await Company.findById(req.companyId).select("defaultTimezone").lean();
  return res.json({
    success: true,
    data: { defaultTimezone: company?.defaultTimezone || DEFAULT_TIMEZONE },
  });
});

router.put("/timezone", adminOnly, verifyClientOrigin, async (req, res) => {
  const tz = String(req.body?.defaultTimezone || "").trim();
  if (!isValidIanaTimezone(tz)) {
    throw new AppError(400, "Enter a valid IANA timezone identifier (e.g. Asia/Kolkata, America/New_York, Europe/London).");
  }
  await Company.updateOne(
    { _id: req.companyId },
    { $set: { defaultTimezone: tz, "sendingPolicies.defaultTimezone": tz } }
  );
  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "WORKSPACE_TIMEZONE_UPDATED",
    details: `Updated workspace default timezone to ${tz}`,
  }).catch(() => {});
  return res.json({ success: true, data: { defaultTimezone: tz } });
});

router.get("/sending-policies", async (req, res) => {
  const company = await Company.findById(req.companyId)
    .select("name defaultTimezone sendingPolicies")
    .lean();
  const policy = normalizeSendingPolicies(company || {});
  const providerLimits = getProviderSendingLimits(policy);
  const canEdit = ["COMPANY_OWNER", "COMPANY_ADMIN"].includes(req.user.role);

  return res.json({
    success: true,
    data: {
      policy,
      providerLimits,
      canEdit,
    },
  });
});

router.put("/sending-policies", adminOnly, verifyClientOrigin, async (req, res) => {
  const body = req.body || {};
  const tz = String(body.defaultTimezone || DEFAULT_TIMEZONE).trim();
  if (!isValidIanaTimezone(tz)) {
    throw new AppError(400, "Enter a valid IANA timezone identifier (e.g. Asia/Kolkata, America/New_York, Europe/London).");
  }

  const maxCapRaw = Number(body.maxEmailsPerContactPerDay ?? 0);
  if (!Number.isFinite(maxCapRaw) || maxCapRaw < 0 || maxCapRaw > 100) {
    throw new AppError(400, "Maximum marketing emails per contact per day must be between 0 and 100.");
  }

  const provRaw = Number(body.providerMaxEmailsPerMinute ?? 0);
  if (!Number.isFinite(provRaw) || provRaw < 0 || provRaw > 5000) {
    throw new AppError(400, "Provider rate limit (emails per minute) must be between 0 and 5000.");
  }

  const startHour = Number(body.quietHours?.startHour ?? 21);
  const endHour = Number(body.quietHours?.endHour ?? 8);
  if (
    !Number.isInteger(startHour) || startHour < 0 || startHour > 23 ||
    !Number.isInteger(endHour) || endHour < 0 || endHour > 23
  ) {
    throw new AppError(400, "Quiet hours start and end hours must be whole hours between 0 and 23.");
  }

  const tzMode = body.defaultTimezoneMode === "RECIPIENT_LOCAL" ? "RECIPIENT_LOCAL" : "CAMPAIGN_TZ";
  const nextPolicies = {
    maxEmailsPerContactPerDay: Math.trunc(maxCapRaw),
    defaultTimezone: tz,
    defaultTimezoneMode: tzMode,
    quietHours: {
      enabled: Boolean(body.quietHours?.enabled),
      startHour,
      endHour,
    },
    requireManagerApproval: Boolean(body.requireManagerApproval),
    providerMaxEmailsPerMinute: Math.trunc(provRaw),
    allowCampaignFrequencyOverride: body.allowCampaignFrequencyOverride !== false,
    allowCampaignQuietHoursOverride: body.allowCampaignQuietHoursOverride !== false,
    allowCampaignTimezoneOverride: body.allowCampaignTimezoneOverride !== false,
    allowCampaignApprovalOverride: body.allowCampaignApprovalOverride !== false,
  };

  const updated = await Company.findOneAndUpdate(
    { _id: req.companyId },
    { $set: { defaultTimezone: tz, sendingPolicies: nextPolicies } },
    { returnDocument: "after" }
  )
    .select("defaultTimezone sendingPolicies")
    .lean();

  const normalized = normalizeSendingPolicies(updated || { defaultTimezone: tz, sendingPolicies: nextPolicies });
  const providerLimits = getProviderSendingLimits(normalized);

  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "WORKSPACE_SENDING_POLICIES_UPDATED",
    details: `Cap=${normalized.maxEmailsPerContactPerDay}/day, TZ=${normalized.defaultTimezone} (${normalized.defaultTimezoneMode}), Quiet=${normalized.quietHours.enabled ? `${normalized.quietHours.startHour}-${normalized.quietHours.endHour}` : "off"}, Approval=${normalized.requireManagerApproval}`,
  }).catch(() => {});

  return res.json({
    success: true,
    data: {
      policy: normalized,
      providerLimits,
      canEdit: true,
    },
  });
});

module.exports = router;
