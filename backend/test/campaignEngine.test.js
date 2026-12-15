const test = require("node:test");
const assert = require("node:assert/strict");
const { personalizeTemplate } = require("../src/services/templateService");
const { injectEmailTracking } = require("../src/services/trackingService");

test("personalizeTemplate replaces {{name}}, {{email}}, and custom variables accurately", () => {
  const template = "Hello {{name}}, your email is {{email}} at {{company}}. Code: {{code}}";
  const recipient = {
    name: "Alex Patel",
    email: "alex@example.com",
    customFields: {
      company: "Acme Corp",
      code: "XYZ-99",
    },
  };

  const output = personalizeTemplate(template, recipient);
  assert.equal(output, "Hello Alex Patel, your email is alex@example.com at Acme Corp. Code: XYZ-99");
});

test("injectEmailTracking injects 1x1 tracking pixel and wraps href links", () => {
  const html = `<p>Click here: <a href="https://example.com/offer">View Offer</a></p></body>`;
  const logId = "65b821a9f1a23b49c8123456";
  const baseUrl = "https://api.myapp.com";

  const result = injectEmailTracking(html, logId, baseUrl);

  // Link wrap check
  assert.ok(result.includes(`href="https://api.myapp.com/api/v1/email/track/click/65b821a9f1a23b49c8123456?url=https%3A%2F%2Fexample.com%2Foffer"`));

  // Tracking pixel check
  assert.ok(result.includes(`<img src="https://api.myapp.com/api/v1/email/track/open/65b821a9f1a23b49c8123456"`));
  assert.ok(result.includes(`style="display:none !important;`));
});

const { resolveAudience } = require("../src/services/audienceService");
const { sendCampaignEmail, prepareEmailAttachments } = require("../src/services/emailService");

test("prepareEmailAttachments converts base64 data URIs into CID inline MIME attachments", () => {
  const dummyBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const inputHtml = `<p>Welcome!</p><img src="data:image/png;base64,${dummyBase64}" alt="Test" /><p>Footer</p>`;

  const { html, attachments } = prepareEmailAttachments(inputHtml);

  assert.equal(attachments.length, 1);
  assert.ok(attachments[0].cid);
  assert.equal(attachments[0].contentType, "image/png");
  assert.equal(attachments[0].contentDisposition, "inline");
  assert.ok(html.includes(`src="cid:${attachments[0].cid}"`));
  assert.ok(!html.includes("data:image/png;base64"));
});

test("prepareEmailAttachments leaves external public URLs untouched", () => {
  const inputHtml = `<p>Logo:</p><img src="https://images.unsplash.com/photo-1234.jpg" alt="Unsplash" />`;
  const { html, attachments } = prepareEmailAttachments(inputHtml);

  assert.equal(attachments.length, 0);
  assert.equal(html, inputHtml);
});

test("resolveAudience handles single-column manual email strings cleanly", async () => {
  const manualText = "tech99779@gmail.com\nuser2@example.com";
  const result = await resolveAudience("dummy-co-id", { source: "MANUAL", manualText }, "email");

  assert.equal(result.length, 2);
  assert.equal(result[0].email, "tech99779@gmail.com");
  assert.equal(result[1].email, "user2@example.com");
});

test("sendCampaignEmail succeeds in test mode without throwing CastError", async () => {
  const dummyCampaign = {
    _id: "test-campaign",
    companyId: "dummy-company",
    emailConfig: { subject: "Test Subject", htmlMessage: "<p>Hello</p>" },
    isTest: true,
  };
  const dummyBatch = { _id: "test-batch" };
  const recipient = { name: "Test User", email: "test@example.com" };

  const res = await sendCampaignEmail(dummyCampaign, dummyBatch, recipient);
  assert.ok(res.success);
  assert.ok(res.messageId);
});

