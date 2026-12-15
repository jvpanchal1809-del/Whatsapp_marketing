const express = require("express");
const ctrl = require("../controllers/abTestController");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER"), requireCompany);

router.get("/", ctrl.listAbTests);
router.get("/:id", ctrl.getAbTestById);
router.post("/", verifyClientOrigin, ctrl.createAbTest);
router.post("/:id/launch", verifyClientOrigin, ctrl.launchAbTest);
router.post("/:id/evaluate", verifyClientOrigin, ctrl.evaluateAbTest);
router.post("/:id/select-winner", verifyClientOrigin, ctrl.selectAbWinnerManually);
router.post("/:id/rollout", verifyClientOrigin, ctrl.rolloutAbWinner);
router.delete("/:id", verifyClientOrigin, ctrl.deleteAbTest);

module.exports = router;
