const express = require("express");
const authController = require("../controllers/authController");
const { authenticate, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/register", verifyClientOrigin, authController.register);
router.post("/login", verifyClientOrigin, authController.login);
router.post("/2fa/verify-login", verifyClientOrigin, authController.verifyTwoFactorLogin);
router.get("/me", authenticate, authController.currentUser);
router.post("/2fa/enroll", authenticate, verifyClientOrigin, authController.startTwoFactorEnrollment);
router.post("/2fa/confirm", authenticate, verifyClientOrigin, authController.confirmTwoFactorEnrollment);
router.post("/2fa/disable", authenticate, verifyClientOrigin, authController.disableTwoFactor);
router.post("/2fa/recovery-codes/regenerate", authenticate, verifyClientOrigin, authController.regenerateRecoveryCodes);
router.post("/refresh", verifyClientOrigin, authController.refresh);
router.post("/logout", verifyClientOrigin, authController.logout);

module.exports = router;