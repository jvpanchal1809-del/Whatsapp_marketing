const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const ExcelJS = require("exceljs");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ContactGroup = require("../src/models/ContactGroup");
const ContactImportJob = require("../src/models/ContactImportJob");
const RefreshToken = require("../src/models/RefreshToken");

async function buildXlsxBuffer(rows = []) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Contacts");
  rows.forEach((r) => ws.addRow(r));
  return wb.xlsx.writeBuffer();
}

function postMultipartFiles(baseUrl, urlPath, token, files = [], fields = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const boundary = `----Boundary${Date.now()}${Math.random().toString(16).slice(2)}`;
    const chunks = [];

    for (const [k, v] of Object.entries(fields)) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    }
    for (const f of files) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f.filename}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`
        )
      );
      chunks.push(Buffer.from(f.buffer));
      chunks.push(Buffer.from("\r\n"));
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    const bodyBuf = Buffer.concat(chunks);

    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        agent: false,
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: baseUrl,
          "X-Requested-With": "XMLHttpRequest",
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": bodyBuf.length,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
        res.on("end", () => {
          try { resolve({ status: res.statusCode, json: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode, text: data }); }
        });
      }
    );
    req.on("error", reject);
    req.write(bodyBuf);
    req.end();
  });
}

function getRequest(baseUrl, urlPath, token) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        agent: false,
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: baseUrl,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
        res.on("end", () => {
          try { resolve({ status: res.statusCode, json: JSON.parse(data), text: data }); }
          catch { resolve({ status: res.statusCode, text: data }); }
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

function postJson(baseUrl, urlPath, token, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        agent: false,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Origin: baseUrl,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => { data += c; });
        res.on("end", () => {
          try { resolve({ status: res.statusCode, json: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode, text: data }); }
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

test("Multi-Excel Contact Import: Same Person with Distinct Emails/Phones across 3 Workbooks ALL Added; Same Email OR Same Phone Skipped with Audit CSV", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = `mx_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({ name: `MultiXlsx ${suffix}`, status: "ACTIVE" });
  const password = "ExcelBatchPass123!";
  const owner = await User.create({
    name: "Owner MX",
    email: `mx_${suffix}@test.gitakshmi.local`,
    phone: "+919800020001",
    passwordHash: await bcrypt.hash(password, 10),
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });

  try {
    const login = await postJson(baseUrl, "/api/v1/auth/login", null, { email: owner.email, password });
    assert.equal(login.status, 200);
    const token = login.json.data.accessToken;

    // 3 Excel files where "Rahul Sharma" appears in ALL 3 files with 3 DIFFERENT emails and 3 DIFFERENT phones!
    // Plus duplicates across files:
    // - batch2 has same email "rahul.work@companyA.com" (SKIPPED_SAME_EMAIL)
    // - batch2 has differently formatted duplicate phone "09811122233" matching "+91 98111 22233" (SKIPPED_SAME_PHONE)
    // - batch3 has both email & phone matching Neha (SKIPPED_BOTH_MATCHED)
    const buf1 = await buildXlsxBuffer([
      ["Name", "Email", "Phone"],
      ["Rahul Sharma", "rahul.work@companya.com", "9876543210"],
      ["Neha Patel", "neha@corp.com", "+91 98111 22233"],
    ]);
    const buf2 = await buildXlsxBuffer([
      ["Full Name", "Work Email", "Mobile"],
      ["Rahul Sharma", "rahul.personal@gmail.com", "9876543211"], // Same Name, DIFFERENT Email & Phone -> MUST ADD
      ["Rahul Duplicate Email", "rahul.work@companya.com", "9999900001"], // Same Email -> SKIP
      ["Neha Same Phone", "neha.alt@corp.com", "09811122233"], // Same Phone -> SKIP
    ]);
    const buf3 = await buildXlsxBuffer([
      ["Contact", "Email Address", "Phone Number"],
      ["Rahul Sharma", "rahul.sales@vendor.in", "9876543212"], // Same Name, DIFFERENT Email & Phone -> MUST ADD
      ["Neha Duplicate Both", "neha@corp.com", "+919811122233"], // Same Email & Phone -> SKIP
    ]);

    const res = await postMultipartFiles(
      baseUrl,
      "/api/v1/contacts/import-xlsx-batch",
      token,
      [
        { filename: "batch1.xlsx", buffer: buf1 },
        { filename: "batch2.xlsx", buffer: buf2 },
        { filename: "batch3.xlsx", buffer: buf3 },
      ],
      {
        consentConfirmed: "true",
        groupAction: "NEW",
        newGroupName: "3-Excel Batch Leads",
        duplicateMode: "SKIP",
      }
    );

    assert.equal(res.status, 201);
    const data = res.json.data;
    assert.equal(data.filesProcessed, 3);
    assert.equal(data.newlyCreated, 4, "3 distinct Rahul Sharmas + 1 Neha Patel = 4 contacts must be inserted");
    assert.equal(data.skippedSameEmail, 1);
    assert.equal(data.skippedSamePhone, 1);
    assert.equal(data.skippedBothMatched, 1);
    assert.equal(data.skipped, 3);

    const savedContacts = await Contact.find({ companyId: company._id, deletedAt: null }).lean();
    assert.equal(savedContacts.length, 4);
    const rahuls = savedContacts.filter((c) => c.name === "Rahul Sharma");
    assert.equal(rahuls.length, 3, "All 3 Rahul Sharma records with different emails/phones must exist");

    // Verify re-uploading batch1 against existing DB also skips cleanly with exact Same Email / Same Phone classification
    const reuploadRes = await postMultipartFiles(
      baseUrl,
      "/api/v1/contacts/import-xlsx-batch",
      token,
      [{ filename: "batch1-again.xlsx", buffer: buf1 }],
      { consentConfirmed: "true", groupAction: "NONE", duplicateMode: "SKIP" }
    );
    assert.equal(reuploadRes.status, 201);
    assert.equal(reuploadRes.json.data.newlyCreated, 0);
    assert.equal(reuploadRes.json.data.skippedBothMatched, 2);

    // Verify Audit CSV contains exact skip statuses & source filenames
    const auditCsv = await getRequest(baseUrl, `/api/v1/contacts/import-history/${data.jobId}/errors.csv`, token);
    assert.equal(auditCsv.status, 200);
    assert.ok(auditCsv.text.includes("batch2.xlsx"));
    assert.ok(auditCsv.text.includes("SKIPPED_SAME_EMAIL"));
    assert.ok(auditCsv.text.includes("SKIPPED_SAME_PHONE"));
    assert.ok(auditCsv.text.includes("SKIPPED_BOTH_MATCHED"));
  } finally {
    await Promise.all([
      ContactImportJob.deleteMany({ companyId: company._id }),
      ContactGroup.deleteMany({ companyId: company._id }),
      Contact.deleteMany({ companyId: company._id }),
      RefreshToken.deleteMany({ userId: owner._id }),
      User.deleteMany({ companyId: company._id }),
      Company.deleteOne({ _id: company._id }),
    ]);
    await new Promise((r) => server.close(r));
    await mongoose.disconnect();
  }
});
