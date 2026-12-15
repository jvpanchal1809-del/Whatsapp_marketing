const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");

const {
  assertCampaignTransition,
  canTransitionCampaignStatus,
} = require("../src/services/campaignStateService");
const {
  signTrackingLink,
  verifyTrackingLinkSignature,
} = require("../src/services/trackingService");
const { parseImapRepliesAndBounces } = require("../src/services/imapSyncService");

test("Phase 01: campaign state machine enforces valid transitions", () => {
  assert.equal(canTransitionCampaignStatus("DRAFT", "PENDING_APPROVAL"), true);
  assert.equal(canTransitionCampaignStatus("PENDING_APPROVAL", "APPROVED"), true);
  assert.equal(canTransitionCampaignStatus("PROCESSING", "PAUSED"), true);
  assert.equal(canTransitionCampaignStatus("PAUSED", "PENDING"), true);
  assert.throws(() => assertCampaignTransition("COMPLETED", "PROCESSING"), { statusCode: 409 });
});

test("Phase 01: IMAP reply and bounce parser distinguishes real replies, auto-replies, and hard bounces", () => {
  const raw = [
    '* 10 FETCH (UID 101 FLAGS (\\Seen) BODY[HEADER.FIELDS (MESSAGE-ID IN-REPLY-TO REFERENCES FROM SUBJECT AUTO-SUBMITTED)] {180}',
    'Message-ID: <reply-1@client.com>',
    'In-Reply-To: <camp-msg-1@notifications.gitakshmi.com>',
    'From: Client <buyer@client.com>',
    'Subject: Re: SAP Demo',
    '',
    ')',
    '* 11 FETCH (UID 102 FLAGS () BODY[HEADER.FIELDS (MESSAGE-ID IN-REPLY-TO REFERENCES FROM SUBJECT AUTO-SUBMITTED)] {180}',
    'Message-ID: <ooo-1@client.com>',
    'In-Reply-To: <camp-msg-2@notifications.gitakshmi.com>',
    'Auto-Submitted: auto-replied',
    'Subject: Automatic reply: Out of Office',
    '',
    ')',
    '* 12 FETCH (UID 103 FLAGS () BODY[HEADER.FIELDS (MESSAGE-ID FROM SUBJECT)] {140}',
    'From: Mail Delivery Subsystem <MAILER-DAEMON@mx.example.com>',
    'Subject: Delivery Status Notification (Failure)',
    'Final-Recipient: rfc822; baduser@invalid-domain.example',
    'Diagnostic-Code: smtp; 550 5.1.1 The email account does not exist',
    '',
    ')',
    'A003 OK Success',
  ].join("\r\n");

  const parsed = parseImapRepliesAndBounces(raw);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].uid, 101);
  assert.equal(parsed[0].isAutoReply, false);
  assert.equal(parsed[0].isBounce, false);
  assert.deepEqual(parsed[0].refIds, ["<camp-msg-1@notifications.gitakshmi.com>"]);

  assert.equal(parsed[1].isAutoReply, true);
  assert.equal(parsed[2].isBounce, true);
  assert.equal(parsed[2].isHardBounce, true);
  assert.equal(parsed[2].bounceRecipient, "baduser@invalid-domain.example");
});

test("Phase 01: HMAC link signing blocks tampered open-redirect URLs and allows signed links", () => {
  const sig = signTrackingLink({ token: "tok_abc", url: "https://example.org/promo", pos: "1" });
  assert.equal(verifyTrackingLinkSignature({ token: "tok_abc", url: "https://example.org/promo", pos: "1", sig }), true);
  assert.equal(verifyTrackingLinkSignature({ token: "tok_abc", url: "https://evil-phishing.test", pos: "1", sig }), false);
});

