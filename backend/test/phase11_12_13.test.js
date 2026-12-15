const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.ALLOW_INTERNAL_WEBHOOKS = "true";

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ReplyThread = require("../src/models/ReplyThread");
const ReplyMessage = require("../src/models/ReplyMessage");
const WebhookSubscription = require("../src/models/WebhookSubscription");
const WebhookDelivery = require("../src/models/WebhookDelivery");
const FormDefinition = require("../src/models/FormDefinition");
const FormSubmission = require("../src/models/FormSubmission");
const LandingPage = require("../src/models/LandingPage");
const trackingRoutes = require("../src/routes/trackingRoutes");
const { recordInboundEmailReply } = require("../src/services/unifiedInboxService");
const { signWebhookPayload, verifyWebhookSignature, dispatchWebhookEvent } = require("../src/services/webhookEngineService");

test("Phase 12: HMAC webhook signature verifies fresh requests and blocks expired replay attempts", () => {
  const secret = "whsec_test_secret_123";
  const body = JSON.stringify({ event: "CONVERSION" });
  const nowSec = Math.floor(Date.now() / 1000);
  const sig = signWebhookPayload(secret, nowSec, body);

  assert.equal(verifyWebhookSignature({ secret, timestampSec: nowSec, bodyStr: body, signatureHex: sig }).valid, true);

  // Replay timestamp 20 minutes old must be rejected
  const staleTs = nowSec - 1200;
  const staleSig = signWebhookPayload(secret, staleTs, body);
  assert.equal(verifyWebhookSignature({ secret, timestampSec: staleTs, bodyStr: body, signatureHex: staleSig }).valid, false);
});

test("Phase 11, 12 & 13 E2E: Inbound Reply Inbox, Signed Webhook Delivery, and Public Form + Landing Page + Honeypot", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();

  let server = null;
  let whServer = null;
  let formDoc = null;
  let pageDoc = null;
  let subDoc = null;
  let createdContactIds = [];

  try {
    // Phase 11: Inbound email reply creates threaded inbox record
    const replyRes = await recordInboundEmailReply({
      companyId: company._id,
      fromEmail: `buyer-${suffix}@example.org`,
      subject: "Re: Enterprise Pricing",
      bodyText: "Please send the pricing deck for 500 users.",
      messageId: `<rep-${suffix}@example.org>`,
      isAutoReply: false,
    });
    assert.ok(replyRes.thread._id);
    assert.equal(replyRes.thread.status, "NEW");

    // Phase 12: Local Webhook Receiver verifying HMAC signature
    let receivedSigHeader = "";
    const whApp = express();
    whApp.use(express.json());
    whApp.post("/hook", (req, res) => {
      receivedSigHeader = req.get("x-webhook-signature") || "";
      res.status(200).json({ ok: true });
    });
    whServer = http.createServer(whApp);
    await new Promise((r) => whServer.listen(0, "127.0.0.1", r));
    const whPort = whServer.address().port;

    subDoc = await WebhookSubscription.create({
      companyId: company._id,
      name: `Hook ${suffix}`,
      targetUrl: `http://127.0.0.1:${whPort}/hook`,
      events: ["TEST_EVENT"],
    });
    const deliveries = await dispatchWebhookEvent(company._id, "TEST_EVENT", { lead: "Test" }, `ev-${suffix}`);
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].status, "DELIVERED");
    assert.ok(receivedSigHeader.startsWith("sha256="));

    // Phase 13: Form + Landing Page + Public Honeypot Protection
    formDoc = await FormDefinition.create({
      companyId: company._id,
      createdBy: owner._id,
      name: `Form ${suffix}`,
      slug: `p13-form-${suffix}`,
      title: "Request Demo",
    });
    pageDoc = await LandingPage.create({
      companyId: company._id,
      createdBy: owner._id,
      name: `Page ${suffix}`,
      slug: `p13-page-${suffix}`,
      heroHeadline: "Enterprise Automation",
      formId: formDoc._id,
    });

    const pubApp = express();
    pubApp.use(express.json());
    pubApp.use("/api/public", trackingRoutes);
    server = http.createServer(pubApp);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    // Bot honeypot attempt -> rejected with 400
    const botResp = await fetch(`http://127.0.0.1:${port}/api/public/forms/${formDoc.slug}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ _hp_trap: "bot-filled", name: "Bot", email: `bot-${suffix}@example.org` }),
    });
    assert.equal(botResp.status, 400);

    // Legitimate form submission -> 201 & creates Contact + FormSubmission
    const validEmail = `p13-lead-${suffix}@example.org`;
    const okResp = await fetch(`http://127.0.0.1:${port}/api/public/forms/${formDoc.slug}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Real Buyer", email: validEmail, utmSource: "linkedin" }),
    });
    assert.equal(okResp.status, 201);

    const createdContact = await Contact.findOne({ companyId: company._id, email: validEmail }).lean();
    assert.ok(createdContact);
    createdContactIds.push(createdContact._id);

    const pageHtml = await (await fetch(`http://127.0.0.1:${port}/api/public/pages/${pageDoc.slug}`)).text();
    assert.ok(pageHtml.includes("Enterprise Automation"));
    assert.ok(pageHtml.includes('name="viewport"'));
  } finally {
    if (server) await new Promise((r) => server.close(r));
    if (whServer) await new Promise((r) => whServer.close(r));
    if (createdContactIds.length) await Contact.deleteMany({ _id: { $in: createdContactIds } });
    if (formDoc) {
      await FormSubmission.deleteMany({ formId: formDoc._id });
      await FormDefinition.deleteOne({ _id: formDoc._id });
    }
    if (pageDoc) await LandingPage.deleteOne({ _id: pageDoc._id });
    if (subDoc) {
      await WebhookDelivery.deleteMany({ subscriptionId: subDoc._id });
      await WebhookSubscription.deleteOne({ _id: subDoc._id });
    }
    await ReplyMessage.deleteMany({ messageId: `<rep-${suffix}@example.org>` });
    await ReplyThread.deleteMany({ companyId: company._id, fromEmail: `buyer-${suffix}@example.org` });
    await mongoose.disconnect();
  }
});
