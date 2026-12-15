const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Company = require("../models/Company");
const crmController = require("../controllers/crmController");
const copilotController = require("../controllers/copilotController");
const {
  authenticate,
  authorizeRoles,
  requireCompany,
  verifyClientOrigin,
} = require("../middleware/authMiddleware");

const router = express.Router();

async function authenticateOrCrmApiKey(req, res, next) {
  const configuredKey = (process.env.EXTERNAL_CRM_API_KEY || "").trim();
  const providedKey = (req.get("x-api-key") || req.query.apiKey || "").trim();
  if (configuredKey && providedKey && configuredKey === providedKey) {
    let targetCompany = null;
    if (req.query.companyId && mongoose.Types.ObjectId.isValid(req.query.companyId)) {
      targetCompany = await Company.findById(req.query.companyId);
    }
    if (!targetCompany) {
      targetCompany = await Company.findOne({ name: "gitakshmi" }) || await Company.findOne({});
    }
    if (targetCompany) {
      req.company = targetCompany;
      req.companyId = targetCompany._id;
      return next();
    }
  }
  return authenticate(req, res, () =>
    requireCompany(req, res, () =>
      authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "AGENT")(req, res, next)
    )
  );
}

async function optionalAuthenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const [scheme, token] = authorization.split(" ");
  if (scheme === "Bearer" && token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: "whatsapp-business-suite",
        audience: "whatsapp-business-suite-api",
      });
      const user = await User.findById(payload.sub);
      if (user && user.status === "ACTIVE") {
        req.user = user;
        if (user.companyId) {
          const company = await Company.findById(user.companyId);
          if (company && company.status === "ACTIVE") {
            req.company = company;
            req.companyId = user.companyId;
          }
        }
      }
    } catch {
      // Proceed without user
    }
  }
  return next();
}

// Inbound Conversation API for CRM (direct chatbot, webhook, or external integration)
router.post("/inbound-conversation", optionalAuthenticate, crmController.addInboundConversation);

// Fetch Gyanvi chatbot conversations for External CRM Sync (Bearer JWT or x-api-key)
router.get("/conversations", authenticateOrCrmApiKey, crmController.listConversations);
router.post("/conversations/:leadId/retry-sync", authenticate, requireCompany, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "AGENT"), verifyClientOrigin, crmController.retryConversationCrmSync);

// Authenticated CRM & AI Copilot Routes
router.use(authenticate, requireCompany, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "AGENT"));
router.get("/agents", authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), crmController.agents);
router.get("/leads", crmController.listLeads);
router.post("/leads", verifyClientOrigin, crmController.createLead);
router.put("/leads/:leadId", verifyClientOrigin, crmController.updateLead);
router.delete("/leads/:leadId", verifyClientOrigin, authorizeRoles("COMPANY_OWNER"), crmController.archiveLead);
router.get("/tasks", crmController.listTasks);
router.post("/tasks", verifyClientOrigin, crmController.createTask);
router.put("/tasks/:taskId", verifyClientOrigin, crmController.updateTask);
router.delete("/tasks/:taskId", verifyClientOrigin, authorizeRoles("COMPANY_OWNER"), crmController.archiveTask);

// Company Admin AI Copilot & Template Response Performance
router.get("/template-performance", copilotController.getTemplatePerformance);
router.post("/copilot-chat", copilotController.handleCopilotChat);

module.exports = router;
