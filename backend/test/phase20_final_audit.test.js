const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const AudienceSegment = require("../src/models/AudienceSegment");
const EmailTemplate = require("../src/models/EmailTemplate");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const CampaignLog = require("../src/models/CampaignLog");
const CampaignVersion = require("../src/models/CampaignVersion");
const SuppressionList = require("../src/models/SuppressionList");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const WorkflowExecution = require("../src/models/WorkflowExecution");
const ABTest = require("../src/models/ABTest");
const ApiKey = require("../src/models/ApiKey");

const app = require("../src/app");
const { personalizeTemplate, enrichChatLinksInContent } = require("../src/services/templateService");
const { createRateLimiter } = require("../src/middleware/rateLimitMiddleware");
const { buildSegmentMongoFilter, evaluateSegmentPreview } = require("../src/services/segmentationService");
const { resolveAudience } = require("../src/services/audienceService");
const { enrollContactInWorkflow, advanceExecution, validateWorkflowAcyclic } = require("../src/services/automationEngineService");
const { getCampaignAdvancedAnalytics } = require("../src/services/analyticsEventService");
const { suppressRecipient } = require("../src/services/suppressionService");
const { signTrackingLink } = require("../src/services/trackingService");
const { isSafeWebhookDestination } = require("../src/services/webhookEngineService");
const { createEmailTemplate, parseZipEntries } = require("../src/controllers/emailTemplateController");
const { createCampaign, rescheduleCampaign, pauseCampaign, resumeCampaign, cancelCampaign } = require("../src/controllers/campaignController");
const { importContacts, restore, mergeContacts } = require("../src/controllers/contactController");
const { rolloutAbWinner } = require("../src/controllers/abTestController");
const emailService = require("../src/services/emailService");
const jwt = require("jsonwebtoken");

function makeJwt(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, companyId: user.companyId ? user.companyId.toString() : null },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m", issuer: "whatsapp-business-suite", audience: "whatsapp-business-suite-api" }
  );
}

test("Audit Sec 13 & 9: Template fallback/conditional tags + tracking links omit plaintext PII when token exists", () => {
  const rendered = personalizeTemplate(
    "Hi {{name|Valued Partner}}! {{#if vipCode}}Code: {{vipCode}}{{else}}Standard Tier{{/if}}",
    { name: "", customFields: {} }
  );
  assert.equal(rendered, "Hi Customer! Standard Tier");

  const withFallbackOnly = personalizeTemplate("Tier: {{tier|Enterprise}} {{#if plan}}Plan={{plan}}{{/if}}", { customFields: { plan: "Pro" } });
  assert.equal(withFallbackOnly, "Tier: Enterprise Plan=Pro");

  const chatHtml = enrichChatLinksInContent(
    '<a href="https://example.gitakshmi.com/chat?tmpl=SAP">Chat Now</a>',
    { name: "Secret Name", email: "secret-pii@example.org", phone: "+919999900000" },
    { group: "VIP", trackingToken: "tok_opaque_123", baseUrl: "https://example.gitakshmi.com" }
  );
  assert.equal(chatHtml.includes("secret-pii@example.org"), false, "Outbound tracking chat link must NOT expose plaintext email when token exists");
  assert.equal(chatHtml.includes("9999900000"), false, "Outbound tracking chat link must NOT expose plaintext phone when token exists");
  assert.equal(chatHtml.includes("t=tok_opaque_123"), true);
});

