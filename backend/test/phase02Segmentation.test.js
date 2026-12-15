const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const AudienceSegment = require("../src/models/AudienceSegment");
const SuppressionList = require("../src/models/SuppressionList");
const {
  buildSegmentMongoFilter,
  evaluateSegmentPreview,
  resolveSegmentContacts,
} = require("../src/services/segmentationService");
const { resolveAudience } = require("../src/services/audienceService");
const {
  bulkTagContacts,
  mergeContacts,
  addContactNote,
  getContactTimeline,
} = require("../src/controllers/contactController");

test("Phase 02: segmentation builder supports all 12 operators, nested AND/OR, and rejects injection", () => {
  const companyId = new mongoose.Types.ObjectId().toString();

  // Injection / disallowed field checks
  assert.throws(() => buildSegmentMongoFilter(companyId, { conditions: [{ field: "$where", operator: "equals", value: "1" }] }), { statusCode: 400 });
  assert.throws(() => buildSegmentMongoFilter(companyId, { conditions: [{ field: "customFields.__proto__", operator: "equals", value: "x" }] }), { statusCode: 400 });
  assert.throws(() => buildSegmentMongoFilter(companyId, { conditions: [{ field: "name", operator: "$ne", value: "x" }] }), { statusCode: 400 });

  // All 12 operators
  const all12 = [
    { field: "industry", operator: "equals", value: "Manufacturing" },
    { field: "industry", operator: "not_equals", value: "Spam" },
    { field: "companyName", operator: "contains", value: "Gitakshmi" },
    { field: "email", operator: "not_contains", value: "blocked" },
    { field: "name", operator: "starts_with", value: "A" },
    { field: "email", operator: "ends_with", value: ".com" },
    { field: "leadScore", operator: "gt", value: 10 },
    { field: "leadScore", operator: "lt", value: 100 },
    { field: "leadScore", operator: "between", value: 20, valueTo: 80 },
    { field: "designation", operator: "exists" },
    { field: "city", operator: "not_exists" },
    { field: "lastEngagedAt", operator: "within_last_n_days", value: 30 },
  ];

  const q = buildSegmentMongoFilter(companyId, {
    logic: "OR",
    groups: [
      { logic: "AND", conditions: all12.slice(0, 6) },
      { logic: "AND", conditions: all12.slice(6) },
    ],
  });

  assert.equal(Array.isArray(q.$or), true);
  assert.equal(q.$or.length, 2);
  assert.equal(q.$or[0].$and.length, 6);
  assert.equal(q.$or[1].$and.length, 6);
});

test("Phase 02: dynamic segment evaluation, suppression exclusion, bulk tags, notes & safe contact merge", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");

  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  assert.ok(company && owner, "Workspace company and user must exist");

  const suffix = Date.now();
  const c1Email = `seg-alpha-${suffix}@example.org`;
  const c2Email = `seg-beta-${suffix}@example.org`;
  const c3Email = `seg-suppressed-${suffix}@example.org`;

  let createdIds = [];
  let segDoc = null;

  try {
    const docs = await Contact.insertMany([
      {
        companyId: company._id,
        createdBy: owner._id,
        name: "Alpha Exec",
        email: c1Email,
        phone: "",
        consentStatus: "OPTED_IN",
        lifecycleStage: "MQL",
        industry: "Logistics",
        leadScore: 75,
        tags: ["priority"],
        lastEngagedAt: new Date(),
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        name: "Beta Dup",
        email: c2Email,
        phone: "",
        consentStatus: "OPTED_OUT", // Opted-out duplicate to verify merge safety
        lifecycleStage: "LEAD",
        industry: "Logistics",
        leadScore: 25,
        tags: ["old-lead"],
      },
      {
        companyId: company._id,
        createdBy: owner._id,
        name: "Suppressed Exec",
        email: c3Email,
        phone: "",
        consentStatus: "OPTED_IN",
        lifecycleStage: "MQL",
        industry: "Logistics",
        leadScore: 90,
      },
    ]);
    createdIds = docs.map((d) => d._id);

    await SuppressionList.create({
      companyId: company._id,
      email: c3Email,
      reason: "UNSUBSCRIBED",
      source: "TEST",
    });

    segDoc = await AudienceSegment.create({
      companyId: company._id,
      name: `Test Segment ${suffix}`,
      logic: "AND",
      groups: [
        {
          logic: "AND",
          conditions: [
            { field: "industry", operator: "equals", value: "Logistics" },
            { field: "leadScore", operator: "between", value: 50, valueTo: 95 },
          ],
        },
      ],
      createdBy: owner._id,
    });

    const preview = await evaluateSegmentPreview(company._id, segDoc);
    assert.ok(preview.count >= 2);

    const segContacts = await resolveSegmentContacts(company._id, segDoc._id);
    assert.ok(segContacts.some((c) => c.email === c1Email));
    assert.ok(segContacts.some((c) => c.email === c3Email));

    // resolveAudience with DYNAMIC_SEGMENT must exclude suppressed c3Email and opted-out c2Email
    const eligible = await resolveAudience(
      company._id,
      { source: "DYNAMIC_SEGMENT", segmentId: segDoc._id.toString(), consentRequired: true },
      "email"
    );
    assert.ok(eligible.some((r) => r.email === c1Email));
    assert.equal(eligible.some((r) => r.email === c3Email), false, "Suppressed recipient must be excluded from campaign audience");

    // Bulk Tagging
    let tagResp = null;
    await bulkTagContacts(
      { companyId: company._id, body: { contactIds: [docs[0]._id.toString()], tags: ["enterprise", "q4"], action: "ADD" } },
      { json: (payload) => { tagResp = payload; } }
    );
    assert.equal(tagResp.success, true);

    // Notes + Timeline
    await addContactNote(
      {
        companyId: company._id,
        user: { _id: owner._id, role: "COMPANY_OWNER", name: "QA Bot" },
        params: { contactId: docs[0]._id.toString() },
        body: { text: "Called CFO regarding ERP rollouts" },
      },
      { status: () => ({ json: () => {} }) }
    );
    let timelineResp = null;
    await getContactTimeline(
      { companyId: company._id, user: { _id: owner._id, role: "COMPANY_OWNER" }, params: { contactId: docs[0]._id.toString() } },
      { json: (payload) => { timelineResp = payload; } }
    );
    assert.ok(timelineResp.data.timeline.some((e) => e.detail === "Called CFO regarding ERP rollouts"));

    // Merge duplicate OPTED_OUT contact into primary -> primary MUST become OPTED_OUT & combine tags
    let mergeResp = null;
    await mergeContacts(
      {
        companyId: company._id,
        user: { _id: owner._id, role: "COMPANY_OWNER" },
        body: { primaryId: docs[0]._id.toString(), duplicateIds: [docs[1]._id.toString()] },
      },
      { json: (payload) => { mergeResp = payload; } }
    );
    assert.equal(mergeResp.data.mergedCount, 1);
    const mergedPrimary = await Contact.findById(docs[0]._id).lean();
    assert.equal(mergedPrimary.consentStatus, "OPTED_OUT", "Merging an OPTED_OUT contact must preserve OPTED_OUT status");
    assert.ok(mergedPrimary.tags.includes("enterprise") && mergedPrimary.tags.includes("old-lead"));
  } finally {
    await Contact.deleteMany({ _id: { $in: createdIds } });
    await SuppressionList.deleteMany({ companyId: company._id, email: c3Email });
    if (segDoc) await AudienceSegment.deleteOne({ _id: segDoc._id });
    await mongoose.disconnect();
  }
});
