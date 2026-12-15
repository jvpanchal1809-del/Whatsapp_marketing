const express = require("express");
const campaignController = require("../controllers/campaignController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "CAMPAIGN_APPROVER"), requireCompany);

// Audience live estimation & preflight
router.get("/audience/count", campaignController.getAudienceCount);
router.get("/audience-count", campaignController.getAudienceCount);
router.get("/compare", campaignController.compareCampaigns);
router.post("/validate", verifyClientOrigin, campaignController.validateCampaign);

// Test send
router.post("/test", verifyClientOrigin, campaignController.testSend);

// Campaigns CRUD & Actions
router.get("/", campaignController.getCampaigns);
router.post("/create", verifyClientOrigin, campaignController.createCampaign);
router.get("/:id", campaignController.getCampaignById);
router.get("/:id/runs/:runKey/recipients", campaignController.getCampaignRunRecipients);
router.post("/:id/runs/:runKey/cancel", verifyClientOrigin, campaignController.cancelCampaignRun);
router.post("/:id/runs/:runKey/send-now", verifyClientOrigin, campaignController.sendCampaignRunNow);
router.get("/:id/delivery-breakdown", campaignController.getDeliveryBreakdown);
router.get("/:id/analytics", campaignController.getCampaignAnalytics);
router.get("/:id/follow-ups", campaignController.getCampaignFollowUps);
router.post("/:id/follow-ups", verifyClientOrigin, campaignController.createCampaignFollowUp);
router.patch("/:id/follow-ups/:stepIndex/cancel", verifyClientOrigin, campaignController.cancelCampaignFollowUp);
router.get("/:id/versions", campaignController.getCampaignVersions);
router.get("/:id/occurrences", campaignController.getCampaignOccurrences);
router.put("/:id/recurrence/pause", verifyClientOrigin, campaignController.pauseRecurrence);
router.put("/:id/recurrence/resume", verifyClientOrigin, campaignController.resumeRecurrence);
router.put("/:id/recurrence/cancel", verifyClientOrigin, campaignController.cancelRecurrence);
router.post("/:id/validate", verifyClientOrigin, campaignController.validateCampaign);
router.post("/:id/clone", verifyClientOrigin, campaignController.cloneCampaign);
router.post("/:id/request-approval", verifyClientOrigin, campaignController.requestCampaignApproval);
router.post("/:id/approve", verifyClientOrigin, campaignController.approveCampaign);
router.get("/logs/:logId", campaignController.getCampaignLogDetail);
router.post("/logs/:logId/simulate", verifyClientOrigin, campaignController.simulateLogEngagement);
router.delete("/logs/:logId", verifyClientOrigin, campaignController.deleteCampaignLog);
router.put("/logs/:logId/restore", verifyClientOrigin, campaignController.restoreCampaignLog);
router.post("/:id/logs/bulk-delete", verifyClientOrigin, campaignController.bulkDeleteCampaignLogs);
router.post("/:id/reschedule-preview", verifyClientOrigin, campaignController.previewRescheduleAudience);
router.put("/:id/pause", verifyClientOrigin, campaignController.pauseCampaign);
router.put("/:id/resume", verifyClientOrigin, campaignController.resumeCampaign);
router.put("/:id/cancel", verifyClientOrigin, campaignController.cancelCampaign);
router.put("/:id/reschedule", verifyClientOrigin, campaignController.rescheduleCampaign);
router.delete("/:id", verifyClientOrigin, campaignController.deleteCampaign);

module.exports = router;
