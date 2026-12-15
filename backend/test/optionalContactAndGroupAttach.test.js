const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ContactGroup = require("../src/models/ContactGroup");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const CampaignLog = require("../src/models/CampaignLog");
const RefreshToken = require("../src/models/RefreshToken");
const { triggerScheduledCampaigns, processPendingBatches } = require("../src/cron/campaignWorker");

function requestJson(baseUrl, method, urlPath, token, body = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const payload = body ? JSON.stringify(body) : null;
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
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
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

test("Optional Phone/Email validation & attaching new contact to 4 of 5 existing group campaigns", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = `optgrp_${Date.now()}`;
  const company = await Company.create({ name: `OptGrp Co ${suffix}`, status: "ACTIVE" });
  const pwHash = await bcrypt.hash("TestPass123!", 10);
  const owner = await User.create({
    name: "OptGrp Owner",
    email: `${suffix}@test.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash: pwHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
  });

  try {
    const loginRes = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: owner.email,
      password: "TestPass123!",
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.data.accessToken;

    const grp = await ContactGroup.create({
      companyId: company._id,
      name: `Enterprise Group ${suffix}`,
      createdBy: owner._id,
    });

    // 1. Reject invalid partial phone, invalid email, and missing both phone & email
    const badPhoneRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Bad Phone",
      phone: "+9112345",
      email: "",
      consentConfirmed: true,
      consentSource: "Manual entry",
    });
    assert.equal(badPhoneRes.status, 400);

    const badEmailRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Bad Email",
      phone: "+91",
      email: "invalid-email",
      consentConfirmed: true,
      consentSource: "Manual entry",
    });
    assert.equal(badEmailRes.status, 400);

    const emptyBothRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "No Contact Method",
      phone: "+91",
      email: "",
      consentConfirmed: true,
      consentSource: "Manual entry",
    });
    assert.equal(emptyBothRes.status, 400);

    // 2. Allow Phone-only contact (email blank)
    const phoneOnlyRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Phone Only User",
      phone: "+919876500111",
      email: "",
      consentConfirmed: true,
      consentSource: "Manual entry",
    });
    assert.equal(phoneOnlyRes.status, 201);
    assert.equal(phoneOnlyRes.json.data.contact.phone, "+919876500111");
    assert.equal(phoneOnlyRes.json.data.contact.email, "");

    // 3. Create 5 campaigns targeting the group (2 SCHEDULED, 2 COMPLETED, 1 DRAFT)
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const [cSchedJoin, cSchedNow, cCompNow, cCompSched, cDraftSkipped] = await Campaign.create([
      {
        companyId: company._id,
        createdBy: owner._id,
        campaignName: "Wave 1 Scheduled",
        channel: "email",
        status: "SCHEDULED",
        scheduledAt: tomorrow,
        audienceFilter: { source: "CONTACT_GROUP", groupId: String(grp._id) },
        emailConfig: { subject: "Wave 1", htmlMessage: "<p>Hi 1</p>" },
        metrics: { totalRecipients: 1 },
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        campaignName: "Wave 2 Scheduled",
        channel: "email",
        status: "SCHEDULED",
        scheduledAt: tomorrow,
        audienceFilter: { source: "CONTACT_GROUP", groupId: String(grp._id) },
        emailConfig: { subject: "Wave 2", htmlMessage: "<p>Hi 2</p>" },
        metrics: { totalRecipients: 1 },
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        campaignName: "Wave 3 Completed",
        channel: "email",
        status: "COMPLETED",
        completedAt: new Date(Date.now() - 3600000),
        audienceFilter: { source: "CONTACT_GROUP", groupId: grp.name },
        emailConfig: { subject: "Wave 3", htmlMessage: "<p>Hi 3</p>" },
        metrics: { totalRecipients: 1, successCount: 1 },
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        campaignName: "Wave 4 Completed",
        channel: "email",
        status: "COMPLETED",
        completedAt: new Date(Date.now() - 3600000),
        audienceFilter: { source: "CONTACT_GROUP", groupId: String(grp._id) },
        emailConfig: { subject: "Wave 4", htmlMessage: "<p>Hi 4</p>" },
        metrics: { totalRecipients: 1, successCount: 1 },
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        campaignName: "Wave 5 Draft Unselected",
        channel: "email",
        status: "DRAFT",
        audienceFilter: { source: "CONTACT_GROUP", groupId: String(grp._id) },
        emailConfig: { subject: "Wave 5", htmlMessage: "<p>Hi 5</p>" },
      },
    ]);

    // Existing scheduled batch on Wave 1 & Wave 2 so we ensure they stay SCHEDULED until tomorrow
    await CampaignBatch.create([
      {
        campaignId: cSchedJoin._id,
        companyId: company._id,
        batchNumber: 1,
        runKey: "r1",
        status: "SCHEDULED",
        scheduledFor: tomorrow,
        recipients: [{ name: "Old 1", email: "old1@example.com" }],
      },
      {
        campaignId: cSchedNow._id,
        companyId: company._id,
        batchNumber: 1,
        runKey: "r1",
        status: "SCHEDULED",
        scheduledFor: tomorrow,
        recipients: [{ name: "Old 2", email: "old2@example.com" }],
      },
    ]);

    // 4. Lookup group campaigns API returns all 5
    const lookupRes = await requestJson(
      baseUrl,
      "GET",
      `/api/v1/contacts/group-campaigns?group=${encodeURIComponent(String(grp._id))}`,
      token
    );
    assert.equal(lookupRes.status, 200);
    assert.equal(lookupRes.json.data.campaigns.length, 5);

    // 5. Create Email-only contact (+91 bare prefix) attaching 4 of the 5 campaigns
    const futureWave4 = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const emailOnlyRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Email Only Attached",
      phone: "+91",
      email: `emailonly_${Date.now()}@enterprise.test`,
      groupId: String(grp._id),
      consentConfirmed: true,
      consentSource: "Manual entry",
      campaignAttachments: [
        { campaignId: String(cSchedJoin._id), action: "JOIN_SCHEDULE" },
        { campaignId: String(cSchedNow._id), action: "SEND_NOW" },
        { campaignId: String(cCompNow._id), action: "SEND_NOW" },
        { campaignId: String(cCompSched._id), action: "SCHEDULE", scheduledAt: futureWave4 },
      ],
    });
    assert.equal(emailOnlyRes.status, 201);
    const createdContact = emailOnlyRes.json.data.contact;
    assert.equal(createdContact.phone, "");
    assert.equal(emailOnlyRes.json.data.attachedCampaignResults.length, 4);

    // Run worker tick now: Wave 2 SEND_NOW & Wave 3 SEND_NOW must dispatch ONLY to the new contact,
    // while Wave 1 JOIN_SCHEDULE & Wave 4 SCHEDULE stay SCHEDULED for their future timestamps!
    await triggerScheduledCampaigns(new Date());
    await processPendingBatches(new Date());
    for (let i = 0; i < 20; i++) {
      const pendingLeft = await CampaignBatch.countDocuments({
        campaignId: { $in: [cSchedNow._id, cCompNow._id] },
        status: { $in: ["PENDING", "PROCESSING"] },
      });
      if (pendingLeft === 0) break;
      await new Promise((r) => setTimeout(r, 150));
    }

    const logsWave1 = await CampaignLog.find({ campaignId: cSchedJoin._id }).lean();
    const logsWave2 = await CampaignLog.find({ campaignId: cSchedNow._id }).lean();
    const logsWave3 = await CampaignLog.find({ campaignId: cCompNow._id }).lean();
    const logsWave4 = await CampaignLog.find({ campaignId: cCompSched._id }).lean();
    const batchesWave5 = await CampaignBatch.find({ campaignId: cDraftSkipped._id }).lean();

    assert.equal(logsWave1.length, 0, "Wave 1 joined tomorrow's schedule, must not fire early");
    assert.equal(logsWave2.length, 1, "Wave 2 SEND_NOW dispatches immediately ONLY to new contact");
    assert.equal(logsWave2[0].recipientEmail, createdContact.email);
    assert.equal(logsWave3.length, 1, "Wave 3 COMPLETED+SEND_NOW dispatches immediately to new contact");
    assert.equal(logsWave4.length, 0, "Wave 4 COMPLETED+SCHEDULE waits for futureWave4");
    assert.equal(batchesWave5.length, 0, "Wave 5 unselected draft must have no batches");

    const w2OrigBatch = await CampaignBatch.findOne({ campaignId: cSchedNow._id, batchNumber: 1 }).lean();
    assert.equal(w2OrigBatch.status, "SCHEDULED", "Original Wave 2 scheduled batch stays untouched for tomorrow");

    // 4) International phone numbers (+1 US, +971 UAE) via POST /api/v1/contacts
    const usRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Alex US",
      phone: "+14155550199",
      consentConfirmed: true,
      consentSource: "Manual Add",
    });
    assert.equal(usRes.status, 201, `Expected US contact creation 201, got ${JSON.stringify(usRes.json)}`);
    assert.equal(usRes.json.data.contact.phone, "+14155550199");

    const uaeRes = await requestJson(baseUrl, "POST", "/api/v1/contacts", token, {
      name: "Omar UAE",
      phone: "+971501234567",
      email: `omar.${suffix}@example.com`,
      consentConfirmed: true,
      consentSource: "Manual Add",
    });
    assert.equal(uaeRes.status, 201, `Expected UAE contact creation 201, got ${JSON.stringify(uaeRes.json)}`);
    assert.equal(uaeRes.json.data.contact.phone, "+971501234567");

    // 5) Campaign Log soft-delete & permanent delete must return 200 (never 500)
    const softDelRes = await requestJson(baseUrl, "DELETE", `/api/v1/campaigns/logs/${logsWave2[0]._id}`, token);
    assert.equal(softDelRes.status, 200, `Expected soft delete 200, got ${JSON.stringify(softDelRes.json)}`);
    const softDeletedLog = await CampaignLog.findById(logsWave2[0]._id).lean();
    assert.equal(softDeletedLog.status, "DELETED");
    const updatedWave2Camp = await Campaign.findById(cSchedNow._id).lean();
    assert.equal(updatedWave2Camp.metrics?.deletedCount, 1);

    const permDelRes = await requestJson(
      baseUrl,
      "DELETE",
      `/api/v1/campaigns/logs/${logsWave3[0]._id}?permanent=true`,
      token
    );
    assert.equal(permDelRes.status, 200, `Expected permanent delete 200, got ${JSON.stringify(permDelRes.json)}`);
    const permDeletedLog = await CampaignLog.findById(logsWave3[0]._id).lean();
    assert.equal(permDeletedLog, null);
  } finally {
    await new Promise((r) => server.close(r));
    await CampaignLog.deleteMany({ companyId: company._id });
    await CampaignBatch.deleteMany({ companyId: company._id });
    await Campaign.deleteMany({ companyId: company._id });
    await ContactGroup.deleteMany({ companyId: company._id });
    await Contact.deleteMany({ companyId: company._id });
    await RefreshToken.deleteMany({ userId: owner._id });
    await User.deleteMany({ companyId: company._id });
    await Company.deleteOne({ _id: company._id });
    await mongoose.disconnect();
  }
});
