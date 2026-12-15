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
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignLog = require("../src/models/CampaignLog");
const BounceEvent = require("../src/models/BounceEvent");
const SuppressionList = require("../src/models/SuppressionList");
const SubscriptionPreference = require("../src/models/SubscriptionPreference");
const trackingRoutes = require("../src/routes/trackingRoutes");
const { recordBounceAndEnforceSafety } = require("../src/services/deliverabilityService");
const { getDeliverabilityOverview } = require("../src/controllers/deliverabilityController");

test("Phase 06 E2E: hard bounce suppresses contact, auto-pauses campaign on threshold breach, and manages subscription preferences", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();
  const bounceEmail = `p6-bounce-${suffix}@example.org`;

  let camp = null;
  let log = null;
  let contact = null;
  let server = null;

  try {
    contact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "Bounce User",
      email: bounceEmail,
      consentStatus: "OPTED_IN",
    });

    camp = await Campaign.create({
      campaignName: `P6 Safety Pause ${suffix}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      emailConfig: { subject: "Safety Test", htmlMessage: "<p>Hello</p>" },
      metrics: { totalRecipients: 10, processedCount: 10, successCount: 10, bouncedCount: 0 },
      status: "PROCESSING",
    });

    log = await CampaignLog.create({
      campaignId: camp._id,
      companyId: company._id,
      channel: "email",
      recipientEmail: bounceEmail,
      trackingToken: `tok_p6_${suffix}`,
      status: "SENT",
      deliveryState: "SMTP_ACCEPTED",
    });

    // Trigger 1 hard bounce on a 10-processed campaign -> 10% bounce rate hits threshold & auto-pauses
    const bRes = await recordBounceAndEnforceSafety(company._id, {
      campaignId: camp._id,
      logId: log._id,
      email: bounceEmail,
      bounceType: "HARD",
      diagnosticCode: "550 5.1.1 Mailbox unavailable",
      source: "test_dsn",
    });
    assert.equal(bRes.recorded, true);
    assert.equal(bRes.autoPaused, true);

    const updatedCamp = await Campaign.findById(camp._id).lean();
    assert.equal(updatedCamp.status, "PAUSED");

    const supp = await SuppressionList.findOne({ companyId: company._id, email: bounceEmail }).lean();
    assert.equal(supp.reason, "HARD_BOUNCE");

    const updatedContact = await Contact.findById(contact._id).lean();
    assert.equal(updatedContact.consentStatus, "OPTED_OUT");

    // Verify public Preference Center updates topics & global opt-out cleanly
    const app = express();
    app.use(express.json());
    app.use("/api/public", trackingRoutes);
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    const getPref = await fetch(`http://127.0.0.1:${port}/api/public/preferences/${log.trackingToken}`);
    assert.equal(getPref.status, 200);

    const postPref = await fetch(`http://127.0.0.1:${port}/api/public/preferences/${log.trackingToken}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topics: ["Product Updates"], globalOptOut: true }),
    });
    assert.equal(postPref.status, 200);

    let ov = null;
    await getDeliverabilityOverview({ companyId: company._id }, { json: (p) => { ov = p; } });
    assert.ok(ov.data.metrics.hardBounces >= 1);
  } finally {
    if (server) await new Promise((r) => server.close(r));
    if (contact) await Contact.deleteOne({ _id: contact._id });
    if (log) await CampaignLog.deleteOne({ _id: log._id });
    if (camp) await Campaign.deleteOne({ _id: camp._id });
    await BounceEvent.deleteMany({ companyId: company._id, email: bounceEmail });
    await SuppressionList.deleteMany({ companyId: company._id, email: bounceEmail });
    await SubscriptionPreference.deleteMany({ companyId: company._id, email: bounceEmail });
    await mongoose.disconnect();
  }
});