test("enterprise tracking helpers normalize links, validate redirects, parse devices, and inject public beacons", () => {
  const {
    generateTrackingToken,
    normalizeEmailHtml,
    parseDeviceFromUserAgent,
    isSafeRedirectUrl,
    injectPublicEmailTracking,
  } = require("../src/services/trackingService");
  const { isValidEmailSyntax } = require("../src/services/emailVerificationService");

  const token = generateTrackingToken();
  assert.equal(token.length, 48);

  const normalized = normalizeEmailHtml('<a href="mysite.com/promo">Offer</a>');
  assert.ok(normalized.includes('href="https://mysite.com/promo"'));
  assert.ok(normalized.includes('target="_blank"'));
  assert.ok(normalized.includes('rel="noopener noreferrer"'));

  assert.equal(parseDeviceFromUserAgent("Mozilla/5.0 (Linux; Android 13; Mobile)"), "Mobile");
  assert.equal(parseDeviceFromUserAgent("GoogleImageProxy"), "Webmail Proxy");
  assert.equal(parseDeviceFromUserAgent("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)"), "Tablet");
  assert.equal(parseDeviceFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "Desktop");

  assert.equal(isSafeRedirectUrl("https://gitakshmi.com/offer"), true);
  assert.equal(isSafeRedirectUrl("javascript:alert(1)"), false);

  assert.equal(isValidEmailSyntax("nitesh.baldaniya@gitakshmi.com"), true);
  assert.equal(isValidEmailSyntax("bad-email@"), false);

  const tracked = injectPublicEmailTracking(
    '<html><body><a href="https://gitakshmi.com">Visit</a><a href="https://gitakshmi.com/pricing">Book Demo</a></body></html>',
    token,
    "https://campaigns.gitakshmi.com",
    { campaignId: "camp123", includeViewInBrowser: true, wrapLinks: true }
  );
  assert.ok(tracked.includes(`/api/public/track/open/${token}`));
  assert.ok(tracked.includes(`/api/public/track/click?t=${token}&url=https%3A%2F%2Fgitakshmi.com&label=Visit&pos=1`));
  assert.ok(tracked.includes(`/api/public/track/click?t=${token}&url=https%3A%2F%2Fgitakshmi.com%2Fpricing&label=Book%20Demo&pos=2`));
  assert.ok(tracked.includes(`/api/public/campaigns/view/camp123/${token}`));
  assert.ok(tracked.includes("&src=email_cta"));

  const { injectWhatsAppLinkTracking } = require("../src/services/trackingService");
  const waMsg = injectWhatsAppLinkTracking(
    "Check https://gitakshmi.com/sap and open https://campaigns.gitakshmi.com/chat?t=abc",
    token,
    "https://campaigns.gitakshmi.com"
  );
  assert.ok(waMsg.includes(`/api/public/track/click?t=${token}&url=https%3A%2F%2Fgitakshmi.com%2Fsap`));
  assert.ok(waMsg.includes("https://campaigns.gitakshmi.com/chat?t=abc"));
});

