const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Lead = require("../src/models/Lead");
const CrmTask = require("../src/models/CrmTask");
const Message = require("../src/models/Message");
const AuditLog = require("../src/models/AuditLog");
const RefreshToken = require("../src/models/RefreshToken");

function requestJson(baseUrl, method, urlPath, headers = {}, body = null) {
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
          "X-Requested-With": "XMLHttpRequest",
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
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

test("CRM_BUSINESS INTEGRATION: Captures YES and NO chatbot outcomes, prevents session duplication, preserves consent, and retries failed CRM push", async () => {
  const prevUrl = process.env.CRM_BUSINESS_API_URL;
  const prevKey = process.env.CRM_BUSINESS_API_KEY;
  const prevBranch = process.env.CRM_BUSINESS_BRANCH_ID;

  // Mock CRM_Business /api/public/inquiry server
  const receivedInquiries = [];
  let failRemainingCount = 0;
  const mockCrmServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      if (failRemainingCount > 0) {
        failRemainingCount -= 1;
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, message: "Upstream temporary error" }));
        return;
      }
      const apiKey = req.headers["x-api-key"] || "";
      const body = raw ? JSON.parse(raw) : {};
      receivedInquiries.push({ apiKey, body });
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          success: true,
          message: "Inquiry received successfully.",
          data: { _id: `inq_${receivedInquiries.length}` },
        })
      );
    });
  });

  await new Promise((r) => mockCrmServer.listen(0, "127.0.0.1", r));
  const crmPort = mockCrmServer.address().port;
  process.env.CRM_BUSINESS_API_URL = `http://127.0.0.1:${crmPort}/api/public/inquiry`;
  process.env.CRM_BUSINESS_API_KEY = "675000000000000000000099";
  process.env.CRM_BUSINESS_BRANCH_ID = "675000000000000000000088";

  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const mainServer = http.createServer(app);
  await new Promise((r) => mainServer.listen(0, "127.0.0.1", r));
  const mainUrl = `http://127.0.0.1:${mainServer.address().port}`;

  const suffix = `crm_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
  const company = await Company.create({ name: `CRM Sync Co ${suffix}`, status: "ACTIVE" });
  const pwHash = await bcrypt.hash("TestPass123!", 10);
  const owner = await User.create({
    name: `Owner ${suffix}`,
    email: `${suffix}@test.gitakshmi.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash: pwHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });

  try {
    const loginRes = await requestJson(mainUrl, "POST", "/api/v1/auth/login", {}, {
      email: owner.email,
      password: "TestPass123!",
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json.data.accessToken;

    // 1. Immediate capture on YES + update on same chatSessionId (no duplicate Lead created!)
    const sessionYes = `gchat_yes_${suffix}`;
    const res1 = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: sessionYes,
      name: "Asha Mehta",
      email: `asha_${suffix}@example.com`,
      phone: "+919876500111",
      templateName: "SAP AMS",
      interest: "YES",
      conversation: [
        { sender: "bot", text: "Interested?" },
        { sender: "user", text: "✅ Yes, definitely interested!" },
      ],
    });
    assert.equal(res1.status, 201);
    assert.equal(res1.json.data.externalCrmSync.status, "SYNCED");
    assert.ok(receivedInquiries[0].body.source.includes("INTERESTED"));
    assert.ok(receivedInquiries[0].body.message.includes("Interest Verdict: INTERESTED"));
    assert.equal(receivedInquiries[0].body.branchId, "675000000000000000000088");

    const res1Update = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: sessionYes,
      name: "Asha Mehta",
      email: `asha_${suffix}@example.com`,
      phone: "+919876500111",
      templateName: "SAP AMS",
      interest: "YES",
      notes: "Need proposal for 50 users",
      conversation: [
        { sender: "bot", text: "Interested?" },
        { sender: "user", text: "✅ Yes, definitely interested!" },
        { sender: "user", text: "Need proposal for 50 users" },
      ],
    });
    assert.equal(res1Update.status, 200);
    assert.equal(res1Update.json.data.leadId, res1.json.data.leadId, "Same chatSessionId must update existing Lead without duplication");

    // 2. Capture NOT INTERESTED (NO) — must reach CRM_Business clearly marked NOT_INTERESTED & not opt-in visitor
    const sessionNo = `gchat_no_${suffix}`;
    const resNo = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: sessionNo,
      name: "Rohan Verma",
      email: `rohan_${suffix}@example.com`,
      phone: "+919876500222",
      templateName: "SAP AMS",
      interest: "NO",
      notes: "Using internal team",
      conversation: [
        { sender: "bot", text: "Interested?" },
        { sender: "user", text: "❌ Not right now" },
      ],
    });
    assert.equal(resNo.status, 201);
    assert.equal(resNo.json.data.stage, "LOST");
    assert.equal(resNo.json.data.externalCrmSync.status, "SYNCED");
    const lastInquiry = receivedInquiries[receivedInquiries.length - 1];
    assert.ok(lastInquiry.body.source.includes("NOT_INTERESTED"));
    assert.ok(lastInquiry.body.message.includes("Interest Verdict: NOT_INTERESTED"));
    assert.ok(lastInquiry.body.message.includes("Not right now"));

    const noContact = await Contact.findOne({ _id: resNo.json.data.contactId }).lean();
    assert.equal(noContact.consentStatus, "UNKNOWN", "Not-interested visitors must not be marked OPTED_IN");

    // 3. Simulate transient CRM failure (both attempts fail) -> FAILED status -> retry-sync succeeds
    failRemainingCount = 2;
    const failRes = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: `gchat_retry_${suffix}`,
      name: "Kiran Patel",
      email: `kiran_${suffix}@example.com`,
      phone: "+919876500333",
      interest: "NEED_DETAILS",
      conversation: [{ sender: "user", text: "ℹ️ Need more details first" }],
    });
    assert.equal(failRes.status, 201);
    assert.equal(failRes.json.data.externalCrmSync.status, "FAILED");

    const retryRes = await requestJson(
      mainUrl,
      "POST",
      `/api/v1/crm/conversations/${failRes.json.data.leadId}/retry-sync`,
      { Authorization: `Bearer ${token}` },
      {}
    );
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.json.data.externalCrmSync.status, "SYNCED");

    // 4. Email-only contact auto-gets phone added & existing phone contact updates safely when entering new number in chatbot
    const emailOnlyContact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "No Phone User",
      email: `nophone_${suffix}@example.com`,
      phone: "",
      consentStatus: "OPTED_IN",
      consentSource: "CSV Import",
    });
    const fillPhoneRes = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: `gchat_fillphone_${suffix}`,
      name: "No Phone User",
      email: `nophone_${suffix}@example.com`,
      phone: "9876500444",
      interest: "YES",
    });
    assert.equal(fillPhoneRes.status, 201);
    const updatedBlankContact = await Contact.findById(emailOnlyContact._id).lean();
    assert.equal(updatedBlankContact.phone, "+919876500444", "Blank phone contact must automatically save phone from chatbot");

    const updatePhoneRes = await requestJson(mainUrl, "POST", "/api/v1/widget/chat-lead", {}, {
      companyId: String(company._id),
      chatSessionId: `gchat_updphone_${suffix}`,
      name: "No Phone User",
      email: `nophone_${suffix}@example.com`,
      phone: "+919876500555",
      interest: "YES",
    });
    assert.equal(updatePhoneRes.status, 201);
    const updatedNewPhoneContact = await Contact.findById(emailOnlyContact._id).lean();
    assert.equal(updatedNewPhoneContact.phone, "+919876500555", "New phone entered in chatbot must update contact phone");
    assert.equal(updatedNewPhoneContact.customFields?.previousPhone, "+919876500444");
  } finally {
    process.env.CRM_BUSINESS_API_URL = prevUrl;
    process.env.CRM_BUSINESS_API_KEY = prevKey;
    process.env.CRM_BUSINESS_BRANCH_ID = prevBranch;
    mockCrmServer.closeAllConnections?.();
    await new Promise((r) => mockCrmServer.close(r));
    mainServer.closeAllConnections?.();
    await new Promise((r) => mainServer.close(r));
    await Promise.all([
      CrmTask.deleteMany({ companyId: company._id }),
      Message.deleteMany({ companyId: company._id }),
      Lead.deleteMany({ companyId: company._id }),
      Contact.deleteMany({ companyId: company._id }),
      AuditLog.deleteMany({ companyId: company._id }),
      RefreshToken.deleteMany({ userId: owner._id }),
      User.deleteMany({ companyId: company._id }),
      Company.deleteOne({ _id: company._id }),
    ]);
    await mongoose.disconnect();
  }
});
