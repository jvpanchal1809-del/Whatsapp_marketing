const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const EmailTemplate = require("../src/models/EmailTemplate");
const Campaign = require("../src/models/Campaign");
const CampaignLog = require("../src/models/CampaignLog");
const RefreshToken = require("../src/models/RefreshToken");
const { recordHyperlinkClick, signTrackingLink } = require("../src/services/trackingService");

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
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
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

test("Exact click position preservation, scanner burst flagging, attached template badge, and full contact profile audit", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = `clickpos_${Date.now()}`;
  const company = await Company.create({ name: `Audit Co ${suffix}`, status: "ACTIVE" });
  const pwHash = await bcrypt.hash("TestPass123!", 10);
  const owner = await User.create({
    name: "Audit Owner",
    email: `${suffix}@test.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash: pwHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
  });

  try {
    // 1. Unit check: identical URL + label at position #2 vs #5 stay distinct in hyperlinkStats
    const dummyLog = { hyperlinkStats: [], clickedLinks: [] };
    recordHyperlinkClick(dummyLog, {
      url: "https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/",
      label: "Learn More",
      position: 2,
    });
    recordHyperlinkClick(dummyLog, {
      url: "https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/",
      label: "Learn More",
      position: 5,
    });
    recordHyperlinkClick(dummyLog, {
      url: "https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/",
      label: "Learn More",
      position: 5,
    });
    assert.equal(dummyLog.hyperlinkStats.length, 2, "Position #2 and #5 must not collapse into 1 stat");
    assert.equal(dummyLog.hyperlinkStats.find((s) => s.position === 2).clickCount, 1);
    assert.equal(dummyLog.hyperlinkStats.find((s) => s.position === 5).clickCount, 2);

    // 2. Login + Contact + EmailTemplate + Campaign + Log with scanner burst
    const loginRes = await requestJson(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: owner.email,
      password: "TestPass123!",
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.data.accessToken;

    const contact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "Exide Contact",
      email: `eesl_${Date.now()}@exideenergy.test`,
      phone: "+919876501234",
      companyName: "Exide Energy Solutions Ltd",
      designation: "IT Procurement Lead",
      city: "Bengaluru",
      country: "India",
      groups: ["SAP AMS CIO"],
      tags: ["enterprise", "sap"],
      lifecycleStage: "MQL",
      consentStatus: "OPTED_IN",
      customFields: { Industry: "Manufacturing" },
    });

    const tmpl = await EmailTemplate.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "SAP AMS Managed Support Deck",
      subject: "Keep Your SAP ERP Running Smoothly",
      htmlContent: `<p>Hi</p><a href="https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/">Logo</a><a href="https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/">Learn More</a>`,
    });

    const camp = await Campaign.create({
      companyId: company._id,
      createdBy: owner._id,
      campaignName: "SAP AMS CIO",
      channel: "email",
      status: "COMPLETED",
      emailConfig: {
        templateId: tmpl._id,
        templateName: tmpl.name,
        subject: tmpl.subject,
        htmlMessage: tmpl.htmlContent,
      },
    });

    const trackingToken = `tok_${Date.now()}`;
    const targetUrl = "https://gitakshmitechnologies.com/services/sap-solutions/sap-ams/";
    const log = await CampaignLog.create({
      companyId: company._id,
      campaignId: camp._id,
      recipientId: contact._id,
      recipientName: contact.name,
      recipientEmail: contact.email,
      channel: "email",
      status: "SENT",
      trackingToken,
      renderedHtml: tmpl.htmlContent,
      dispatchedAt: new Date(Date.now() - 10 * 1000),
    });

    // Hit 4 distinct positions within <1s to verify burst scanner detection
    for (const pos of [1, 2, 3, 5]) {
      const sig = signTrackingLink({ token: trackingToken, url: targetUrl, pos });
      const res = await fetch(
        `${baseUrl}/api/public/track/click?t=${encodeURIComponent(trackingToken)}&url=${encodeURIComponent(targetUrl)}&label=Learn+More&pos=${pos}&src=email_cta&sig=${sig}`,
        { redirect: "manual" }
      );
      assert.equal(res.status, 302);
    }

    // 3. Verify listCampaigns includes templateName
    const listRes = await requestJson(baseUrl, "GET", "/api/v1/campaigns", token);
    assert.equal(listRes.status, 200);
    const listed = listRes.json.data.campaigns.find((c) => String(c._id) === String(camp._id));
    assert.equal(listed.emailConfig?.templateName, "SAP AMS Managed Support Deck");

    // 4. Verify getCampaignLogDetail includes full contactProfile, campaignInfo, and scannerSuspected clicks
    const detailRes = await requestJson(baseUrl, "GET", `/api/v1/campaigns/logs/${log._id}`, token);
    assert.equal(detailRes.status, 200);
    const { log: fetchedLog, contactProfile, campaignInfo } = detailRes.json.data;
    assert.equal(contactProfile.companyName, "Exide Energy Solutions Ltd");
    assert.equal(contactProfile.designation, "IT Procurement Lead");
    assert.equal(contactProfile.city, "Bengaluru");
    assert.deepEqual(contactProfile.groups, ["SAP AMS CIO"]);
    assert.equal(campaignInfo.templateName, "SAP AMS Managed Support Deck");
    assert.equal(fetchedLog.hyperlinkStats.length, 4);
    assert.ok(fetchedLog.hyperlinkStats.some((h) => h.scannerSuspected === true));
  } finally {
    await new Promise((r) => server.close(r));
    await CampaignLog.deleteMany({ companyId: company._id });
    await Campaign.deleteMany({ companyId: company._id });
    await EmailTemplate.deleteMany({ companyId: company._id });
    await Contact.deleteMany({ companyId: company._id });
    await RefreshToken.deleteMany({ userId: owner._id });
    await User.deleteMany({ companyId: company._id });
    await Company.deleteOne({ _id: company._id });
    await mongoose.disconnect();
  }
});
