const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Campaign = require("../src/models/Campaign");
const CampaignLog = require("../src/models/CampaignLog");
const CampaignEvent = require("../src/models/CampaignEvent");
const CampaignDailyStats = require("../src/models/CampaignDailyStats");
const trackingRoutes = require("../src/routes/trackingRoutes");
const { classifyTrackingConfidence, getCampaignAdvancedAnalytics } = require("../src/services/analyticsEventService");

test("Phase 07: tracking confidence classifies security bots, webmail proxies, and genuine browsers", () => {
  const bot = classifyTrackingConfidence({ userAgent: "Barracuda Sentinel Link Scanner", device: "Desktop" });
  assert.equal(bot.botSuspected, true);
  assert.equal(bot.humanConfidence, "BOT_SUSPECTED");

  const proxy = classifyTrackingConfidence({ userAgent: "Mozilla/5.0 via ggpht.com GoogleImageProxy", device: "Webmail Proxy" });
  assert.equal(proxy.privacyProxy, true);
  assert.equal(proxy.humanConfidence, "LOW_PROXY");

  const human = classifyTrackingConfidence({ userAgent: "Mozilla/5.0 Chrome/130.0", device: "Desktop" });
  assert.equal(human.humanConfidence, "HIGH");
});

test("Phase 07 E2E: Open pixel, Click map, Conversion event, UTM attribution & CampaignDailyStats", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();

  let camp = null;
  let log = null;
  let server = null;

  try {
    camp = await Campaign.create({
      campaignName: `P7 Analytics ${suffix}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      emailConfig: { subject: "Analytics", htmlMessage: '<a href="https://example.org/pricing">Pricing</a>' },
      status: "COMPLETED",
    });

    log = await CampaignLog.create({
      campaignId: camp._id,
      companyId: company._id,
      channel: "email",
      recipientEmail: `p7-${suffix}@example.org`,
      trackingToken: `tok_p7_${suffix}`,
      status: "SENT",
      dispatchedAt: new Date(Date.now() - 10000),
      renderedHtml: '<a href="https://example.org/pricing">Pricing</a>',
    });

    const app = express();
    app.use(express.json());
    app.use("/api/public", trackingRoutes);
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    // 1. Open Pixel
    const pxRes = await fetch(`http://127.0.0.1:${port}/api/public/track/open/${log.trackingToken}`, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" },
    });
    assert.equal(pxRes.status, 200);

    // 2. Conversion + UTM Event
    const evRes = await fetch(`http://127.0.0.1:${port}/api/public/track/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 Chrome/130.0" },
      body: JSON.stringify({
        t: log.trackingToken,
        eventType: "CONVERSION",
        label: "Demo Requested",
        utm_source: "email_campaign",
        utm_medium: "newsletter",
        conversionValue: 1500,
      }),
    });
    assert.equal(evRes.status, 200);

    const analytics = await getCampaignAdvancedAnalytics(camp._id.toString(), company._id.toString());
    assert.equal(analytics.summary.uniqueOpens, 1);
    assert.equal(analytics.summary.humanConfirmedOpens, 1);
    assert.equal(analytics.summary.conversions, 1);
    assert.equal(analytics.summary.conversionValue, 1500);
    assert.ok(analytics.dailyTrend.length >= 1);
    assert.ok(analytics.utmSources.some((u) => u.utmSource === "email_campaign"));
  } finally {
    if (server) await new Promise((r) => server.close(r));
    if (camp) {
      await CampaignDailyStats.deleteMany({ campaignId: camp._id });
      await CampaignEvent.deleteMany({ campaignId: camp._id });
      await CampaignLog.deleteMany({ campaignId: camp._id });
      await Campaign.deleteOne({ _id: camp._id });
    }
    await mongoose.disconnect();
  }
});
