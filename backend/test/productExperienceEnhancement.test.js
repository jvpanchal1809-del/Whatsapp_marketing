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
const CampaignLog = require("../src/models/CampaignLog");
const ReplyThread = require("../src/models/ReplyThread");
const ReplyMessage = require("../src/models/ReplyMessage");
const ABTest = require("../src/models/ABTest");
const Lead = require("../src/models/Lead");
const RefreshToken = require("../src/models/RefreshToken");

async function makeTempTenant(prefix) {
  const suffix = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({ name: `Test ${suffix}`, status: "ACTIVE", defaultTimezone: "Asia/Kolkata" });
  const passwordHash = await bcrypt.hash("TestPass123!", 10);
  const email = `${suffix}@test.gitakshmi.local`;
  const user = await User.create({
    name: `Owner ${suffix}`,
    email,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });
  return {
    company,
    user,
    email,
    async cleanup() {
      await Promise.all([
        Lead.deleteMany({ companyId: company._id }),
        ReplyMessage.deleteMany({ companyId: company._id }),
        ReplyThread.deleteMany({ companyId: company._id }),
        ABTest.deleteMany({ companyId: company._id }),
        CampaignLog.deleteMany({ companyId: company._id }),
        Campaign.deleteMany({ companyId: company._id }),
        Contact.deleteMany({ companyId: company._id }),
        RefreshToken.deleteMany({ userId: user._id }),
        User.deleteMany({ companyId: company._id }),
        Company.deleteOne({ _id: company._id }),
      ]);
    },
  };
}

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
        res.on("data", (chunk) => {
          data += chunk;
        });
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

