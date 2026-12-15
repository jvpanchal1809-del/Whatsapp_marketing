const express = require("express");
const {
  generateSubjectAndPreheader,
  analyzeEmailContentRisk,
  classifyReplyIntent,
  recommendSendWindow,
} = require("../services/gyanviAiService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "AGENT"), requireCompany);

router.get("/status", async (req, res) => {
  const configured = Boolean((process.env.GYANVI_AI_CORE_URL || "").trim());
  return res.json({
    success: true,
    data: {
      mode: configured ? "GYANVI_AI_CORE" : "LOCAL_DETERMINISTIC_FALLBACK",
      coreConnected: configured,
      label: configured ? "Connected to Gyanvi AI Core" : "Local Fallback Engine (Gyanvi Core Disconnected)",
      piiRedaction: true,
    },
  });
});

router.post("/subject-suggestions", verifyClientOrigin, async (req, res) => {
  const result = await generateSubjectAndPreheader(req.body || {});
  return res.json({ success: true, data: result });
});

router.post("/content-risk", verifyClientOrigin, async (req, res) => {
  const result = await analyzeEmailContentRisk(req.body || {});
  return res.json({ success: true, data: result });
});

router.post("/reply-intent", verifyClientOrigin, async (req, res) => {
  const result = classifyReplyIntent(req.body?.text || "");
  return res.json({ success: true, data: result });
});

router.get("/send-time-recommendation", async (req, res) => {
  const result = await recommendSendWindow(req.companyId);
  return res.json({ success: true, data: result });
});

module.exports = router;
