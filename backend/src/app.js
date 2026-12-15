const cookieParser = require("cookie-parser");
const cors = require("cors");
const express = require("express");
const fs = require("fs");
const helmet = require("helmet");
const mongoose = require("mongoose");
const path = require("path");
const { isAllowedClientOrigin } = require("./utils/helpers");
const { errorHandler, notFoundHandler } = require("./middleware/errorMiddleware");
const { createRateLimiter } = require("./middleware/rateLimitMiddleware");
const authRoutes = require("./routes/authRoutes");
const contactRoutes = require("./routes/contactRoutes");
const crmRoutes = require("./routes/crmRoutes");
const teamRoutes = require("./routes/teamRoutes");
const whatsappRoutes = require("./routes/whatsappRoutes");
const platformRoutes = require("./routes/platformRoutes");
const campaignRoutes = require("./routes/campaignRoutes");
const trackingRoutes = require("./routes/trackingRoutes");
const emailTemplateRoutes = require("./routes/emailTemplateRoutes");
const whatsappTemplateRoutes = require("./routes/whatsappTemplateRoutes");
const settingsRoutes = require("./routes/settingsRoutes");
const widgetRoutes = require("./routes/widgetRoutes");
const deliverabilityRoutes = require("./routes/deliverabilityRoutes");
const automationRoutes = require("./routes/automationRoutes");
const abTestRoutes = require("./routes/abTestRoutes");
const intelligenceRoutes = require("./routes/intelligenceRoutes");
const unifiedInboxRoutes = require("./routes/unifiedInboxRoutes");
const webhookEngineRoutes = require("./routes/webhookEngineRoutes");
const formRoutes = require("./routes/formRoutes");
const reportsRoutes = require("./routes/reportsRoutes");
const gyanviAiRoutes = require("./routes/gyanviAiRoutes");
const adminSecurityRoutes = require("./routes/adminSecurityRoutes");
const opsRoutes = require("./routes/opsRoutes");

const app = express();

app.set("trust proxy", 1);

app.use(helmet({
  crossOriginResourcePolicy: false, // Allows tracking pixel image to load in email clients
  contentSecurityPolicy: false, // Allows seamless API calls and assets across any port or domain
}));

app.use((req, res, next) => {
  cors({
    origin: (origin, callback) => {
      if (isAllowedClientOrigin(origin, req)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })(req, res, next);
});
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(cookieParser());

// Static Files (Campaign uploaded images & assets)
app.use("/uploads", express.static(path.join(__dirname, "../public/uploads")));

// Public Tracking & Widget Endpoints (Rate-limited; No Auth Required for email clients, WhatsApp links, & Chatbot)
const publicRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 300, keyPrefix: "public" });
const authRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 60, keyPrefix: "auth" });

app.use("/api/public", publicRateLimiter, trackingRoutes);
app.use("/api/v1/email", publicRateLimiter, trackingRoutes);
app.use("/api/v1/track", publicRateLimiter, trackingRoutes);
app.use("/api/v1/widget", publicRateLimiter, widgetRoutes);
app.use("/api/public/widget", publicRateLimiter, widgetRoutes);

app.use("/api/v1/auth", authRateLimiter, authRoutes);
app.use("/api/v1/contacts", contactRoutes);
app.use("/api/v1/crm", crmRoutes);
app.use("/api/v1/team", teamRoutes);
app.use("/api/v1/whatsapp", whatsappRoutes);
app.use("/api/v1/campaigns", campaignRoutes);
app.use("/api/v1/email-templates", emailTemplateRoutes);
app.use("/api/v1/whatsapp-templates", whatsappTemplateRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/deliverability", deliverabilityRoutes);
app.use("/api/v1/automation", automationRoutes);
app.use("/api/v1/ab-tests", abTestRoutes);
app.use("/api/v1/intelligence", intelligenceRoutes);
app.use("/api/v1/email-inbox", unifiedInboxRoutes);
app.use("/api/v1/webhooks", webhookEngineRoutes);
app.use("/api/v1/lead-forms", formRoutes);
app.use("/api/v1/reports", reportsRoutes);
app.use("/api/v1/ai", gyanviAiRoutes);
app.use("/api/v1/admin", adminSecurityRoutes);
app.use("/api/v1/ops", opsRoutes);
app.use("/api/v1", platformRoutes);

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Backend is running successfully",
    timestamp: new Date(),
  });
});

const databaseStates = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

app.get("/api/v1/health", (req, res) => {
  const databaseStatus = databaseStates[mongoose.connection.readyState] || "unknown";
  const isDatabaseConnected = databaseStatus === "connected";

  res.status(isDatabaseConnected ? 200 : 503).json({
    success: isDatabaseConnected,
    status: isDatabaseConnected ? "ok" : "unavailable",
    database: {
      status: databaseStatus,
    },
    uptimeSeconds: process.uptime(),
    timestamp: new Date(),
  });
});

// Production Static Frontend Hosting (Single-Port Deployment)
const frontendDistPath = path.resolve(__dirname, "../../frontend/dist");
if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));

  // Single-Page Application (SPA) routing fallback for all client routes
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api") && !req.path.startsWith("/uploads")) {
      return res.sendFile(path.resolve(frontendDistPath, "index.html"));
    }
    next();
  });
} else {
  app.get("/", (req, res) => {
    res.json({
      success: true,
      message: "WhatsApp Business Suite Backend",
    });
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