test("PRODUCT UX ENHANCEMENTS: Dashboard Command Center, Historical SMTP Reconciliation, A/B Draft Launch, Inbox CRM Sync & AI Status", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let tenant = null;

  try {
    tenant = await makeTempTenant("ux");
    const loginRes = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: tenant.email,
      password: "TestPass123!",
    });
    assert.equal(loginRes.status, 200);
    tenant.token = loginRes.json.data.accessToken;
    assert.ok(tenant.token);
    const [c1, c2] = await Contact.create([
      { companyId: tenant.company._id, createdBy: tenant.user._id, name: "Alice One", email: `alice_${Date.now()}@example.com`, phone: "+919800000101", consentStatus: "OPTED_IN" },
      { companyId: tenant.company._id, createdBy: tenant.user._id, name: "Bob Two", email: `bob_${Date.now()}@example.com`, phone: "+919800000102", consentStatus: "OPTED_IN" },
    ]);

    const camp = await Campaign.create({
      campaignName: "Legacy Metrics Verification",
      companyId: tenant.company._id,
      createdBy: tenant.user._id,
      channel: "email",
      status: "COMPLETED",
    });

    // Historical logs: 1 with real non-mock Message-ID, 1 with dev-mock-id, 1 v2 SMTP_ACCEPTED
    await CampaignLog.create([
      {
        campaignId: camp._id,
        companyId: tenant.company._id,
        contactId: c1._id,
        recipientEmail: c1.email,
        channel: "email",
        status: "SENT",
        deliveryState: "QUEUED",
        messageId: "<real-server-id-123@notifications.gitakshmi.com>",
      },
      {
        campaignId: camp._id,
        companyId: tenant.company._id,
        contactId: c2._id,
        recipientEmail: c2.email,
        channel: "email",
        status: "SENT",
        deliveryState: "QUEUED",
        messageId: "dev-mock-id",
      },
      {
        campaignId: camp._id,
        companyId: tenant.company._id,
        contactId: c1._id,
        recipientEmail: c1.email,
        channel: "email",
        status: "OPENED",
        deliveryState: "SMTP_ACCEPTED",
        openCount: 1,
        messageId: "<v2-msg@notifications.gitakshmi.com>",
      },
    ]);

    // 1. Verify Reports historical reconciliation + charts
    const repOv = await requestJson(baseUrl, "GET", `/api/v1/reports/overview?campaignId=${camp._id}`, tenant.token);
    assert.equal(repOv.status, 200);
    assert.equal(repOv.json.data.kpis.emailsAccepted, 2, "Should count v2 SMTP_ACCEPTED + pre-v2 log with real messageId (not dev-mock-id)");
    assert.equal(repOv.json.data.kpis.legacyUnknownDeliveryState, 1, "dev-mock-id row must stay in legacyUnknownDeliveryState");

    const repCharts = await requestJson(baseUrl, "GET", "/api/v1/reports/charts", tenant.token);
    assert.equal(repCharts.status, 200);
    assert.ok(Array.isArray(repCharts.json.data.dailySeries));
    assert.ok(Array.isArray(repCharts.json.data.funnelStages));

    // 2. Dashboard Command Center structure
    const dashRes = await requestJson(baseUrl, "GET", "/api/v1/company/dashboard?days=7", tenant.token);
    assert.equal(dashRes.status, 200);
    assert.ok(dashRes.json.data.commandCenter);
    assert.ok(Array.isArray(dashRes.json.data.commandCenter.integrations));
    assert.ok(Array.isArray(dashRes.json.data.commandCenter.insights));

    // 3. A/B Test DRAFT -> Launch + duplicate launch guard
    const abCreate = await requestJson(baseUrl, "POST", "/api/v1/ab-tests", tenant.token, {
      name: "UX Upgrade Draft Test",
      variantA: { subject: "Subject A" },
      variantB: { subject: "Subject B" },
      samplePct: 50,
      variantARatioPct: 50,
      launchNow: false,
    });
    assert.equal(abCreate.status, 201);
    const abId = abCreate.json.data.test._id;
    assert.equal(abCreate.json.data.test.status, "DRAFT");

    const abLaunch = await requestJson(baseUrl, "POST", `/api/v1/ab-tests/${abId}/launch`, tenant.token, {});
    assert.equal(abLaunch.status, 200);
    assert.equal(abLaunch.json.data.test.status, "RUNNING");
    assert.ok(abLaunch.json.data.test.variantA.campaignId);
    assert.ok(abLaunch.json.data.test.variantB.campaignId);

    const abRelauch = await requestJson(baseUrl, "POST", `/api/v1/ab-tests/${abId}/launch`, tenant.token, {});
    assert.equal(abRelauch.status, 400, "Duplicate launch of running test must be rejected");

    // 4. Unified Inbox sync status + CRM lead conversion
    const thread = await ReplyThread.create({
      companyId: tenant.company._id,
      contactId: c1._id,
      campaignId: camp._id,
      fromEmail: c1.email,
      subject: "Interested in SAP AMS quote",
    });
    const syncRes = await requestJson(baseUrl, "GET", "/api/v1/email-inbox/sync-status", tenant.token);
    assert.equal(syncRes.status, 200);
    assert.equal(typeof syncRes.json.data.configured, "boolean");

    const leadRes = await requestJson(baseUrl, "POST", `/api/v1/email-inbox/threads/${thread._id}/create-crm-lead`, tenant.token, {
      stage: "QUALIFIED",
      value: 50000,
    });
    assert.equal(leadRes.status, 201);
    assert.equal(leadRes.json.data.lead.stage, "QUALIFIED");

    // 5. Gyanvi AI status endpoint
    const aiRes = await requestJson(baseUrl, "GET", "/api/v1/ai/status", tenant.token);
    assert.equal(aiRes.status, 200);
    assert.ok(aiRes.json.data.mode);

    // 6. Selected Individual Contacts audience resolution (no group required)
    const countSelRes = await requestJson(
      baseUrl,
      "GET",
      `/api/v1/campaigns/audience/count?channel=email&source=SELECTED_CONTACTS&contactIds=${c1._id}&consentRequired=true`,
      tenant.token
    );
    assert.equal(countSelRes.status, 200);
    assert.equal(countSelRes.json.data.count, 1);

    const campSelRes = await requestJson(baseUrl, "POST", "/api/v1/campaigns/create", tenant.token, {
      campaignName: "Direct Individual Contacts Run",
      channel: "email",
      audienceFilter: {
        source: "SELECTED_CONTACTS",
        contactIds: [String(c1._id)],
        consentRequired: true,
      },
      emailConfig: { subject: "Direct Select Test", htmlMessage: "<p>Hello {{name}}</p>" },
      saveAsDraft: true,
    });
    assert.equal(campSelRes.status, 201);
    assert.equal(campSelRes.json.data.campaign.metrics.totalRecipients, 1);

    const preflightSelRes = await requestJson(baseUrl, "POST", "/api/v1/campaigns/validate", tenant.token, {
      channel: "email",
      emailConfig: {
        subject: "Test with {{company}}",
        htmlMessage: "<style>@media (max-width:600px){body{margin:0}}</style><p>Hello {{name}}</p>",
      },
      audienceFilter: {
        source: "SELECTED_CONTACTS",
        contactIds: [String(c1._id)],
        consentRequired: true,
      },
    });
    assert.equal(preflightSelRes.status, 200);
    assert.equal(preflightSelRes.json.data.readyToSend, true);
    assert.equal(preflightSelRes.json.data.recipientCount, 1);
    const syntaxCheck = (preflightSelRes.json.data.checks || []).find((k) => k.key === "personalization_tags");
    assert.equal(syntaxCheck?.passed, true, "CSS @media braces must not trigger unclosed {{variable}} warning");
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    if (tenant) await tenant.cleanup();
    await mongoose.disconnect();
  }
});