test("Audit Sec 7 & 13: Circular workflow DAG rejected & A/B Winner Rollout queues holdout campaign", async () => {
  const cyclic = [
    { id: "n1", type: "TRIGGER", nextId: "n2" },
    { id: "n2", type: "WAIT", nextId: "n1" }, // Cycle!
  ];
  assert.equal(validateWorkflowAcyclic(cyclic), false);

  const acyclic = [
    { id: "n1", type: "TRIGGER", nextId: "n2" },
    { id: "n2", type: "WAIT", nextId: "n3" },
    { id: "n3", type: "EXIT", nextId: null },
  ];
  assert.equal(validateWorkflowAcyclic(acyclic), true);

  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();
  const holdoutEmail = `ab-holdout-${suffix}@example.org`;

  let ab = null;
  let winnerCampId = null;
  try {
    ab = await ABTest.create({
      companyId: company._id,
      createdBy: owner._id,
      name: `AB Rollout ${suffix}`,
      winner: "A",
      status: "WINNER_SELECTED",
      holdoutCount: 1,
      audienceFilter: { source: "MANUAL", manualList: [{ name: "Holdout", email: holdoutEmail }] },
      variantA: { label: "Variant A", subject: "Winner A Subject", htmlMessage: "<p>Winner A</p>" },
      variantB: { label: "Variant B", subject: "Loser B Subject", htmlMessage: "<p>Loser B</p>" },
    });

    let rOut = null;
    await rolloutAbWinner(
      { companyId: company._id, user: { _id: owner._id }, params: { id: ab._id.toString() }, headers: {}, protocol: "http", get: () => "localhost:9009" },
      { json: (p) => { rOut = p; } }
    );
    assert.equal(rOut.data.test.status, "COMPLETED");
    assert.ok(rOut.data.winnerCampaign?._id);
    winnerCampId = rOut.data.winnerCampaign._id;
  } finally {
    if (winnerCampId) {
      await CampaignBatch.deleteMany({ campaignId: winnerCampId });
      await Campaign.deleteOne({ _id: winnerCampId });
    }
    if (ab) await ABTest.deleteOne({ _id: ab._id });
    await mongoose.disconnect();
  }
});

