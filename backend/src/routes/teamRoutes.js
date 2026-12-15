const express = require("express");
const authController = require("../controllers/authController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

router.post(
  "/agents",
  verifyClientOrigin,
  authenticate,
  authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"),
  requireCompany,
  authController.createAgent,
);

module.exports = router;