test("journey tracking, chatbot button telemetry, visual snapshot, and campaign reschedule NEW_ONLY work end-to-end", async () => {
  require("dotenv").config();
  const http = require("http");
  const express = require("express");
  const mongoose = require("mongoose");
  const Company = require("../src/models/Company");
  const User = require("../src/models/User");
  const Campaign = require("../src/models/Campaign");
  const CampaignBatch = require("../src/models/CampaignBatch");
  const CampaignLog = require("../src/models/CampaignLog");
  const trackingRoutes = require("../src/routes/trackingRoutes");
  const widgetRoutes = require("../src/routes/widgetRoutes");
  const {
    rescheduleCampaign,
    previewRescheduleAudience,
    getCampaignLogDetail,
  } = require("../src/controllers/campaignController");

  await mongoose.connect(process.env.MONGO_URI);
  const company = await Company.findOne().lean();
  const user = await User.findOne({ companyId: company._id }).lean() || await User.findOne().lean();

  let tempCampaign = null;
  let server = null;
  try {
    tempCampaign = await Campaign.create({
      companyId: company._id,
      createdBy: user._id,
      campaignName: "__TEMP_JOURNEY_RESCHEDULE_TEST__",
      channel: "email",
      audienceFilter: {
        source: "MANUAL",
        manualList: [{ name: "Old User", email: "old-user@example.com", phone: "" }],
      },
      emailConfig: {
        subject: "Initial Subject",
        htmlMessage: '<p>Hello <a href="https://gitakshmi.com/sap">Book Demo</a></p>',
      },
      status: "COMPLETED",
      metrics: { totalRecipients: 1, processedCount: 1, sentCount: 1, successCount: 1, openCount: 0, clickCount: 0, deletedCount: 0 },
    });

    const token = `tok_journey_${Date.now()}`;
    const log = await CampaignLog.create({
      campaignId: tempCampaign._id,
      companyId: company._id,
      channel: "email",
      recipientName: "Old User",
      recipientEmail: "old-user@example.com",
      status: "SENT",
      trackingToken: token,
      renderedHtml: '<p>Hello <a href="https://gitakshmi.com/sap">Book Demo</a></p>',
      dispatchedAt: new Date(Date.now() - 10000),
    });

    const app = express();
    app.use(express.json());
    app.use("/api/public", trackingRoutes);
    app.use("/api/public/widget", widgetRoutes);
    server = http.createServer(app);
    await new Promise((res) => server.listen(0, "127.0.0.1", res));
    const port = server.address().port;

    // 1. Chatbot button click (records hyperlinkStats without storing base64 snapshot) + repeated email CTA clicks
    const btnRes = await fetch(`http://127.0.0.1:${port}/api/public/widget/track-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 Chrome/130.0" },
      body: JSON.stringify({
        trackingToken: token,
        eventType: "BUTTON_CLICK",
        actionLabel: "✅ Yes, definitely interested!",
        actionValue: "YES",
        step: "ASK_INTEREST",
        coordinates: { x: 145, y: 310, w: 400, h: 600 },
      }),
    });
    assert.equal(btnRes.status, 200);

    // Hit same email link twice -> Zoho-style hyperlinkStats clickCount should become 2
    for (let i = 0; i < 2; i++) {
      const emailClickRes = await fetch(
        `http://127.0.0.1:${port}/api/public/track/click?t=${token}&url=${encodeURIComponent("https://gitakshmi.com/sap")}&label=${encodeURIComponent("Book Demo")}&pos=1`,
        { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" } }
      );
      assert.equal(emailClickRes.status, 302);
    }

    // 2. Website multi-page navigation + scroll milestone
    const navRes = await fetch(`http://127.0.0.1:${port}/api/public/track/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 Chrome/130.0" },
      body: JSON.stringify({
        t: token,
        eventType: "PAGE_VIEW",
        source: "website_nav",
        pageUrl: "https://gitakshmi.com/sap-ams",
        pageTitle: "SAP AMS Services",
        label: "Visited SAP AMS",
        durationSec: 42,
      }),
    });
    assert.equal(navRes.status, 200);

    // 3. Verify getCampaignLogDetail returns hyperlinkStats click counts without image bloat
    let detailPayload = null;
    await getCampaignLogDetail(
      { params: { logId: String(log._id) }, companyId: company._id },
      { json: (body) => { detailPayload = body; } }
    );
    assert.equal(detailPayload.data.log.status, "CLICKED");
    assert.equal(detailPayload.data.log.clickedLinks[0].source, "chatbot_button");
    assert.equal(detailPayload.data.log.clickedLinks[0].clickX, 145);
    assert.ok(!detailPayload.data.log.clickedLinks[0].snapshotImage);
    assert.equal(detailPayload.data.log.journeyEvents.length, 4);
    const sapLinkStat = detailPayload.data.log.hyperlinkStats.find((h) => h.url === "https://gitakshmi.com/sap");
    assert.equal(sapLinkStat.clickCount, 2);

    // 4. Preview + Reschedule with new template subject + new contact in NEW_ONLY mode
    let previewBody = null;
    await previewRescheduleAudience(
      {
        params: { id: String(tempCampaign._id) },
        companyId: company._id,
        body: {
          appendManualContacts: "New Contact,new-user@example.com,",
          recipientMode: "NEW_ONLY",
        },
      },
      { json: (body) => { previewBody = body; } }
    );
    assert.equal(previewBody.data.alreadySentCount, 1);
    assert.equal(previewBody.data.newOnlyCount, 1);

    let reschedBody = null;
    await rescheduleCampaign(
      {
        params: { id: String(tempCampaign._id) },
        companyId: company._id,
        body: {
          sendNow: true,
          emailConfig: { subject: "Updated Follow-Up Subject" },
          appendManualContacts: "New Contact,new-user@example.com,",
          recipientMode: "NEW_ONLY",
        },
      },
      { json: (body) => { reschedBody = body; } }
    );
    assert.equal(reschedBody.data.scheduledCount, 1);
    assert.equal(reschedBody.data.campaign.status, "PENDING");
    assert.equal(reschedBody.data.campaign.emailConfig.subject, "Updated Follow-Up Subject");

    const batches = await CampaignBatch.find({ campaignId: tempCampaign._id }).lean();
    assert.equal(batches.length, 1);
    assert.equal(batches[0].recipients.length, 1);
    assert.equal(batches[0].recipients[0].email, "new-user@example.com");
  } finally {
    if (server) await new Promise((res) => server.close(res));
    if (tempCampaign) {
      await CampaignBatch.deleteMany({ campaignId: tempCampaign._id });
      await CampaignLog.deleteMany({ campaignId: tempCampaign._id });
    await Campaign.deleteOne({ _id: tempCampaign._id });
    }
    await mongoose.disconnect();
  }
});

test("outsourced HTML tracking rewrites VML, area, naked domains, and relative bundle images accurately", () => {
  const { injectPublicEmailTracking } = require("../src/services/trackingService");
  const { rewriteHtmlImageUrls } = require("../src/controllers/emailTemplateController");

  const rawOutsourcedHtml = `
    <!DOCTYPE html>
    <html>
    <head><style>.hero { background-image: url("images/hero-bg.png"); }</style></head>
    <body>
      <img src="images/banner.jpg" alt="Hero" />
      <a href="www.gitakshmi.com/pricing?a=1&amp;b=2">View Pricing</a>
      <v:roundrect href="https://gitakshmi.com/demo" title="Outlook Demo CTA"></v:roundrect>
      <area href="https://gitakshmi.com/contact" alt="Map Contact" />
    </body>
    </html>
  `;

  const assetMap = new Map([
    ["images/banner.jpg", "https://campaigns.gitakshmi.com/uploads/campaigns/banner.jpg"],
    ["hero-bg.png", "https://campaigns.gitakshmi.com/uploads/campaigns/hero-bg.png"],
  ]);

  const rewritten = rewriteHtmlImageUrls(rawOutsourcedHtml, assetMap);
  assert.equal(rewritten.matchedCount, 2);
  assert.equal(rewritten.unresolvedImages.length, 0);
  assert.ok(rewritten.htmlContent.includes('src="https://campaigns.gitakshmi.com/uploads/campaigns/banner.jpg"'));
  assert.ok(rewritten.htmlContent.includes('url("https://campaigns.gitakshmi.com/uploads/campaigns/hero-bg.png")'));

  const tracked = injectPublicEmailTracking(rewritten.htmlContent, "tok_outsource", "https://campaigns.gitakshmi.com", { wrapLinks: true });
  assert.ok(tracked.includes("url=https%3A%2F%2Fwww.gitakshmi.com%2Fpricing%3Fa%3D1%26b%3D2&label=View%20Pricing&pos=1"));
  assert.ok(tracked.includes("url=https%3A%2F%2Fgitakshmi.com%2Fdemo&label=Outlook%20Demo%20CTA&pos=2"));
  assert.ok(tracked.includes("url=https%3A%2F%2Fgitakshmi.com%2Fcontact&label=Map%20Contact&pos=3"));
});
