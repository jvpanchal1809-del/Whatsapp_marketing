const express = require("express");
const mongoose = require("mongoose");
const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const DeliveryAttempt = require("../models/DeliveryAttempt");
const WebhookDelivery = require("../models/WebhookDelivery");
const AuditLog = require("../models/AuditLog");
const { getWorkerHealthStatus, processTransientRetries } = require("../cron/campaignWorker");
const { checkSmtpProviderHealth } = require("../services/smtpProviderService");
const {
  getIntegrationsReadinessStatus,
  testIntegrationConnection,
} = require("../services/integrationHealthService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);

router.get("/health", async (req, res) => {
  const companyId = req.companyId;
  const [pendingBatches, processingBatches, deferredRetries, failedAttempts, failedWebhooks, smtpHealth] = await Promise.all([
    CampaignBatch.countDocuments({ companyId, status: "PENDING" }),
    CampaignBatch.countDocuments({ companyId, status: "PROCESSING" }),
    DeliveryAttempt.countDocuments({ companyId, retryable: true, errorCategory: "TRANSIENT" }),
    DeliveryAttempt.countDocuments({ companyId, status: "FAILED" }),
    WebhookDelivery.countDocuments({ companyId, status: "FAILED" }),
    checkSmtpProviderHealth(),
  ]);

  return res.json({
    success: true,
    data: {
      databaseConnected: mongoose.connection.readyState === 1,
      worker: getWorkerHealthStatus(),
      smtp: smtpHealth,
      queue: { pendingBatches, processingBatches, deferredRetries, failedAttempts },
      failedWebhooks,
      uptimeSeconds: Math.round(process.uptime()),
    },
  });
});

router.post("/emergency-pause", verifyClientOrigin, async (req, res) => {
  const pausedCampaigns = await Campaign.updateMany(
    { companyId: req.companyId, status: { $in: ["PENDING", "PROCESSING", "QUEUED", "SCHEDULED"] } },
    { $set: { status: "PAUSED", pausedAt: new Date(), errorMessage: "Paused by administrator emergency stop." } }
  );
  await CampaignBatch.updateMany(
    { companyId: req.companyId, status: { $in: ["PENDING", "SCHEDULED"] } },
    { $set: { status: "PAUSED" } }
  );

  await AuditLog.create({
    companyId: req.companyId,
    actorId: req.user._id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action: "EMERGENCY_PAUSE_ALL_CAMPAIGNS",
    details: `Paused ${pausedCampaigns.modifiedCount || 0} active/scheduled campaigns.`,
  }).catch(() => {});

  return res.json({ success: true, data: { pausedCount: pausedCampaigns.modifiedCount || 0 } });
});

router.post("/retry-deferred", verifyClientOrigin, async (req, res) => {
  await processTransientRetries().catch(() => {});
  return res.json({ success: true, data: { triggered: true } });
});

router.get("/integrations", async (req, res) => {
  const status = await getIntegrationsReadinessStatus(req.companyId);
  return res.json({ success: true, data: status });
});

router.post("/integrations/test", verifyClientOrigin, async (req, res) => {
  const key = String(req.body?.integrationKey || "crm_business").trim();
  const result = await testIntegrationConnection(key, req.companyId, req.user);
  return res.json({ success: true, data: result });
});

module.exports = router;
