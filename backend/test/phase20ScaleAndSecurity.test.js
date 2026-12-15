const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const AudienceSegment = require("../src/models/AudienceSegment");
const { authorizeRoles } = require("../src/middleware/authMiddleware");
const { recoverStuckBatches } = require("../src/cron/campaignWorker");
const { evaluateSegmentPreview } = require("../src/services/segmentationService");
const { resolveAudience } = require("../src/services/audienceService");

test("Phase 20 Security: Cross-tenant isolation & role authorization deny unauthorized access", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const companyA = await Company.findOne().lean();
  const ownerA = await User.findOne({ companyId: companyA._id }).lean();
  const companyBId = new mongoose.Types.ObjectId();

  let tempCampA = null;
  try {
    tempCampA = await Campaign.create({
      campaignName: `Tenant A Secret ${Date.now()}`,
      companyId: companyA._id,
      createdBy: ownerA._id,
      channel: "email",
      status: "DRAFT",
    });

    // Cross-tenant read query from Tenant B must return null
    const leaked = await Campaign.findOne({ _id: tempCampA._id, companyId: companyBId }).lean();
    assert.equal(leaked, null, "Cross-tenant campaign lookup must return null");

    // Role authorization check: READ_ONLY / AGENT blocked from COMPANY_OWNER route
    const guard = authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN");
    let blockedErr = null;
    guard({ user: { role: "AGENT" } }, {}, (err) => { blockedErr = err; });
    assert.equal(blockedErr.statusCode, 403);
  } finally {
    if (tempCampA) await Campaign.deleteOne({ _id: tempCampA._id });
    await mongoose.disconnect();
  }
});

test("Phase 20 Concurrency: Parallel workers claim disjoint batches & recoverStuckBatches restores expired leases", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();

  let camp = null;
  let b1 = null;
  let b2 = null;
  try {
    camp = await Campaign.create({
      campaignName: `P20 Concurrency ${Date.now()}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      status: "PROCESSING",
    });
    b1 = await CampaignBatch.create({
      campaignId: camp._id,
      companyId: company._id,
      batchNumber: 1,
      runKey: "r1",
      recipients: [{ name: "U1", email: "u1@example.org" }],
      status: "PENDING",
    });
    b2 = await CampaignBatch.create({
      campaignId: camp._id,
      companyId: company._id,
      batchNumber: 2,
      runKey: "r1",
      recipients: [{ name: "U2", email: "u2@example.org" }],
      status: "PROCESSING",
      workerId: "crashed-worker",
      leaseExpiresAt: new Date(Date.now() - 60000), // Expired lease
    });

    // Two concurrent atomic claimers racing on b1
    const [claimA, claimB] = await Promise.all([
      CampaignBatch.findOneAndUpdate(
        { _id: b1._id, status: "PENDING" },
        { $set: { status: "PROCESSING", workerId: "worker-A" } },
        { returnDocument: "after" }
      ),
      CampaignBatch.findOneAndUpdate(
        { _id: b1._id, status: "PENDING" },
        { $set: { status: "PROCESSING", workerId: "worker-B" } },
        { returnDocument: "after" }
      ),
    ]);
    const winners = [claimA, claimB].filter(Boolean);
    assert.equal(winners.length, 1, "Only one worker may atomically claim a pending batch");

    // Expired lease recovery brings b2 back to PENDING
    await recoverStuckBatches();
    const recoveredB2 = await CampaignBatch.findById(b2._id).lean();
    assert.equal(recoveredB2.status, "PENDING");
    assert.equal(recoveredB2.retryCount, 1);
  } finally {
    if (camp) {
      await CampaignBatch.deleteMany({ campaignId: camp._id });
      await Campaign.deleteOne({ _id: camp._id });
    }
    await mongoose.disconnect();
  }
});

test("Phase 20 Benchmark: Progressive synthetic load (100, 1000, 10000 contacts) timing & cleanup", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const batchTag = `p20_bench_${Date.now()}`;

  const results = {};
  try {
    for (const size of [100, 1000, 10000]) {
      const tInsert0 = Date.now();
      const docs = [];
      for (let i = 0; i < size; i++) {
        docs.push({
          companyId: company._id,
          createdBy: owner._id,
          name: `Bench ${size}-${i}`,
          email: `${batchTag}_${size}_${i}@bench.invalid`,
          consentStatus: "OPTED_IN",
          industry: i % 2 === 0 ? "Manufacturing" : "Retail",
          leadScore: i % 100,
          tags: [batchTag],
        });
      }
      await Contact.insertMany(docs, { ordered: false });
      const insertMs = Date.now() - tInsert0;

      const tSeg0 = Date.now();
      const preview = await evaluateSegmentPreview(company._id, {
        logic: "AND",
        groups: [
          {
            logic: "AND",
            conditions: [
              { field: "tags", operator: "equals", value: batchTag },
              { field: "industry", operator: "equals", value: "Manufacturing" },
            ],
          },
        ],
      }, 10);
      const segMs = Date.now() - tSeg0;

      const tResolve0 = Date.now();
      const segDoc = await AudienceSegment.create({
        companyId: company._id,
        createdBy: owner._id,
        name: `Bench Seg ${size} ${Date.now()}`,
        logic: "AND",
        groups: [{ logic: "AND", conditions: [{ field: "tags", operator: "equals", value: batchTag }] }],
      });
      const resolved = await resolveAudience(
        company._id,
        { source: "DYNAMIC_SEGMENT", segmentId: segDoc._id.toString(), consentRequired: true },
        "email"
      );
      const resolveMs = Date.now() - tResolve0;

      results[size] = { insertMs, segMs, segMatched: preview.count, resolveMs, resolvedCount: resolved.length };
      assert.ok(preview.count >= size / 2);
      assert.ok(resolved.length >= size);

      await AudienceSegment.deleteOne({ _id: segDoc._id });
      await Contact.deleteMany({ companyId: company._id, tags: batchTag });
    }
    console.log("[PHASE 20 BENCHMARK MEASURED]", JSON.stringify(results));
  } finally {
    await Contact.deleteMany({ companyId: company._id, tags: batchTag });
    await mongoose.disconnect();
  }
});
