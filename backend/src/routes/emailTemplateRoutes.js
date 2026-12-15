const express = require("express");
const emailTemplateController = require("../controllers/emailTemplateController");
const campaignUpload = require("../middleware/campaignUpload");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);

router.post("/upload-image", verifyClientOrigin, campaignUpload.single("image"), emailTemplateController.uploadTemplateImage);
router.post("/upload-images", verifyClientOrigin, campaignUpload.bundleUpload.array("files", 50), emailTemplateController.uploadMultipleTemplateImages);
router.post("/import-bundle", verifyClientOrigin, campaignUpload.bundleUpload.array("files", 50), emailTemplateController.importHtmlBundle);
router.post("/lint", verifyClientOrigin, emailTemplateController.lintTemplate);
router.get("/", emailTemplateController.getEmailTemplates);
router.post("/", verifyClientOrigin, emailTemplateController.createEmailTemplate);
router.get("/:id", emailTemplateController.getEmailTemplateById);
router.get("/:id/versions", emailTemplateController.getTemplateVersions);
router.post("/:id/duplicate", verifyClientOrigin, emailTemplateController.duplicateEmailTemplate);
router.post("/:id/restore/:versionNumber", verifyClientOrigin, emailTemplateController.restoreTemplateVersion);
router.post("/:id/share", verifyClientOrigin, emailTemplateController.shareEmailTemplate);
router.put("/:id", verifyClientOrigin, emailTemplateController.updateEmailTemplate);
router.delete("/:id", verifyClientOrigin, emailTemplateController.deleteEmailTemplate);

module.exports = router;