test("Phase 01 E2E: one-click unsubscribe suppresses recipient across sendCampaignEmail & contact re-import, and blocks duplicate sends", async () => {
  require("dotenv").config();
  const Company = require("../src/models/Company");
  const User = require("../src/models/User");
  const Contact = require("../src/models/Contact");
  const Campaign = require("../src/models/Campaign");
  const CampaignBatch = require("../src/models/CampaignBatch");
  const CampaignLog = require("../src/models/CampaignLog");
  const SuppressionList = require("../src/models/SuppressionList");
  const ConsentHistory = require("../src/models/ConsentHistory");
  const trackingRoutes = require("../src/routes/trackingRoutes");
  const emailService = require("../src/services/emailService");
  const { importContacts } = require("../src/controllers/contactController");

  await mongoose.connect(process.env.MONGO_URI);
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean() || await User.findOne().lean();
  const suffix = Date.now().toString().slice(-6);
  const testEmail = `supp_test_${suffix}@example.com`;

  let camp = null;
  let batch1 = null;
  let batch2 = null;
  let server = null;

  try {
    camp = await Campaign.create({
      companyId: company._id,
      createdBy: owner._id,
      campaignName: "__PHASE01_SUPP_TEST__",
      channel: "email",
      emailConfig: { subject: "Offer", htmlMessage: '<p>Hello <a href="https://example.org/offer">Offer</a></p>' },
      status: "PROCESSING",
      runVersion: 1,
    });
    batch1 = await CampaignBatch.create({
      campaignId: camp._id,
      companyId: company._id,
      batchNumber: 1,
      runKey: "r1",
      recipients: [{ name: "Test User", email: testEmail, phone: "" }],
      status: "PROCESSING",
    });

    const token = `tok_p1_${suffix}`;
    await CampaignLog.create({
      campaignId: camp._id,
      batchId: batch1._id,
      companyId: company._id,
      channel: "email",
      recipientEmail: testEmail,
      recipientName: "Test User",
      trackingToken: token,
      idempotencyKey: `${camp._id}:r1:email:${testEmail}`,
      runKey: "r1",
      status: "SENT",
      deliveryState: "SMTP_ACCEPTED",
      dispatchedAt: new Date(Date.now() - 10000),
      messageId: `<p1-orig-${suffix}@gitakshmi.com>`,
    });

    // 1. Idempotency check: second send with same runKey skips duplicate send
    const dupRes = await emailService.sendCampaignEmail(camp, batch1, { name: "Test User", email: testEmail });
    assert.equal(dupRes.skippedDuplicate, true);

    // 2. Public route security: unsigned evil redirect -> 403; signed redirect -> 302
    const app = express();
    app.use("/api/public", trackingRoutes);
    server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    const badRedir = await fetch(
      `http://127.0.0.1:${port}/api/public/track/click?t=${token}&url=${encodeURIComponent("https://evil-attacker.invalid/login")}`,
      { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" } }
    );
    assert.equal(badRedir.status, 403);

    const goodSig = signTrackingLink({ token, url: "https://example.org/offer", pos: "1" });
    const goodRedir = await fetch(
      `http://127.0.0.1:${port}/api/public/track/click?t=${token}&url=${encodeURIComponent("https://example.org/offer")}&pos=1&sig=${goodSig}`,
      { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" } }
    );
    assert.equal(goodRedir.status, 302);

    // 3. RFC 8058 One-Click Unsubscribe -> creates SuppressionList & sets unsubscribedAt
    const unsubRes = await fetch(`http://127.0.0.1:${port}/api/public/unsubscribe/${token}`, {
      method: "POST",
    });
    assert.equal(unsubRes.status, 200);

    // 4. Subsequent campaign run cannot email suppressed contact
    batch2 = await CampaignBatch.create({
      campaignId: camp._id,
      companyId: company._id,
      batchNumber: 2,
      runKey: "r2",
      recipients: [{ name: "Test User", email: testEmail, phone: "" }],
      status: "PROCESSING",
    });
    const blockedRes = await emailService.sendCampaignEmail(camp, batch2, { name: "Test User", email: testEmail });
    assert.equal(blockedRes.suppressed, true);

    // 5. Re-importing suppressed contact keeps consentStatus = OPTED_OUT (cannot bypass suppression!)
    await importContacts(
      {
        companyId: company._id,
        user: { _id: owner._id, role: "COMPANY_OWNER" },
        body: { contacts: [{ name: "Test User", email: testEmail, phone: "" }], consentConfirmed: true },
      },
      { status: () => ({ json: () => {} }) }
    );
    const reimported = await Contact.findOne({ companyId: company._id, email: testEmail }).lean();
    assert.equal(reimported.consentStatus, "OPTED_OUT");
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await Contact.deleteMany({ companyId: company._id, email: testEmail });
    await SuppressionList.deleteMany({ companyId: company._id, email: testEmail });
    await ConsentHistory.deleteMany({ companyId: company._id, email: testEmail });
    if (camp) {
      await CampaignLog.deleteMany({ campaignId: camp._id });
      await CampaignBatch.deleteMany({ campaignId: camp._id });
      await Campaign.deleteOne({ _id: camp._id });
    }
    await mongoose.disconnect();
  }
});

test("app body parser accepts >100KB HTML payloads without 413 request entity too large", async () => {
  const app = require("../src/app");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = server.address().port;
    const largeHtml = `<html><body>${"<p>SAP AMS section</p>".repeat(15000)}</body></html>`; // ~330 KB
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/campaigns/000000000000000000000000/reschedule`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ emailConfig: { htmlMessage: largeHtml } }),
    });
    assert.notEqual(res.status, 413, "Should not reject >100KB campaign JSON payloads with 413");
  } finally {
    await new Promise((r) => server.close(r));
  }
});
