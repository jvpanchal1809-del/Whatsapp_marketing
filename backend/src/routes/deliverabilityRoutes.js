const express = require("express");
const ctrl = require("../controllers/deliverabilityController");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER"), requireCompany);

router.get("/overview", ctrl.getDeliverabilityOverview);
router.get("/domains", ctrl.listSenderDomains);
router.post("/domains", verifyClientOrigin, ctrl.addSenderDomain);
router.post("/domains/:id/verify", verifyClientOrigin, ctrl.checkSenderDomainDns);
router.delete("/domains/:id", verifyClientOrigin, ctrl.deleteSenderDomain);

router.get("/accounts", ctrl.listSenderAccounts);
router.post("/accounts", verifyClientOrigin, ctrl.addSenderAccount);
router.delete("/accounts/:id", verifyClientOrigin, ctrl.deleteSenderAccount);

router.get("/bounces", ctrl.listBounces);
router.post("/bounces", verifyClientOrigin, ctrl.recordManualBounce);

module.exports = router;
