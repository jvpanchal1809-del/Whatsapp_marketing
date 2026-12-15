
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const app = require("./app");
const connectDatabase = require("./config/database");
const { autoProvisionSuperAdmin } = require("./services/authService");
const { initCampaignCron } = require("./cron/campaignWorker");

async function startServer() {
  try {
    if (!process.env.JWT_ACCESS_SECRET || process.env.JWT_ACCESS_SECRET.length < 32) {
      throw new Error("JWT_ACCESS_SECRET must be configured with at least 32 characters.");
    }

    await connectDatabase();
    await autoProvisionSuperAdmin();
    initCampaignCron();

    // Auto-connect WhatsApp Web for active workspaces on startup
    try {
      const whatsappWebService = require("./services/whatsappWebService");
      const Company = require("./models/Company");
      Company.find({ status: "ACTIVE" })
        .select("_id")
        .then((companies) => {
          for (const comp of companies) {
            whatsappWebService.getSessionStatus(comp._id).catch(() => {});
          }
        })
        .catch(() => {});
    } catch (_) {}

    if (process.env.VERIFY_SMTP_ON_STARTUP === "true") {
      const { verifySmtpConnection } = require("./services/emailService");
      verifySmtpConnection()
        .then(() => console.log("✅ [SMTP READY] Zoho SMTP server verified successfully!"))
        .catch((err) => console.warn("⚠️ [SMTP WARNING] Could not verify SMTP:", err.message));
    }

    const port = process.env.PORT || 5000;
    const server = app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });

    server.on("error", (error) => {
      console.error("Failed to start the HTTP server:", error);
      process.exitCode = 1;
    });
    return server;
  } catch (error) {
    console.error("Failed to connect to MongoDB; server was not started:", error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
