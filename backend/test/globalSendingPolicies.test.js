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
const ContactDailyFrequency = require("../src/models/ContactDailyFrequency");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const WorkflowExecution = require("../src/models/WorkflowExecution");
const DeliveryAttempt = require("../src/models/DeliveryAttempt");
const AuditLog = require("../src/models/AuditLog");
const RefreshToken = require("../src/models/RefreshToken");
const {
  resolveEffectiveCampaignPolicy,
  claimDailyFrequencySlot,
} = require("../src/services/sendingPolicyService");
const { processRecurringCampaigns, executeSingleBatch } = require("../src/cron/campaignWorker");
const { advanceExecution } = require("../src/services/automationEngineService");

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
          Origin: baseUrl,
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

async function createTenantFixtures(prefix) {
  const suffix = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({
    name: `PolicyCo ${suffix}`,
    status: "ACTIVE",
    defaultTimezone: "Asia/Kolkata",
  });
  const passwordHash = await bcrypt.hash("PolicyPass123!", 10);
  const owner = await User.create({
    name: `Owner ${suffix}`,
    email: `owner_${suffix}@test.gitakshmi.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });
  const agent = await User.create({
    name: `Agent ${suffix}`,
    email: `agent_${suffix}@test.gitakshmi.local`,
    phone: `+9197${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash,
    role: "AGENT",
    companyId: company._id,
    status: "ACTIVE",
  });

  return {
    company,
    owner,
    agent,
    password: "PolicyPass123!",
    async cleanup() {
      await Promise.all([
        ContactDailyFrequency.deleteMany({ companyId: company._id }),
        DeliveryAttempt.deleteMany({ companyId: company._id }),
        CampaignLog.deleteMany({ companyId: company._id }),
        CampaignBatch.deleteMany({ companyId: company._id }),
        CampaignVersion.deleteMany({ companyId: company._id }),
        Campaign.deleteMany({ companyId: company._id }),
        WorkflowExecution.deleteMany({ companyId: company._id }),
        AutomationWorkflow.deleteMany({ companyId: company._id }),
        Contact.deleteMany({ companyId: company._id }),
        AuditLog.deleteMany({ companyId: company._id }),
        RefreshToken.deleteMany({ userId: { $in: [owner._id, agent._id] } }),
        User.deleteMany({ companyId: company._id }),
        Company.deleteOne({ _id: company._id }),
      ]);
    },
  };
}

test("Global Sending Policies: 5,000-contact per-contact cap, concurrent overlap, timezone reset, non-weakening overrides, recurring, automation & RBAC", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tenant = await createTenantFixtures("gsp");

  try {
    // 1. Login Owner & Agent
    const ownerLogin = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: tenant.owner.email,
      password: tenant.password,
    });
    assert.equal(ownerLogin.status, 200);
    const ownerToken = ownerLogin.json.data.accessToken;

    const agentLogin = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: tenant.agent.email,
      password: tenant.password,
    });
    assert.equal(agentLogin.status, 200);
    const agentToken = agentLogin.json.data.accessToken;

    // 2. RBAC verification on /settings/sending-policies
    const agentRead = await requestJson(baseUrl, "GET", "/api/v1/settings/sending-policies", agentToken);
    assert.equal(agentRead.status, 200);
    assert.equal(agentRead.json.data.canEdit, false);

    const agentWrite = await requestJson(baseUrl, "PUT", "/api/v1/settings/sending-policies", agentToken, {
      maxEmailsPerContactPerDay: 5,
      defaultTimezone: "Asia/Kolkata",
    });
    assert.equal(agentWrite.status, 403, "Agents must not be able to modify workspace sending policies");

    const ownerRead = await requestJson(baseUrl, "GET", "/api/v1/settings/sending-policies", ownerToken);
    assert.equal(ownerRead.status, 200);
    assert.equal(ownerRead.json.data.canEdit, true);

    // 3. Backward compatibility: legacy company without saved sendingPolicies preserves campaign settings
    const legacyResolution = resolveEffectiveCampaignPolicy(
      { defaultTimezone: "Asia/Kolkata" },
      { frequencyCap: { maxPerDay: 3 }, quietHours: { enabled: true, startHour: 22, endHour: 6 }, requireApproval: false }
    );
    assert.equal(legacyResolution.effective.maxEmailsPerContactPerDay, 3);
    assert.equal(legacyResolution.effective.quietHours.enabled, true);
    assert.equal(legacyResolution.effective.requireManagerApproval, false);

    // 4. Owner sets strict workspace policy: cap = 1/day, approval mandatory, quiet hours mandatory
    const ownerUpdate = await requestJson(baseUrl, "PUT", "/api/v1/settings/sending-policies", ownerToken, {
      maxEmailsPerContactPerDay: 1,
      defaultTimezone: "Asia/Kolkata",
      defaultTimezoneMode: "CAMPAIGN_TZ",
      quietHours: { enabled: true, startHour: 21, endHour: 8 },
      requireManagerApproval: true,
      providerMaxEmailsPerMinute: 120,
      allowCampaignFrequencyOverride: true,
      allowCampaignQuietHoursOverride: true,
      allowCampaignTimezoneOverride: true,
      allowCampaignApprovalOverride: true,
    });
    assert.equal(ownerUpdate.status, 200);
    assert.equal(ownerUpdate.json.data.policy.maxEmailsPerContactPerDay, 1);
    assert.equal(ownerUpdate.json.data.policy.requireManagerApproval, true);

    // 5. Campaign creation must inherit mandatory approval & cap (non-weakening overrides)
    const createAttempt = await requestJson(baseUrl, "POST", "/api/v1/campaigns/create", ownerToken, {
      campaignName: "Attempted Bypass Campaign",
      channel: "email",
      audienceFilter: {
        source: "MANUAL",
        manualList: [{ name: "Alice", email: "alice.gsp@example.com" }],
      },
      emailConfig: {
        subject: "Policy Check",
        htmlMessage: "<p>Hello {{name}} <a href='https://gitakshmi.com'>Click</a> unsubscribe</p>",
      },
      frequencyCap: { maxPerDay: 5 }, // attempts to loosen global cap=1
      quietHours: { enabled: false, startHour: 21, endHour: 8 }, // attempts to disable mandatory quiet hours
      requireApproval: false, // attempts to bypass mandatory approval
    });
    assert.equal(createAttempt.status, 201);
    const createdCamp = createAttempt.json.data.campaign;
    assert.equal(createdCamp.frequencyCap.maxPerDay, 1, "Campaign override cannot loosen workspace cap=1");
    assert.equal(createdCamp.quietHours.enabled, true, "Campaign override cannot disable mandatory quiet hours");
    assert.equal(createdCamp.approval.required, true, "Campaign cannot bypass mandatory manager approval");
    assert.equal(createdCamp.status, "PENDING_APPROVAL");

    // 6. Tightening allowed: global cap = 2, campaign override cap = 1 -> effective 1
    const refreshedCo = await Company.findById(tenant.company._id).lean();
    refreshedCo.sendingPolicies.maxEmailsPerContactPerDay = 2;
    const tightened = resolveEffectiveCampaignPolicy(refreshedCo, { frequencyCap: { maxPerDay: 1 } });
    assert.equal(tightened.effective.maxEmailsPerContactPerDay, 1);

    // 7. 5,000 eligible contacts with cap = 1 (individual per-contact enforcement, NEVER total campaign cap!)
    const refDay = new Date("2026-12-10T10:00:00Z"); // 15:30 IST (day = 2026-12-10)
    const bulkEmails = Array.from({ length: 5000 }, (_, i) => `contact_${i}@gsp5k.example.com`);
    // Concurrent slot claims in chunks of 250 across 5,000 distinct contacts -> ALL 5,000 must succeed!
    let pass5k = 0;
    for (let offset = 0; offset < bulkEmails.length; offset += 500) {
      const slice = bulkEmails.slice(offset, offset + 500);
      const resSlice = await Promise.all(
        slice.map((email) =>
          claimDailyFrequencySlot({
            companyId: tenant.company._id,
            email,
            maxPerDay: 1,
            timeZone: "Asia/Kolkata",
            refDate: refDay,
          })
        )
      );
      pass5k += resSlice.filter((r) => r.allowed).length;
    }
    assert.equal(pass5k, 5000, "All 5,000 distinct contacts must receive 1 email each when cap = 1");

    // Second campaign targeting overlapping 5,000 contacts on the same day with cap = 1 -> ALL 5,000 must be capped!
    let secondCampPass = 0;
    for (let offset = 0; offset < bulkEmails.length; offset += 500) {
      const slice = bulkEmails.slice(offset, offset + 500);
      const resSlice = await Promise.all(
        slice.map((email) =>
          claimDailyFrequencySlot({
            companyId: tenant.company._id,
            email,
            maxPerDay: 1,
            timeZone: "Asia/Kolkata",
            refDate: refDay,
          })
        )
      );
      secondCampPass += resSlice.filter((r) => r.allowed).length;
    }
    assert.equal(secondCampPass, 0, "Overlapping campaign on same day must block all 5,000 already at cap = 1");

    // 8. Concurrent overlapping race + cap = 2
    const raceEmail = "concurrent.overlap@gsp.example.com";
    const raceResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        claimDailyFrequencySlot({
          companyId: tenant.company._id,
          email: raceEmail,
          maxPerDay: 2,
          timeZone: "Asia/Kolkata",
          refDate: refDay,
        })
      )
    );
    const raceAllowedCount = raceResults.filter((r) => r.allowed).length;
    assert.equal(raceAllowedCount, 2, "10 concurrent claims with cap = 2 must allow exactly 2 sends");

    // 9. Daily timezone midnight reset in Asia/Kolkata (UTC+05:30 => 18:30 UTC is midnight IST)
    const beforeMidnightIst = new Date("2026-12-10T18:29:00Z"); // 2026-12-10 23:59 IST -> key 2026-12-10
    const afterMidnightIst = new Date("2026-12-10T18:31:00Z"); // 2026-12-11 00:01 IST -> key 2026-12-11
    const resetEmail = "midnight.reset@gsp.example.com";
    const claimBefore = await claimDailyFrequencySlot({
      companyId: tenant.company._id,
      email: resetEmail,
      maxPerDay: 1,
      timeZone: "Asia/Kolkata",
      refDate: beforeMidnightIst,
    });
    assert.equal(claimBefore.allowed, true);
    assert.equal(claimBefore.dateKey, "2026-12-10");

    const blockedSameDay = await claimDailyFrequencySlot({
      companyId: tenant.company._id,
      email: resetEmail,
      maxPerDay: 1,
      timeZone: "Asia/Kolkata",
      refDate: beforeMidnightIst,
    });
    assert.equal(blockedSameDay.allowed, false);

    const allowedNextDay = await claimDailyFrequencySlot({
      companyId: tenant.company._id,
      email: resetEmail,
      maxPerDay: 1,
      timeZone: "Asia/Kolkata",
      refDate: afterMidnightIst,
    });
    assert.equal(allowedNextDay.allowed, true);
    assert.equal(allowedNextDay.dateKey, "2026-12-11");

    // 10. Worker end-to-end: quiet hours disabled so executeSingleBatch runs immediately; verify cap=1 logs SKIPPED
    await Company.updateOne(
      { _id: tenant.company._id },
      {
        $set: {
          "sendingPolicies.quietHours.enabled": false,
          "sendingPolicies.maxEmailsPerContactPerDay": 1,
          "sendingPolicies.requireManagerApproval": false,
          "sendingPolicies.providerMaxEmailsPerMinute": 0,
        },
      }
    );

    const wEmail = "worker.cap@gsp.example.com";
    const wCampA = await Campaign.create({
      campaignName: "Worker Overlap A",
      companyId: tenant.company._id,
      createdBy: tenant.owner._id,
      channel: "email",
      emailConfig: { subject: "Offer A", htmlMessage: "<p>A</p>" },
      metrics: { totalRecipients: 1 },
      status: "PROCESSING",
    });
    const wBatchA = await CampaignBatch.create({
      campaignId: wCampA._id,
      companyId: tenant.company._id,
      batchNumber: 1,
      recipients: [{ name: "WorkerCap", email: wEmail }],
      status: "PROCESSING",
    });
    await executeSingleBatch(wBatchA);
    const updatedA = await Campaign.findById(wCampA._id).lean();
    assert.equal(updatedA.metrics.successCount, 1);
    assert.equal(updatedA.metrics.skippedCount, 0);

    // Overlapping second campaign for same contact today -> skipped & documented!
    const wCampB = await Campaign.create({
      campaignName: "Worker Overlap B",
      companyId: tenant.company._id,
      createdBy: tenant.owner._id,
      channel: "email",
      emailConfig: { subject: "Offer B", htmlMessage: "<p>B</p>" },
      metrics: { totalRecipients: 1 },
      status: "PROCESSING",
    });
    const wBatchB = await CampaignBatch.create({
      campaignId: wCampB._id,
      companyId: tenant.company._id,
      batchNumber: 1,
      recipients: [{ name: "WorkerCap", email: wEmail }],
      status: "PROCESSING",
    });
    await executeSingleBatch(wBatchB);
    const updatedB = await Campaign.findById(wCampB._id).lean();
    assert.equal(updatedB.metrics.successCount, 0);
    assert.equal(updatedB.metrics.skippedCount, 1);
    assert.equal(updatedB.status, "COMPLETED");
    const skipLog = await CampaignLog.findOne({ campaignId: wCampB._id, recipientEmail: wEmail }).lean();
    assert.equal(skipLog.status, "SKIPPED");
    assert.equal(skipLog.deliveryState, "FREQUENCY_CAPPED");

    // 11. Recurring campaign spawn inherits current workspace cap=1
    const masterRec = await Campaign.create({
      campaignName: "Recurring Master Policy Check",
      companyId: tenant.company._id,
      createdBy: tenant.owner._id,
      channel: "email",
      audienceFilter: { source: "MANUAL", manualList: [{ name: "WorkerCap", email: wEmail }] },
      emailConfig: { subject: "Recurring Subject", htmlMessage: "<p>Recurring</p>" },
      frequencyCap: { maxPerDay: 0 }, // created before policy was tightened
      recurrence: {
        frequency: "DAILY",
        intervalDays: 1,
        nextRunAt: new Date(Date.now() - 60000),
        paused: false,
      },
      status: "COMPLETED",
    });
    await processRecurringCampaigns(new Date());
    const childRec = await Campaign.findOne({ "recurrence.parentCampaignId": masterRec._id }).lean();
    assert.ok(childRec, "Recurring child occurrence should be created");
    assert.equal(childRec.frequencyCap.maxPerDay, 1, "Recurring child must inherit updated workspace cap=1");

    // 12. Automation SEND_EMAIL enforces workspace cap=1 (skips wEmail which already consumed today's slot)
    const autoContact = await Contact.create({
      companyId: tenant.company._id,
      createdBy: tenant.owner._id,
      name: "Auto Cap Contact",
      email: wEmail,
      phone: "+919800001234",
      isSubscribed: true,
    });
    const autoWf = await AutomationWorkflow.create({
      companyId: tenant.company._id,
      createdBy: tenant.owner._id,
      name: "Auto Cap Test WF",
      trigger: { type: "CONTACT_CREATED", config: {} },
      nodes: [
        { id: "n1", type: "SEND_EMAIL", label: "Auto Send", config: { subject: "Auto", htmlMessage: "<p>Hi</p>" }, nextId: "n2" },
        { id: "n2", type: "EXIT", label: "Done", config: {}, nextId: null },
      ],
      status: "PUBLISHED",
    });
    const autoExec = await WorkflowExecution.create({
      companyId: tenant.company._id,
      workflowId: autoWf._id,
      workflowVersion: 1,
      contactId: autoContact._id,
      currentNodeId: "n1",
      status: "ACTIVE",
      nextRunAt: new Date(),
    });
    await advanceExecution(autoExec);
    const updatedExec = await WorkflowExecution.findById(autoExec._id).lean();
    assert.equal(updatedExec.status, "COMPLETED");
    assert.ok(
      updatedExec.history.some((h) => String(h.outcome || "").includes("daily frequency cap")),
      "Automation SEND_EMAIL must skip when contact reached daily frequency cap"
    );
  } finally {
    await tenant.cleanup();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
});
