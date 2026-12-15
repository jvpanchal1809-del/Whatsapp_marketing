const express = require("express");
const platformController = require("../controllers/platformController");
const { authenticate, authorizeRoles, requireCompany } = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/company/dashboard", authenticate, requireCompany, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), platformController.companyDashboard);
router.use("/platform", authenticate, authorizeRoles("SUPER_ADMIN"));
router.get("/platform/overview", platformController.platformOverview);
router.get("/platform/companies", platformController.listCompanies);
router.get("/platform/conversations", platformController.listPlatformConversations);
router.post("/platform/companies", platformController.createCompany);
router.patch("/platform/companies/:companyId/status", platformController.updateCompanyStatus);

module.exports = router;
