const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const CampaignVersion = require("../src/models/CampaignVersion");
const { runCampaignPreflight } = require("../src/services/campaignPreflightService");
const { resolveAudience } = require("../src/services/audienceService");
const {
  createCampaign,
  cloneCampaign,
  pauseCampaign,
  resumeCampaign,
  requestCampaignApproval,
  approveCampaign,
  getCampaignVersions,
  rescheduleCampaign,
} = require("../src/controllers/campaignController");

test("Phase 03: preflight validator checks errors, warnings, and approval blocks", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();

  try {
    const failed = await runCampaignPreflight(
      company._id,
      {
        channel: "email",
        emailConfig: { subject: "", htmlMessage: "<img src='a.png' width='0'>" },
        approval: { required: true, status: "PENDING" },
      },
      []
    );
    assert.equal(failed.readyToSend, false);
    assert.ok(failed.errors.some((e) => e.key === "subject"));
    assert.ok(failed.errors.some((e) => e.key === "approval_gate"));
    assert.ok(failed.errors.some((e) => e.key === "recipient_count"));
    assert.ok(failed.warnings.some((w) => w.key === "image_dimensions"));

    const passed = await runCampaignPreflight(
      company._id,
      {
        channel: "email",
        emailConfig: { subject: "Valid Subject", previewText: "Preview", htmlMessage: "<p>Hello! Click unsubscribe anytime.</p>" },
        approval: { required: true, status: "APPROVED" },
      },
      [{ name: "A", email: "a@example.com" }]
    );
    assert.equal(passed.readyToSend, true);
    assert.equal(passed.errors.length, 0);
  } finally {
    await mongoose.disconnect();
  }
});

test("Phase 03 E2E: campaign cloning, approvals, pause/resume, exclusions, and immutable version history", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");

  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();
  const keepEmail = `p3-keep-${suffix}@example.org`;
  const exEmail = `p3-ex-${suffix}@example.org`;

  let createdCampaignIds = [];
  let createdContacts = [];

  try {
    createdContacts = await Contact.insertMany([
      { companyId: company._id, createdBy: owner._id, name: "Keep", email: keepEmail, consentStatus: "OPTED_IN" },
      { companyId: company._id, createdBy: owner._id, name: "Exclude", email: exEmail, consentStatus: "OPTED_IN" },
    ]);

    // Exclusions check in audienceService
    const resolved = await resolveAudience(
      company._id,
      {
        source: "MANUAL",
        manualList: [
          { name: "Keep", email: keepEmail },
          { name: "Exclude", email: exEmail },
        ],
        exclusions: { emails: [exEmail] },
      },
      "email"
    );
    assert.equal(resolved.some((r) => r.email === keepEmail), true);
    assert.equal(resolved.some((r) => r.email === exEmail), false);

    // 1. Create Scheduled Campaign -> Version v1 recorded
    let createRes = null;
    await createCampaign(
      {
        companyId: company._id,
        user: { _id: owner._id },
        headers: {},
        protocol: "http",
        get: () => "localhost:9009",
        body: {
          campaignName: `P3 Campaign ${suffix}`,
          channel: "email",
          folder: "Enterprise",
          tags: ["q4", "sap"],
          audienceFilter: { source: "MANUAL", manualList: [{ name: "Keep", email: keepEmail }] },
          emailConfig: { subject: "Initial Subject V1", htmlMessage: "<p>Hello {{name}}</p>" },
          scheduledAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        },
      },
      { status: () => ({ json: (p) => { createRes = p; } }) }
    );
    const camp = createRes.data.campaign;
    createdCampaignIds.push(camp._id);

    // 2. Clone -> DRAFT
    let cloneRes = null;
    await cloneCampaign(
      { companyId: company._id, user: { _id: owner._id }, params: { id: camp._id.toString() }, headers: {}, protocol: "http", get: () => "localhost:9009" },
      { status: () => ({ json: (p) => { cloneRes = p; } }) }
    );
    const cloned = cloneRes.data.campaign;
    createdCampaignIds.push(cloned._id);
    assert.equal(cloned.status, "DRAFT");

    // 3. Request approval & approve cloned campaign
    await requestCampaignApproval(
      { companyId: company._id, user: { _id: owner._id }, params: { id: cloned._id.toString() }, body: { notes: "Ready" } },
      { json: () => {} }
    );
    let approveRes = null;
    await approveCampaign(
      { companyId: company._id, user: { _id: owner._id }, params: { id: cloned._id.toString() }, body: { decision: "APPROVED", launchNow: false } },
      { json: (p) => { approveRes = p; } }
    );
    assert.equal(approveRes.data.campaign.status, "APPROVED");

    // 4. Pause & Resume scheduled original campaign
    let pauseRes = null;
    await pauseCampaign(
      { companyId: company._id, params: { id: camp._id.toString() } },
      { json: (p) => { pauseRes = p; } }
    );
    assert.equal(pauseRes.data.campaign.status, "PAUSED");

    let resumeRes = null;
    await resumeCampaign(
      { companyId: company._id, params: { id: camp._id.toString() } },
      { json: (p) => { resumeRes = p; } }
    );
    assert.equal(resumeRes.data.campaign.status, "SCHEDULED");

    // 5. Reschedule with new subject -> preserves v1 in CampaignVersion & adds v2
    await rescheduleCampaign(
      {
        companyId: company._id,
        user: { _id: owner._id },
        params: { id: camp._id.toString() },
        body: {
          scheduledAt: new Date(Date.now() + 7200 * 1000).toISOString(),
          emailConfig: { subject: "Updated Subject V2" },
          recipientMode: "ALL",
        },
      },
      { json: () => {} }
    );

    let verRes = null;
    await getCampaignVersions(
      { companyId: company._id, params: { id: camp._id.toString() } },
      { json: (p) => { verRes = p; } }
    );
    assert.equal(verRes.data.versions.length, 2);
    assert.equal(verRes.data.versions[0].subject, "Updated Subject V2");
    assert.equal(verRes.data.versions[1].subject, "Initial Subject V1");
  } finally {
    await Contact.deleteMany({ _id: { $in: createdContacts.map((c) => c._id) } });
    await CampaignVersion.deleteMany({ campaignId: { $in: createdCampaignIds } });
    await CampaignBatch.deleteMany({ campaignId: { $in: createdCampaignIds } });
    await Campaign.deleteMany({ _id: { $in: createdCampaignIds } });
    await mongoose.disconnect();
  }
});