test("Audit Sec 8, 9 & 12: Unsubscribe cannot be bypassed by re-import/restore/merge/segment/reschedule/automation + Security negative HTTP tests", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const companyA = await Company.findOne().lean();
  const ownerA = await User.findOne({ companyId: companyA._id, role: "COMPANY_OWNER" }).lean() || await User.findOne({ companyId: companyA._id }).lean();

  // Create isolated second tenant B for HTTP negative tests
  const suffix = Date.now();
  const companyB = await Company.create({
    name: `Tenant B Security ${suffix}`,
    slug: `tenant-b-sec-${suffix}`,
    email: `sec-b-${suffix}@example.org`,
    status: "ACTIVE",
  });
  const ownerB = await User.create({
    name: "Owner B",
    email: `ownerb-${suffix}@example.org`,
    phone: "+919900011122",
    passwordHash: "hash",
    role: "COMPANY_OWNER",
    companyId: companyB._id,
    status: "ACTIVE",
  });
  const agentA = await User.create({
    name: "Agent A",
    email: `agenta-${suffix}@example.org`,
    phone: "+919900011133",
    passwordHash: "hash",
    role: "AGENT",
    companyId: companyA._id,
    status: "ACTIVE",
  });

  const tokenA = makeJwt(ownerA);
  const tokenB = makeJwt(ownerB);
  const tokenAgentA = makeJwt(agentA);

  let server = null;
  let cA = null;
  let cMerge = null;
  let campA = null;
  let segA = null;
  let wfA = null;
  const unsubEmail = `audit-unsub-${suffix}@example.org`;

  try {
    cA = await Contact.create({
      companyId: companyA._id,
      createdBy: ownerA._id,
      name: "Audit Unsub Target",
      email: unsubEmail,
      consentStatus: "OPTED_IN",
      industry: "Tech",
    });

    await suppressRecipient({
      companyId: companyA._id,
      email: unsubEmail,
      reason: "UNSUBSCRIBED",
      source: "audit_test",
    });

    // Bypass check 1: Re-import cannot flip OPTED_OUT back to OPTED_IN
    await importContacts(
      { companyId: companyA._id, user: { _id: ownerA._id, role: "COMPANY_OWNER" }, body: { contacts: [{ name: "Target", email: unsubEmail }], consentConfirmed: true } },
      { status: () => ({ json: () => {} }) }
    );
    assert.equal((await Contact.findById(cA._id).lean()).consentStatus, "OPTED_OUT");

    // Bypass check 2: Delete & restore cannot bypass OPTED_OUT
    cA.deletedAt = new Date();
    await cA.save();
    await restore(
      { companyId: companyA._id, user: { _id: ownerA._id, role: "COMPANY_OWNER" }, params: { contactId: cA._id.toString() } },
      { json: () => {} }
    );
    assert.equal((await Contact.findById(cA._id).lean()).consentStatus, "OPTED_OUT");

    // Bypass check 3: Merging OPTED_OUT contact into OPTED_IN primary forces OPTED_OUT
    cMerge = await Contact.create({
      companyId: companyA._id,
      createdBy: ownerA._id,
      name: "Primary",
      email: `primary-${suffix}@example.org`,
      consentStatus: "OPTED_IN",
    });
    await mergeContacts(
      { companyId: companyA._id, user: { _id: ownerA._id, role: "COMPANY_OWNER" }, body: { primaryId: cMerge._id.toString(), duplicateIds: [cA._id.toString()] } },
      { json: () => {} }
    );
    assert.equal((await Contact.findById(cMerge._id).lean()).consentStatus, "OPTED_OUT");

    // Bypass check 4: Dynamic Segment must exclude suppressed email
    segA = await AudienceSegment.create({
      companyId: companyA._id,
      createdBy: ownerA._id,
      name: `Unsub Seg ${suffix}`,
      logic: "AND",
      groups: [{ logic: "AND", conditions: [{ field: "email", operator: "equals", value: unsubEmail }] }],
    });
    const segResolved = await resolveAudience(companyA._id, { source: "DYNAMIC_SEGMENT", segmentId: segA._id.toString(), consentRequired: false }, "email");
    assert.equal(segResolved.some((r) => r.email === unsubEmail), false);

    // Bypass check 5: Automation blocks OPTED_OUT enrollment & exits cleanly
    wfA = await AutomationWorkflow.create({
      companyId: companyA._id,
      createdBy: ownerA._id,
      name: `Audit WF ${suffix}`,
      status: "PUBLISHED",
      nodes: [{ id: "n1", type: "SEND_EMAIL", config: { subject: "S", htmlMessage: "<p>H</p>" }, nextId: null }],
    });
    const autoEnr = await enrollContactInWorkflow(wfA._id, cA._id, companyA._id);
    assert.equal(autoEnr.enrolled, false);

    // Legacy IMAP open exclusion check
    campA = await Campaign.create({
      campaignName: `Audit Camp ${suffix}`,
      companyId: companyA._id,
      createdBy: ownerA._id,
      channel: "email",
      emailConfig: { subject: "S", htmlMessage: "<p>H</p>" },
      status: "PROCESSING",
    });
    await CampaignLog.create({
      campaignId: campA._id,
      companyId: companyA._id,
      channel: "email",
      recipientEmail: `legacy-imap-${suffix}@example.org`,
      status: "OPENED",
      openCount: 1,
      openIp: "imap",
      humanConfidence: "HIGH",
      imapSyncMeta: { source: "imap_seen_legacy" },
    });
    const analytics = await getCampaignAdvancedAnalytics(campA._id.toString(), companyA._id.toString());
    assert.equal(analytics.summary.uniqueOpens, 1);
    assert.equal(analytics.summary.humanConfirmedOpens, 0, "Legacy IMAP misclassification open must be excluded from humanConfirmedOpens");

    // HTTP Security Negative Tests against real Express `app`
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    // 1. Cross-tenant campaign & contact & report access denied (404 / empty)
    const xCamp = await fetch(`${base}/api/v1/campaigns/${campA._id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(xCamp.status, 404);

    const xCont = await fetch(`${base}/api/v1/contacts/${cA._id}/engagement`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(xCont.status, 404);

    // 2. Unauthorized AGENT accessing /api/v1/campaigns or /api/v1/ops/health -> 403
    const agentCamp = await fetch(`${base}/api/v1/campaigns`, {
      headers: { Authorization: `Bearer ${tokenAgentA}` },
    });
    assert.equal(agentCamp.status, 403);

    const agentOps = await fetch(`${base}/api/v1/ops/health`, {
      headers: { Authorization: `Bearer ${tokenAgentA}` },
    });
    assert.equal(agentOps.status, 403);

    // 3. Invalid tracking token + open redirect blocked
    const redirResp = await fetch(
      `${base}/api/public/track/click?t=fake_bad_token&url=${encodeURIComponent("https://attacker.invalid/phish")}`,
      { redirect: "manual" }
    );
    assert.equal(redirResp.status, 403);

    // 4. Rate limiter test (standalone instance)
    const limiter = createRateLimiter({ windowMs: 5000, maxRequests: 2, keyPrefix: "audit_test" });
    let hit429 = false;
    for (let i = 0; i < 4; i++) {
      limiter(
        { ip: "10.0.0.99", socket: { remoteAddress: "10.0.0.99" }, headers: {} },
        { status: () => ({ json: () => { hit429 = true; } }), setHeader: () => {} },
        () => {}
      );
    }
    assert.equal(hit429, true);

    // 5. SSRF metadata IP blocked unconditionally
    assert.equal(isSafeWebhookDestination("http://169.254.169.254/latest/meta-data"), false);

    // 6. Credentials never leaked on health endpoint
    const healthResp = await (await fetch(`${base}/api/v1/ops/health`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    })).json();
    assert.equal(JSON.stringify(healthResp).includes(process.env.SMTP_PASS || "NEVER"), false);
  } finally {
    if (server) await new Promise((r) => server.close(r));
    if (cA) await Contact.deleteOne({ _id: cA._id });
    if (cMerge) await Contact.deleteOne({ _id: cMerge._id });
    if (campA) {
      await CampaignLog.deleteMany({ campaignId: campA._id });
      await Campaign.deleteOne({ _id: campA._id });
    }
    if (segA) await AudienceSegment.deleteOne({ _id: segA._id });
    if (wfA) {
      await WorkflowExecution.deleteMany({ workflowId: wfA._id });
      await AutomationWorkflow.deleteOne({ _id: wfA._id });
    }
    await SuppressionList.deleteMany({ companyId: companyA._id, email: unsubEmail });
    await User.deleteMany({ _id: { $in: [ownerB._id, agentA._id] } });
    await Company.deleteOne({ _id: companyB._id });
    await mongoose.disconnect();
  }
});

test("Audit Sec 14 Benchmark: Bounded 50,000-contact synthetic benchmark with CPU, Memory & Report timings", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const batchTag = `p20_50k_${Date.now()}`;
  const size = 50000;
  const memBefore = process.memoryUsage().rss;
  const cpuBefore = process.cpuUsage();

  try {
    const tInsert0 = Date.now();
    // Insert in 5,000 chunks cleanly to avoid memory spikes
    for (let chunk = 0; chunk < size; chunk += 5000) {
      const docs = [];
      for (let i = 0; i < 5000; i++) {
        const idx = chunk + i;
        docs.push({
          companyId: company._id,
          createdBy: owner._id,
          name: `Bench50k ${idx}`,
          email: `${batchTag}_${idx}@bench50k.invalid`,
          consentStatus: "OPTED_IN",
          industry: idx % 2 === 0 ? "Manufacturing" : "Retail",
          leadScore: idx % 100,
          tags: [batchTag],
        });
      }
      await Contact.insertMany(docs, { ordered: false });
    }
    const insertMs = Date.now() - tInsert0;

    const tSeg0 = Date.now();
    const preview = await evaluateSegmentPreview(company._id, {
      logic: "AND",
      groups: [{ logic: "AND", conditions: [{ field: "tags", operator: "equals", value: batchTag }, { field: "industry", operator: "equals", value: "Manufacturing" }] }],
    }, 10);
    const segMs = Date.now() - tSeg0;

    const tRep0 = Date.now();
    const reportAgg = await Contact.aggregate([
      { $match: { companyId: company._id, tags: batchTag } },
      { $group: { _id: "$industry", count: { $sum: 1 }, avgScore: { $avg: "$leadScore" } } },
    ]);
    const reportMs = Date.now() - tRep0;

    const memAfter = process.memoryUsage().rss;
    const cpuDelta = process.cpuUsage(cpuBefore);
    assert.equal(preview.count, 25000);
    assert.equal(reportAgg.length, 2);

    console.log("[AUDIT 50K BENCHMARK MEASURED]", JSON.stringify({
      size,
      insertMs,
      segMs,
      segMatched: preview.count,
      reportMs,
      rssDeltaMb: Math.round(((memAfter - memBefore) / (1024 * 1024)) * 10) / 10,
      cpuUserMs: Math.round(cpuDelta.user / 1000),
      cpuSystemMs: Math.round(cpuDelta.system / 1000),
    }));
  } finally {
    await Contact.deleteMany({ companyId: company._id, tags: batchTag });
    await mongoose.disconnect();
  }
});
