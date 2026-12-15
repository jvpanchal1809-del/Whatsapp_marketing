const express = require("express");
const LeadScoreRule = require("../models/LeadScoreRule");
const Contact = require("../models/Contact");
const { ensureDefaultScoringRules, classifyLeadCategory } = require("../services/leadScoringService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");
const { AppError } = require("../utils/helpers");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER", "AGENT"), requireCompany);

router.get("/scoring-rules", async (req, res) => {
  await ensureDefaultScoringRules(req.companyId);
  const rules = await LeadScoreRule.find({ companyId: req.companyId }).sort({ points: -1 }).lean();
  return res.json({ success: true, data: { rules } });
});

router.post("/scoring-rules", verifyClientOrigin, async (req, res) => {
  const { eventType, label, points, productCategory = "", urlPattern = "" } = req.body || {};
  if (!eventType || !label || !Number.isFinite(Number(points))) {
    throw new AppError(400, "eventType, label, and numeric points are required.");
  }
  const rule = await LeadScoreRule.create({
    companyId: req.companyId,
    eventType,
    label: String(label).trim(),
    points: Number(points),
    productCategory: String(productCategory || "").trim(),
    urlPattern: String(urlPattern || "").trim(),
  });
  return res.status(201).json({ success: true, data: { rule } });
});

router.delete("/scoring-rules/:id", verifyClientOrigin, async (req, res) => {
  await LeadScoreRule.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
});

router.get("/leaderboard", async (req, res) => {
  const category = String(req.query.category || "").toUpperCase();
  const query = { companyId: req.companyId, deletedAt: null };
  if (category && category !== "ALL") query.leadCategory = category;

  const contacts = await Contact.find(query)
    .select("name email phone companyName industry leadScore leadCategory productInterests lastEngagedAt lifecycleStage consentStatus")
    .sort({ leadScore: -1, lastEngagedAt: -1 })
    .limit(100)
    .lean();

  const mapped = contacts.map((c) => ({
    ...c,
    leadCategory: c.leadCategory || classifyLeadCategory(c.leadScore),
  }));

  return res.json({ success: true, data: { contacts: mapped } });
});

module.exports = router;
