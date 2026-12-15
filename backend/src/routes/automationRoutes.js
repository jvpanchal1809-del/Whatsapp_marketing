const express = require("express");
const ctrl = require("../controllers/automationController");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER"), requireCompany);

router.get("/", ctrl.listWorkflows);
router.post("/", verifyClientOrigin, ctrl.createWorkflow);
router.put("/:id", verifyClientOrigin, ctrl.updateWorkflow);
router.post("/:id/clone", verifyClientOrigin, ctrl.cloneWorkflow);
router.post("/:id/enroll", verifyClientOrigin, ctrl.enrollContact);
router.get("/:id/executions", ctrl.listWorkflowExecutions);
router.delete("/:id", verifyClientOrigin, ctrl.deleteWorkflow);

module.exports = router;
