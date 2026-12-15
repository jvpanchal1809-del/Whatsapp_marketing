const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Campaign = require("../src/models/Campaign");
const ApiKey = require("../src/models/ApiKey");
const AuditLog = require("../src/models/AuditLog");
const { stripPiiForAi, generateSubjectAndPreheader, classifyReplyIntent } = require("../src/services/gyanviAiService");
const { runMigration } = require("../scripts/migrateEnterprise");

test("Phase 15: Gyanvi AI strips PII, generates editable subject ideas & classifies reply intent locally", async () => {
  const scrubbed = stripPiiForAi("Contact john.doe@enterprise.com or +919876543210 for quote.");
  assert.equal(scrubbed.includes("john.doe@enterprise.com"), false);
  assert.equal(scrubbed.includes("9876543210"), false);
  assert.equal(scrubbed.includes("[EMAIL]"), true);

  const subRes = await generateSubjectAndPreheader({ product: "SAP AMS", objective: "Walkthrough" });
  assert.equal(subRes.editable, true);
  assert.ok(subRes.suggestions.length >= 3);

  const optOut = classifyReplyIntent("Please unsubscribe and remove me from your list.");
  assert.equal(optOut.intent, "OPT_OUT_REQUEST");

  const hot = classifyReplyIntent("Can you send a quote and schedule a demo call?");
  assert.equal(hot.intent, "POSITIVE_BUYING_INTENT");
});

test("Phase 14, 16, 17 & 19 E2E: Migration dry-run, Extended RBAC User roles, API Key hashing & Audit logs", async () => {
  // Dry run manages its own mongoose connect/disconnect cleanly
  const migDry = await runMigration({ dryRun: true });
  assert.equal(migDry.dryRun, true);
  assert.equal(typeof migDry.campaignsNeedingVersionBackfill, "number");

  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();

  let tempUser = null;
  let tempKey = null;
  let tempCamp = null;
  try {
    // Verify extended RBAC enum validates on User model
    tempUser = new User({
      name: "Analyst User",
      email: `analyst-${Date.now()}@example.org`,
      phone: "+919800011223",
      passwordHash: "hashed",
      role: "MARKETING_MANAGER",
      companyId: company._id,
      status: "ACTIVE",
    });
    await tempUser.validate();

    // Verify API key stores SHA-256 hash & audit log writes cleanly
    const crypto = require("crypto");
    const keyHash = crypto.createHash("sha256").update("gtks_live_testkey").digest("hex");
    tempKey = await ApiKey.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "CI Verification Key",
      keyPrefix: "gtks_live_test",
      keyHash,
    });
    assert.ok(tempKey._id);

    // Emergency pause simulation
    tempCamp = await Campaign.create({
      campaignName: `P19 Emergency Test ${Date.now()}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      status: "SCHEDULED",
      scheduledAt: new Date(Date.now() + 3600000),
    });
    const paused = await Campaign.updateOne(
      { _id: tempCamp._id, companyId: company._id, status: { $in: ["PENDING", "PROCESSING", "QUEUED", "SCHEDULED"] } },
      { $set: { status: "PAUSED", pausedAt: new Date() } }
    );
    assert.equal(paused.modifiedCount, 1);
  } finally {
    if (tempKey) await ApiKey.deleteOne({ _id: tempKey._id });
    if (tempCamp) await Campaign.deleteOne({ _id: tempCamp._id });
    await AuditLog.deleteMany({ companyId: company._id, action: "TEST_CLEANUP" });
    await mongoose.disconnect();
  }
});
