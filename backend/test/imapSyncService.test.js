const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Campaign = require("../src/models/Campaign");
const CampaignLog = require("../src/models/CampaignLog");
const { parseFetchResponses, markLogsDeletedByMessageIds } = require("../src/services/imapSyncService");

test("parseFetchResponses extracts Message-ID and X-Campaign-Log-Id for both opened and unopened emails", () => {
  const rawImap = [
    "* 1 FETCH (FLAGS (\\Seen) BODY[HEADER.FIELDS (MESSAGE-ID X-CAMPAIGN-LOG-ID)] {98}",
    "Message-ID: <msg-1@notifications.gitakshmi.com>",
    "X-Campaign-Log-Id: 65f1a2b3c4d5e6f7a8b9c0d1",
    ")",
    "* 2 FETCH (FLAGS () BODY[HEADER.FIELDS (MESSAGE-ID X-CAMPAIGN-LOG-ID)] {98}",
    "Message-ID: <msg-2@notifications.gitakshmi.com>",
    "X-Campaign-Log-Id: 65f1a2b3c4d5e6f7a8b9c0d2",
    ")",
    "A005 OK FETCH completed",
  ].join("\r\n");

  const parsed = parseFetchResponses(rawImap);
  assert.deepEqual(parsed.seenIds, ["<msg-1@notifications.gitakshmi.com>"]);
  assert.deepEqual(parsed.seenLogIds, ["65f1a2b3c4d5e6f7a8b9c0d1"]);
  assert.deepEqual(parsed.allIds, [
    "<msg-1@notifications.gitakshmi.com>",
    "<msg-2@notifications.gitakshmi.com>",
  ]);
  assert.deepEqual(parsed.allLogIds, [
    "65f1a2b3c4d5e6f7a8b9c0d1",
    "65f1a2b3c4d5e6f7a8b9c0d2",
  ]);
});

test("markLogsDeletedByMessageIds isolates sender mailbox trash from monitored recipient trash and preserves opens/clicks", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.create({ name: `IMAP Trash Co ${Date.now()}`, status: "ACTIVE" });
  const owner = await User.create({
    name: "IMAP Owner",
    email: `imap_owner_${Date.now()}@test.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash: "hash",
    role: "COMPANY_OWNER",
    companyId: company._id,
  });
  const campaign = await Campaign.create({
    companyId: company._id,
    createdBy: owner._id,
    campaignName: "IMAP Trash Test",
    channel: "email",
    status: "COMPLETED",
  });
  const msgIdCustomer = `<cust-${Date.now()}@notifications.gitakshmi.com>`;
  const msgIdMonitored = `<mon-${Date.now()}@notifications.gitakshmi.com>`;
  const [customerLog, monitoredLog] = await CampaignLog.create([
    {
      companyId: company._id,
      campaignId: campaign._id,
      recipientEmail: "external.customer@example.com",
      channel: "email",
      status: "CLICKED",
      openCount: 2,
      clickCount: 3,
      messageId: msgIdCustomer,
    },
    {
      companyId: company._id,
      campaignId: campaign._id,
      recipientEmail: "jayesh.panchal@gitakshmi.com",
      channel: "email",
      status: "CLICKED",
      openCount: 1,
      clickCount: 2,
      messageId: msgIdMonitored,
    },
  ]);

  try {
    // Sender mailbox Trash must NOT mark customer's log as DELETED
    const senderCount = await markLogsDeletedByMessageIds([msgIdCustomer], [String(customerLog._id)], "noreply@gitakshmi.com");
    assert.equal(senderCount, 0);

    // Monitored recipient mailbox Trash DOES mark its matching recipient log as DELETED while preserving open/click counts
    const recipientCount = await markLogsDeletedByMessageIds([msgIdMonitored], [String(monitoredLog._id)], "jayesh.panchal@gitakshmi.com");
    assert.equal(recipientCount, 1);

    const updatedMonitored = await CampaignLog.findById(monitoredLog._id).lean();
    const updatedCustomer = await CampaignLog.findById(customerLog._id).lean();
    const updatedCamp = await Campaign.findById(campaign._id).lean();

    assert.equal(updatedCustomer.status, "CLICKED");
    assert.equal(updatedMonitored.status, "DELETED");
    assert.equal(updatedMonitored.openCount, 1);
    assert.equal(updatedMonitored.clickCount, 2);
    assert.equal(updatedMonitored.imapSyncMeta?.source, "imap_recipient_trash");
    assert.equal(updatedCamp.metrics?.deletedCount, 1);
  } finally {
    await CampaignLog.deleteMany({ companyId: company._id });
    await Campaign.deleteMany({ companyId: company._id });
    await User.deleteMany({ companyId: company._id });
    await Company.deleteOne({ _id: company._id });
    await mongoose.disconnect();
  }
});
