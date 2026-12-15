const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const EmailTemplate = require("../src/models/EmailTemplate");
const TemplateVersion = require("../src/models/TemplateVersion");
const { sanitizeEmailHtml, lintEmailTemplate } = require("../src/services/templateLintService");
const {
  parseZipEntries,
  createEmailTemplate,
  updateEmailTemplate,
  duplicateEmailTemplate,
  getTemplateVersions,
  restoreTemplateVersion,
} = require("../src/controllers/emailTemplateController");

function buildSyntheticZip(entries = []) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const dataBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // stored
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(lh, dataBuf);
    cdParts.push(cd);
    offset += lh.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test("Phase 04: ZIP Slip path traversal & XSS HTML sanitization security", () => {
  const maliciousZip = buildSyntheticZip([
    { name: "../../etc/passwd", content: "bad" },
  ]);
  assert.throws(() => parseZipEntries(maliciousZip), { statusCode: 400 });

  const safeZip = buildSyntheticZip([
    { name: "template/index.html", content: "<h1>Hello</h1>" },
  ]);
  const entries = parseZipEntries(safeZip);
  assert.equal(entries.length, 1);

  const dirtyHtml = `<div onclick="alert(1)"><script>evil()</script><a href="javascript:alert(2)">Click</a><img src="https://cdn.example.com/a.png" alt="Logo"></div>`;
  const clean = sanitizeEmailHtml(dirtyHtml);
  assert.equal(clean.includes("<script"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.equal(clean.includes("javascript:"), false);
  assert.equal(clean.includes("https://cdn.example.com/a.png"), true);
});

test("Phase 04: template quality linter checks Gmail clipping, alt text, and spam phrasing", () => {
  const report = lintEmailTemplate({
    subject: "ACT NOW FREE MONEY!!!",
    previewText: "",
    htmlContent: `<img src="https://example.com/banner.png">`,
  });
  assert.equal(report.missingAltCount, 1);
  assert.ok(report.warnings.some((w) => w.code === "SPAM_TRIGGER"));
  assert.ok(report.warnings.some((w) => w.code === "MISSING_IMAGE_ALT"));
});

test("Phase 04 E2E: template duplicate, immutable versioning, and restore", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();
  const createdIds = [];

  try {
    let cRes = null;
    await createEmailTemplate(
      {
        companyId: company._id,
        user: { _id: owner._id },
        body: {
          name: `P4 Template ${suffix}`,
          subject: "V1 Subject",
          folder: "Onboarding",
          htmlContent: "<p>Hello {{name}}! Click unsubscribe anytime.</p>",
        },
      },
      { status: () => ({ json: (p) => { cRes = p; } }) }
    );
    const tmpl = cRes.data.template;
    createdIds.push(tmpl._id);

    await updateEmailTemplate(
      {
        companyId: company._id,
        user: { _id: owner._id },
        params: { id: tmpl._id.toString() },
        body: { subject: "V2 Subject", htmlContent: "<p>Updated V2</p>" },
      },
      { json: () => {} }
    );

    let dRes = null;
    await duplicateEmailTemplate(
      { companyId: company._id, user: { _id: owner._id }, params: { id: tmpl._id.toString() } },
      { status: () => ({ json: (p) => { dRes = p; } }) }
    );
    createdIds.push(dRes.data.template._id);
    assert.equal(dRes.data.template.approvalStatus, "DRAFT");

    let rRes = null;
    await restoreTemplateVersion(
      { companyId: company._id, user: { _id: owner._id }, params: { id: tmpl._id.toString(), versionNumber: "1" } },
      { json: (p) => { rRes = p; } }
    );
    assert.equal(rRes.data.template.subject, "V1 Subject");

    let vRes = null;
    await getTemplateVersions(
      { companyId: company._id, params: { id: tmpl._id.toString() } },
      { json: (p) => { vRes = p; } }
    );
    assert.equal(vRes.data.versions.length, 3);
  } finally {
    await TemplateVersion.deleteMany({ templateId: { $in: createdIds } });
    await EmailTemplate.deleteMany({ _id: { $in: createdIds } });
    await mongoose.disconnect();
  }
});
