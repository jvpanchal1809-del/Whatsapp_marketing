const express = require("express");
const whatsappTemplateController = require("../controllers/whatsappTemplateController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);

router.get("/", whatsappTemplateController.getTemplates);
router.post("/sync", verifyClientOrigin, whatsappTemplateController.syncTemplates);
router.post("/", verifyClientOrigin, whatsappTemplateController.createTemplate);
router.put("/:id", verifyClientOrigin, whatsappTemplateController.updateTemplate);
router.delete("/:id", verifyClientOrigin, whatsappTemplateController.deleteTemplate);

module.exports = router;
