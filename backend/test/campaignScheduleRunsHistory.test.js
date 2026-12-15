const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

require("dotenv").config();
process.env.SMTP_SIMULATE_ONLY = "true";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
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

test("Multi-run 10x Campaign Schedule History, 5-Contact Bulk Attach & Run Recipients Visibility", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = `runs10_${Date.now()}`;
  const company = await Company.create({ name: `Runs10 Co ${suffix}`, status: "ACTIVE" });
  const pwHash = await bcrypt.hash("TestPass123!", 10);
  const owner = await User.create({
    name: "Schedule QA Owner",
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

    const initialContact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "Initial Recipient",
      email: `init_${suffix}@example.com`,
      phone: "+919811110001",
      consentStatus: "OPTED_IN",
      consentSource: "Manual",
    });

    // Run #1: Initial launch
    const createRes = await requestJson(baseUrl, "POST", "/api/v1/campaigns/create", token, {
      campaignName: `10x History Campaign ${suffix}`,
      channel: "email",
      emailConfig: { subject: "Wave Subject", htmlMessage: "<p>Hi {{name}}</p>" },
      audienceFilter: { source: "MANUAL", manualText: `${initialContact.email}\t${initialContact.name}` },
    });
    assert.equal(createRes.status, 201);
    const campId = createRes.json.data.campaign._id;

    // Complete Run #1
    await processPendingBatches(new Date());
    for (let i = 0; i < 15; i++) {
      const left = await CampaignBatch.countDocuments({ campaignId: campId, status: { $in: ["PENDING", "PROCESSING"] } });
      if (left === 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    // Runs #2..#10: Reschedule 9 more times alternating future schedule & immediate new contact adds
    for (let step = 2; step <= 8; step++) {
      const futureAt = new Date(Date.now() + step * 3600 * 1000).toISOString();
      const reschedRes = await requestJson(baseUrl, "PUT", `/api/v1/campaigns/${campId}/reschedule`, token, {
        scheduledAt: futureAt,
        recipientMode: "ALL",
      });
      assert.equal(reschedRes.status, 200, `Reschedule step ${step} failed: ${JSON.stringify(reschedRes.json)}`);
    }

    // Run #9: Attach 5 newly added contacts via Bulk Attach (Schedule for later)
    const fiveContacts = await Contact.create(
      [1, 2, 3, 4, 5].map((n) => ({
        companyId: company._id,
        createdBy: owner._id,
        name: `New Five #${n}`,
        email: `five_${n}_${suffix}@example.com`,
        phone: `+91998800110${n}`,
        consentStatus: "OPTED_IN",
        consentSource: "Manual",
      }))
    );

    const scheduleFiveAt = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
    const bulkAttachRes = await requestJson(baseUrl, "POST", "/api/v1/contacts/bulk-attach-campaigns", token, {
      contactIds: fiveContacts.map((c) => String(c._id)),
      campaignAttachments: [{ campaignId: campId, action: "SCHEDULE", scheduledAt: scheduleFiveAt }],
    });
    assert.equal(bulkAttachRes.status, 200);
    const attachResult = bulkAttachRes.json.data.attachedCampaignResults[0];
    assert.equal(attachResult.addedCount, 5);
    assert.equal(attachResult.status, "SCHEDULED");
    const runKey5 = attachResult.runKey;

    // Fetch Campaign Detail -> verify 9 runs history + queuedRecipients has exact 5 contacts
    const detailRes = await requestJson(baseUrl, "GET", `/api/v1/campaigns/${campId}`, token);
    assert.equal(detailRes.status, 200);
    const { scheduleRuns, queuedRecipients } = detailRes.json.data;
    assert.ok(scheduleRuns.length >= 9, `Expected >= 9 runs in scheduleRuns, got ${scheduleRuns.length}`);
    const fivePhonesInQueue = queuedRecipients
      .filter((q) => q.runKey === runKey5)
      .map((q) => q.recipientPhone);
    assert.equal(fivePhonesInQueue.length, 5);
    assert.ok(fivePhonesInQueue.includes("+919988001105"));

    // Verify exact 5 phone numbers via /runs/:runKey/recipients
    const runRecRes = await requestJson(baseUrl, "GET", `/api/v1/campaigns/${campId}/runs/${encodeURIComponent(runKey5)}/recipients`, token);
    assert.equal(runRecRes.status, 200);
    assert.equal(runRecRes.json.data.total, 5);
    assert.deepEqual(
      runRecRes.json.data.recipients.map((r) => r.phone).sort(),
      ["+919988001101", "+919988001102", "+919988001103", "+919988001104", "+919988001105"]
    );

    // Verify Contact 360 shows upcomingScheduled for one of the 5 contacts
    const c360Res = await requestJson(baseUrl, "GET", `/api/v1/contacts/${fiveContacts[0]._id}/engagement`, token);
    assert.equal(c360Res.status, 200);
    assert.ok(Array.isArray(c360Res.json.data.upcomingScheduled));
    assert.ok(c360Res.json.data.upcomingScheduled.some((u) => u.runKey === runKey5 && u.status === "SCHEDULED"));

    // Cancel future scheduled Run #9 cleanly without disturbing completed Run #1
    const cancelRunRes = await requestJson(baseUrl, "POST", `/api/v1/campaigns/${campId}/runs/${encodeURIComponent(runKey5)}/cancel`, token);
    assert.equal(cancelRunRes.status, 200);
    assert.ok(cancelRunRes.json.data.cancelledBatches >= 1);

    // Run #10: Direct Send one of those 5 contacts immediately via SEND_NOW
    const directSendRes = await requestJson(baseUrl, "POST", `/api/v1/contacts/${fiveContacts[0]._id}/attach-campaigns`, token, {
      campaignAttachments: [{ campaignId: campId, action: "SEND_NOW" }],
    });
    assert.equal(directSendRes.status, 200);
    assert.equal(directSendRes.json.data.attachedCampaignResults[0].status, "QUEUED_NOW");
    const runKey10 = directSendRes.json.data.attachedCampaignResults[0].runKey;

    await triggerScheduledCampaigns(new Date());
    await processPendingBatches(new Date());
    for (let i = 0; i < 15; i++) {
      const left = await CampaignBatch.countDocuments({ campaignId: campId, runKey: runKey10, status: { $in: ["PENDING", "PROCESSING"] } });
      if (left === 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const run10Rec = await requestJson(baseUrl, "GET", `/api/v1/campaigns/${campId}/runs/${encodeURIComponent(runKey10)}/recipients`, token);
    assert.equal(run10Rec.status, 200);
    assert.equal(run10Rec.json.data.recipients[0].phone, "+919988001101");
    assert.equal(run10Rec.json.data.recipients[0].status, "SENT");
  } finally {
    await new Promise((r) => server.close(r));
    await CampaignLog.deleteMany({ companyId: company._id });
    await CampaignBatch.deleteMany({ companyId: company._id });
    await Campaign.deleteMany({ companyId: company._id });
    await Contact.deleteMany({ companyId: company._id });
    await RefreshToken.deleteMany({ userId: owner._id });
    await User.deleteMany({ companyId: company._id });
    await Company.deleteOne({ _id: company._id });
    await mongoose.disconnect();
  }
});
