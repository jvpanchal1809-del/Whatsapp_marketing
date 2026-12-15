const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const CampaignLog = require("../src/models/CampaignLog");
const CampaignVersion = require("../src/models/CampaignVersion");
const ReplyThread = require("../src/models/ReplyThread");
const FormDefinition = require("../src/models/FormDefinition");
const FormSubmission = require("../src/models/FormSubmission");
const RefreshToken = require("../src/models/RefreshToken");
const { processDueFollowUps } = require("../src/cron/campaignWorker");
const { evaluateFollowUpCohort } = require("../src/services/campaignFollowUpService");

function requestJson(baseUrl, method, urlPath, token, body = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        agent: false,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "X-Requested-With": "XMLHttpRequest",
          Origin: baseUrl,
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode, text: data });
          }
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test("4-Layer Behavioral Campaign Follow-Up Engine: Cumulative Cohorts, Stop Guards, Channel Fallback, Cooldown & Atomic Worker", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = `fu_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({
    name: `FollowUp Co ${suffix}`,
    status: "ACTIVE",
    sendingPolicies: { maxEmailsPerContactPerDay: 3 },
  });
  const password = "FollowUpPass123!";
  const owner = await User.create({
    name: "Owner FU",
    email: `fu_${suffix}@test.gitakshmi.local`,
    phone: "+919800010001",
    passwordHash: await bcrypt.hash(password, 10),
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });

  try {
    const loginRes = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: owner.email,
      password,
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.data.accessToken;

    const contacts = await Contact.insertMany([
      { companyId: company._id, createdBy: owner._id, name: "Alice Unopened", email: `alice_${suffix}@example.com`, phone: "+919800000001", consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Bob Opened", email: `bob_${suffix}@example.com`, phone: "+919800000002", consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Carol Clicked", email: `carol_${suffix}@example.com`, phone: "+919800000003", consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Dave Replied", email: `dave_${suffix}@example.com`, phone: "+919800000004", consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Eve Bounced", email: `eve_${suffix}@example.com`, phone: "+919800000005", consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Frank Converted", email: `frank_${suffix}@example.com`, phone: "+919800000006", consentStatus: "OPTED_IN" },
    ]);
    const [alice, bob, carol, dave, eve, frank] = contacts;

    const threeDaysAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);
    const parent = await Campaign.create({
      campaignName: "Parent Product Launch",
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      emailConfig: { subject: "Launch Offer", htmlMessage: "<p>Hi {{name}}</p>" },
      metrics: { totalRecipients: 6, processedCount: 6, successCount: 5, failedCount: 1, openCount: 3, clickCount: 2, progress: 100 },
      status: "COMPLETED",
      startedAt: threeDaysAgo,
      completedAt: threeDaysAgo,
    });

    await CampaignLog.insertMany([
      { campaignId: parent._id, companyId: company._id, recipientId: alice._id, channel: "email", recipientEmail: alice.email, recipientName: alice.name, status: "SENT", deliveryState: "SMTP_ACCEPTED", openCount: 0, clickCount: 0, dispatchedAt: threeDaysAgo },
      { campaignId: parent._id, companyId: company._id, recipientId: bob._id, channel: "email", recipientEmail: bob.email, recipientName: bob.name, status: "OPENED", deliveryState: "SMTP_ACCEPTED", openCount: 1, clickCount: 0, dispatchedAt: threeDaysAgo },
      { campaignId: parent._id, companyId: company._id, recipientId: carol._id, channel: "email", recipientEmail: carol.email, recipientName: carol.name, status: "CLICKED", deliveryState: "SMTP_ACCEPTED", openCount: 2, clickCount: 1, dispatchedAt: threeDaysAgo },
      { campaignId: parent._id, companyId: company._id, recipientId: dave._id, channel: "email", recipientEmail: dave.email, recipientName: dave.name, status: "CLICKED", deliveryState: "SMTP_ACCEPTED", openCount: 2, clickCount: 1, dispatchedAt: threeDaysAgo },
      { campaignId: parent._id, companyId: company._id, recipientId: eve._id, channel: "email", recipientEmail: eve.email, recipientPhone: eve.phone, recipientName: eve.name, status: "FAILED", deliveryState: "BOUNCED", openCount: 0, clickCount: 0, dispatchedAt: threeDaysAgo },
      { campaignId: parent._id, companyId: company._id, recipientId: frank._id, channel: "email", recipientEmail: frank.email, recipientName: frank.name, status: "SENT", deliveryState: "SMTP_ACCEPTED", openCount: 0, clickCount: 0, dispatchedAt: threeDaysAgo },
    ]);

    // Dave replied -> stopped by ReplyThread guard!
    await ReplyThread.create({
      companyId: company._id,
      contactId: dave._id,
      campaignId: parent._id,
      fromEmail: dave.email,
      subject: "Re: Launch Offer",
      lastMessageAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });

    // Frank submitted a conversion form -> stopped by FormSubmission guard!
    const form = await FormDefinition.create({ companyId: company._id, createdBy: owner._id, name: "FU Form", slug: `fu-${suffix}` });
    await FormSubmission.create({
      companyId: company._id,
      formId: form._id,
      campaignId: parent._id,
      contactId: frank._id,
      data: { email: frank.email },
      submittedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });

    // 1. Inspect Follow-Ups API cohort classification
    const infoRes = await requestJson(baseUrl, "GET", `/api/v1/campaigns/${parent._id}/follow-ups`, token);
    assert.equal(infoRes.status, 200);
    const { cohortCounts, cohortDetails } = infoRes.json.data;
    assert.equal(cohortCounts.UNOPENED, 1, "Only Alice should remain in UNOPENED (Frank stopped by conversion)");
    assert.equal(cohortCounts.OPENED_NO_CLICK, 1, "Only Bob should match OPENED_NO_CLICK");
    assert.equal(cohortCounts.CLICKED_NO_REPLY, 1, "Only Carol should match CLICKED_NO_REPLY (Dave stopped by reply)");
    assert.equal(cohortCounts.BOUNCED_FALLBACK_WA, 1, "Only Eve should match BOUNCED_FALLBACK_WA");
    assert.equal(cohortDetails.UNOPENED.skipped.converted, 1);
    assert.equal(cohortDetails.CLICKED_NO_REPLY.skipped.replied, 1);

    // 2. Apply 4-Layer Smart Follow-Up Preset via API
    const presetRes = await requestJson(baseUrl, "POST", `/api/v1/campaigns/${parent._id}/follow-ups`, token, {
      action: "APPLY_4LAYER_PRESET",
    });
    assert.equal(presetRes.status, 201);
    assert.equal(presetRes.json.data.followUpSequence.length, 4);

    // Cancel Layer 4 before execution test
    const cancelRes = await requestJson(baseUrl, "PATCH", `/api/v1/campaigns/${parent._id}/follow-ups/4/cancel`, token);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.data.step.status, "CANCELLED");

    // 3. Layer 1 became immediately due (parent completed 72h ago, delayHours = 48h -> trigger = 24h ago!). Run 2 concurrent worker ticks!
    const [tick1, tick2] = await Promise.all([processDueFollowUps(new Date()), processDueFollowUps(new Date())]);
    assert.equal(tick1 + tick2, 1, "Exactly one Wave 1 campaign must spawn under concurrent cron ticks");

    const wave1 = await Campaign.findOne({ parentCampaignId: parent._id, followUpStepIndex: 1 }).lean();
    assert.ok(wave1);
    assert.equal(wave1.followUpCohort, "UNOPENED");
    assert.equal(wave1.metrics.totalRecipients, 1);
    assert.equal(wave1.frequencyCap.maxPerDay, 3, "Follow-up child campaign must inherit Global Sending Policy cap");

    // 4. Cooldown Guard: Alice was touched on wave1? Once dispatched now, Alice cannot be pinged again immediately if minGapHoursFromLastTouch=24
    await CampaignLog.create({
      campaignId: wave1._id,
      companyId: company._id,
      recipientId: alice._id,
      channel: "email",
      recipientEmail: alice.email,
      recipientName: alice.name,
      status: "OPENED", // Alice OPENED in Wave 1!
      deliveryState: "SMTP_ACCEPTED",
      openCount: 1,
      dispatchedAt: new Date(),
    });

    // Cumulative Cohort Check: Since Alice opened Wave 1, she must NEVER be misclassified as UNOPENED again!
    const refreshedParent = await Campaign.findById(parent._id).lean();
    const cumulativeUnopened = await evaluateFollowUpCohort(refreshedParent, {
      conditionCohort: "UNOPENED",
      evaluateAcrossAllPriorWaves: true,
      minGapHoursFromLastTouch: 0,
      channel: "email",
    });
    assert.equal(cumulativeUnopened.eligibleRecipients.length, 0, "Alice opened Wave 1 so cumulative UNOPENED must be 0");

    // Cooldown Check on Bob if parent was touched just 1h ago
    const recentParent = await Campaign.create({
      campaignName: "Cooldown Test",
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      status: "COMPLETED",
      startedAt: new Date(Date.now() - 3600_000),
      completedAt: new Date(Date.now() - 3600_000),
    });
    await CampaignLog.create({
      campaignId: recentParent._id,
      companyId: company._id,
      recipientId: bob._id,
      channel: "email",
      recipientEmail: bob.email,
      status: "SENT",
      dispatchedAt: new Date(Date.now() - 3600_000),
    });
    const cooldownEval = await evaluateFollowUpCohort(recentParent, {
      conditionCohort: "UNOPENED",
      minGapHoursFromLastTouch: 24,
      channel: "email",
    });
    assert.equal(cooldownEval.eligibleRecipients.length, 0);
    assert.equal(cooldownEval.skippedBreakdown.cooldownOrCap, 1);

    // 5. Launch on-demand Layer 4 WhatsApp channel fallback wave for Eve
    const waWaveRes = await requestJson(baseUrl, "POST", `/api/v1/campaigns/${parent._id}/follow-ups`, token, {
      name: "Manual WA Bounce Recovery",
      conditionCohort: "BOUNCED_FALLBACK_WA",
      channel: "whatsapp",
      htmlMessage: "Hi {{name}}, recovery via WhatsApp",
      minGapHoursFromLastTouch: 0,
      launchNow: true,
    });
    assert.equal(waWaveRes.status, 201);
    assert.equal(waWaveRes.json.data.childCampaign.channel, "whatsapp");
    assert.equal(waWaveRes.json.data.childCampaign.metrics.totalRecipients, 1);
  } finally {
    await Promise.all([
      FormSubmission.deleteMany({ companyId: company._id }),
      FormDefinition.deleteMany({ companyId: company._id }),
      ReplyThread.deleteMany({ companyId: company._id }),
      CampaignLog.deleteMany({ companyId: company._id }),
      CampaignBatch.deleteMany({ companyId: company._id }),
      CampaignVersion.deleteMany({ companyId: company._id }),
      Campaign.deleteMany({ companyId: company._id }),
      Contact.deleteMany({ companyId: company._id }),
      RefreshToken.deleteMany({ userId: owner._id }),
      User.deleteMany({ companyId: company._id }),
      Company.deleteOne({ _id: company._id }),
    ]);
    await new Promise((r) => server.close(r));
    await mongoose.disconnect();
  }
});
