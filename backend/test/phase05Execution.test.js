const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const CampaignLog = require("../src/models/CampaignLog");
const DeliveryAttempt = require("../src/models/DeliveryAttempt");
const { classifySmtpError, computeNextBackoffMs, checkSmtpProviderHealth } = require("../src/services/smtpProviderService");
const emailService = require("../src/services/emailService");
const { getDeliveryBreakdown } = require("../src/controllers/campaignController");

test("Phase 05: SMTP error classifier separates transient, permanent, and ambiguous timeouts safely", async () => {
  const timeout = classifySmtpError(new Error("Connection ETIMEDOUT during DATA"));
  assert.equal(timeout.category, "AMBIGUOUS_TIMEOUT");
  assert.equal(timeout.retryable, false, "Ambiguous SMTP timeouts must never be retried blindly");

  const transient = classifySmtpError(new Error("421 4.3.2 Service not available, try again later"));
  assert.equal(transient.category, "TRANSIENT");
  assert.equal(transient.retryable, true);

  const hardBounce = classifySmtpError(new Error("550 5.1.1 User unknown"));
  assert.equal(hardBounce.category, "PERMANENT");
  assert.equal(hardBounce.retryable, false);

  assert.equal(computeNextBackoffMs(1), 2 * 60 * 1000);
  assert.equal(computeNextBackoffMs(2), 4 * 60 * 1000);

  const health = await checkSmtpProviderHealth({});
  assert.equal(health.healthy, true);
});

test("Phase 05 E2E: DeliveryAttempt ledger & delivery-breakdown distinguish SMTP_ACCEPTED from CONFIRMED_DELIVERED", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();

  let camp = null;
  let batch = null;
  try {
    camp = await Campaign.create({
      campaignName: `P5 Delivery Test ${Date.now()}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      emailConfig: { subject: "Exec Engine Test", htmlMessage: "<p>Hello</p>" },
      metrics: { totalRecipients: 1 },
      status: "PROCESSING",
    });
    batch = await CampaignBatch.create({
      campaignId: camp._id,
      companyId: company._id,
      batchNumber: 1,
      runKey: "r1",
      recipients: [{ name: "Exec", email: "exec@example.com" }],
      status: "PROCESSING",
    });

    const sendRes = await emailService.sendCampaignEmail(camp, batch, { name: "Exec", email: "exec@example.com" });
    assert.equal(sendRes.success, true);

    const attempt = await DeliveryAttempt.findOne({ campaignId: camp._id, recipientEmail: "exec@example.com" }).lean();
    assert.ok(attempt);
    assert.equal(attempt.status, "SMTP_ACCEPTED");

    let bd = null;
    await getDeliveryBreakdown(
      { companyId: company._id, params: { id: camp._id.toString() } },
      { json: (p) => { bd = p; } }
    );
    assert.equal(bd.data.smtpAccepted, 1);
    assert.equal(bd.data.confirmedDelivered, 0);
  } finally {
    if (camp) {
      await DeliveryAttempt.deleteMany({ campaignId: camp._id });
      await CampaignLog.deleteMany({ campaignId: camp._id });
      await CampaignBatch.deleteMany({ campaignId: camp._id });
      await Campaign.deleteOne({ _id: camp._id });
    }
    await mongoose.disconnect();
  }
});
