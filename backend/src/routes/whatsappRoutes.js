const express = require("express");
const whatsappController = require("../controllers/whatsappController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);
router.get("/status", whatsappController.status);
router.put("/connection", verifyClientOrigin, authorizeRoles("COMPANY_OWNER"), whatsappController.connect);
router.delete("/connection", verifyClientOrigin, authorizeRoles("COMPANY_OWNER"), whatsappController.disconnect);

// WhatsApp Web (QR Code scan engine) routes
router.get("/web/status", whatsappController.webStatus);
router.post("/web/disconnect", verifyClientOrigin, authorizeRoles("COMPANY_OWNER"), whatsappController.webDisconnect);
router.post("/web/send-test", verifyClientOrigin, whatsappController.webSendTest);
router.get("/templates", whatsappController.templates);
router.get("/groups", whatsappController.groups);
router.get("/campaigns", whatsappController.campaigns);
router.post("/campaigns/audience-preview", verifyClientOrigin, whatsappController.audiencePreview);
router.post("/campaigns", verifyClientOrigin, whatsappController.createCampaign);
router.post("/campaigns/send", verifyClientOrigin, whatsappController.sendApiCampaign);
router.delete("/campaigns/:campaignId", verifyClientOrigin, whatsappController.deleteCampaign);

module.exports = router;
