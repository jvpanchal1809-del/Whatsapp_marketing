const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const ExcelJS = require("exceljs");
const dotenv = require("dotenv");
const path = require("path");
const http = require("http");
const bcrypt = require("bcryptjs");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ContactImportJob = require("../src/models/ContactImportJob");
const SuppressionList = require("../src/models/SuppressionList");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const RefreshToken = require("../src/models/RefreshToken");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const AuditLog = require("../src/models/AuditLog");

const {
  inspectXlsxBuffer,
  parseXlsxContactsStream,
  buildImportErrorCsv,
  sanitizeCsvCell,
} = require("../src/services/excelImportService");
const {
  computeHotp,
  decryptSecret,
  generateRecoveryCodes,
} = require("../src/services/totpService");
const authService = require("../src/services/authService");
const {
  zonedLocalToUtc,
  getLocalDateTimeParts,
  computeNextFutureOccurrence,
  computeScheduledUtcForTimezone,
  resolveContactTimezone,
} = require("../src/services/timezoneService");
const { processRecurringCampaigns } = require("../src/cron/campaignWorker");
const { generateReportDataset, buildReportXlsxBuffer, buildReportPdfBuffer } = require("../src/services/reportExportService");
const { getIntegrationsReadinessStatus } = require("../src/services/integrationHealthService");

async function makeTempTenant(prefix) {
  const suffix = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({ name: `Test ${suffix}`, status: "ACTIVE", defaultTimezone: "Asia/Kolkata" });
  const passwordHash = await bcrypt.hash("StrongPass!123", 10);
  const user = await User.create({
    name: `Owner ${suffix}`,
    email: `owner_${suffix}@example.org`,
    phone: "+919999999999",
    passwordHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });
  return { company, user, cleanup: async () => {
    await Promise.all([
      Contact.deleteMany({ companyId: company._id }),
      ContactImportJob.deleteMany({ companyId: company._id }),
      SuppressionList.deleteMany({ companyId: company._id }),
      CampaignBatch.deleteMany({ companyId: company._id }),
      Campaign.deleteMany({ companyId: company._id }),
      AutomationWorkflow.deleteMany({ companyId: company._id }),
      RefreshToken.deleteMany({ userId: user._id }),
      AuditLog.deleteMany({ companyId: company._id }),
      User.deleteOne({ _id: user._id }),
      Company.deleteOne({ _id: company._id }),
    ]);
  }};
}

test("TASK 01: Native XLSX streaming inspect, parse, formula neutralization & Error CSV export", async () => {
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet("Summary");
  s1.addRow(["Unused"]);
  const s2 = wb.addWorksheet("VIP Leads");
  s2.addRow(["Company Export 2026"]);
  s2.addRow(["Full Name", "Work Email", "Mobile", "Role"]);
  s2.addRow(["Anita Rao", "anita@acme.example", "9876543210", "VP IT"]);
  s2.addRow(["=cmd|' /C calc'!A0", "bad-email-format", "123", "Director"]);
  s2.addRow(["Anita Dup", "anita@acme.example", "9876543210", "VP IT"]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  const inspected = await inspectXlsxBuffer(buf, { sheetName: "VIP Leads" });
  assert.equal(inspected.worksheets.length, 2);
  assert.equal(inspected.selectedSheet, "VIP Leads");
  assert.equal(inspected.headerRowNumber, 2);
  assert.deepEqual(inspected.headers, ["Full Name", "Work Email", "Mobile", "Role"]);

  const parsed = await parseXlsxContactsStream(buf, {
    sheetName: "VIP Leads",
    headerRowNumber: 2,
    nameCol: 0,
    emailCol: 1,
    phoneCol: 2,
  });
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].customFields.Role, "VP IT");

  // CSV formula injection guard
  const safeCell = sanitizeCsvCell("=SUM(A1:A10)");
  assert.equal(safeCell, `"'=SUM(A1:A10)"`);
  const errCsv = buildImportErrorCsv([{ rowNumber: 4, name: "=HYPERLINK()", email: "bad", phone: "", reason: "Invalid email" }]);
  assert.ok(errCsv.includes(`"'=HYPERLINK()"`));

  // Malicious non-ZIP buffer rejected
  await assert.rejects(() => inspectXlsxBuffer(Buffer.from("not-an-xlsx-file")), /Invalid \.xlsx file signature/);
});

test("TASK 01 Integration: XLSX upload preserves SuppressionList & records ContactImportJob", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const tenant = await makeTempTenant("xlsx_int");
  try {
    await SuppressionList.create({
      companyId: tenant.company._id,
      email: "blocked@example.org",
      reason: "UNSUBSCRIBED",
      source: "user_unsub",
    });

    const contactController = require("../src/controllers/contactController");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Contacts");
    ws.addRow(["Name", "Email", "Phone", "City"]);
    ws.addRow(["Valid Lead", "valid@example.org", "9898989898", "Ahmedabad"]);
    ws.addRow(["Blocked User", "blocked@example.org", "9898989899", "Mumbai"]);
    ws.addRow(["Dup Row", "valid@example.org", "", "Ahmedabad"]);
    ws.addRow(["", "brokenemail", "12", ""]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    let responseStatus = 0;
    let responseBody = null;
    await contactController.importXlsx(
      {
        companyId: tenant.company._id,
        user: tenant.user,
        file: { originalname: "leads.xlsx", buffer: xlsxBuf },
        body: { sheetName: "Contacts", headerRowIndex: "1", nameCol: "0", emailCol: "1", phoneCol: "2" },
      },
      {
        status(code) { responseStatus = code; return this; },
        json(payload) { responseBody = payload; },
      }
    );

    assert.equal(responseStatus, 201);
    assert.equal(responseBody.data.newlyCreated, 2); // valid + blocked stored as OPTED_OUT
    assert.equal(responseBody.data.skippedInFile, 1);
    assert.equal(responseBody.data.failed, 1);
    assert.equal(responseBody.data.skippedSuppressed, 1);
    assert.ok(responseBody.data.jobId);

    const suppressedContact = await Contact.findOne({ companyId: tenant.company._id, email: "blocked@example.org" }).lean();
    assert.equal(suppressedContact.consentStatus, "OPTED_OUT", "Suppressed recipient MUST remain OPTED_OUT on re-import");
  } finally {
    await tenant.cleanup();
    await mongoose.disconnect();
  }
});

test("TASK 02: Recurring Campaign uniqueness under parallel ticks, SKIP_MISSED policy & dynamic re-evaluation", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const tenant = await makeTempTenant("rec");
  try {
    const c1 = await Contact.create({ companyId: tenant.company._id, createdBy: tenant.user._id, name: "Active User", email: "rec_active@example.org", consentStatus: "OPTED_IN" });
    const c2 = await Contact.create({ companyId: tenant.company._id, createdBy: tenant.user._id, name: "Suppressed User", email: "rec_supp@example.org", consentStatus: "OPTED_OUT" });
    assert.ok(c1 && c2);

    const pastDue = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000); // 4 days overdue (simulate server downtime)
    const master = await Campaign.create({
      campaignName: "Weekly Digest",
      companyId: tenant.company._id,
      createdBy: tenant.user._id,
      channel: "email",
      status: "COMPLETED",
      audienceFilter: { source: "ALL_CONTACTS", consentRequired: true },
      emailConfig: { subject: "Weekly Update", htmlMessage: "<p>Hello {{name}}</p>" },
      timezoneConfig: { mode: "CAMPAIGN_TZ", campaignTimezone: "America/New_York", fallbackTimezone: "America/New_York" },
      recurrence: {
        frequency: "DAILY",
        intervalDays: 1,
        startDate: pastDue,
        maxOccurrences: 3,
        occurrenceCount: 0,
        nextRunAt: pastDue,
        paused: false,
      },
    });

    // Simulate two simultaneous worker ticks racing to spawn next occurrence
    await Promise.all([processRecurringCampaigns(new Date()), processRecurringCampaigns(new Date())]);

    const children = await Campaign.find({ companyId: tenant.company._id, "recurrence.parentCampaignId": master._id }).lean();
    assert.equal(children.length, 1, "Simultaneous schedulers must spawn exactly ONE occurrence per due slot");
    assert.equal(children[0].metrics.totalRecipients, 1, "Dynamic audience re-evaluation excludes OPTED_OUT contacts");
    assert.equal(children[0].recurrence.occurrenceKey, `${master._id}:1`);

    const updatedMaster = await Campaign.findById(master._id).lean();
    assert.equal(updatedMaster.recurrence.occurrenceCount, 1);
    assert.ok(updatedMaster.recurrence.nextRunAt > new Date(), "SKIP_MISSED advances nextRunAt to strictly future window without backfilling 4 days");
  } finally {
    await tenant.cleanup();
    await mongoose.disconnect();
  }
});

test("TASK 03: IANA Timezone & Daylight Saving Time conversion preserves local send hour cleanly", () => {
  // Before US DST spring forward (2026-03-07 -> EST UTC-5) vs after (2026-03-09 -> EDT UTC-4)
  const beforeDstUtc = zonedLocalToUtc({ year: 2026, month: 3, day: 7, hour: 9, minute: 30 }, "America/New_York");
  const afterDstUtc = computeNextFutureOccurrence(beforeDstUtc, { frequency: "CUSTOM", intervalDays: 2 }, "America/New_York", beforeDstUtc);
  const partsAfter = getLocalDateTimeParts(afterDstUtc, "America/New_York");
  assert.equal(partsAfter.day, 9);
  assert.equal(partsAfter.hour, 9, "Local hour remains 09:30 across DST jump instead of drifting to 10:30");
  assert.equal(partsAfter.minute, 30);

  // Fallback resolution when contact has no timezone
  const tz = resolveContactTimezone({ timezone: "" }, { defaultTimezone: "Europe/London" }, { timezoneConfig: {} });
  assert.equal(tz, "Europe/London");

  // Recipient-local scheduled UTC time differs between Tokyo and New York for same local clock 10:00
  const ref = new Date("2026-06-15T00:00:00Z");
  const tokyoUtc = computeScheduledUtcForTimezone({ referenceDate: ref, campaignTimezone: "UTC", targetTimezone: "Asia/Tokyo", sendAtLocalTime: "10:00" });
  const nyUtc = computeScheduledUtcForTimezone({ referenceDate: ref, campaignTimezone: "UTC", targetTimezone: "America/New_York", sendAtLocalTime: "10:00" });
  assert.ok(tokyoUtc < nyUtc, "Asia/Tokyo 10:00 AM occurs earlier in UTC than America/New_York 10:00 AM");
});

test("TASK 04: Two-Factor Authentication enrollment, login challenge, replay guard, single-use recovery & session revocation", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const tenant = await makeTempTenant("2fa");
  try {
    // 1. Start enrollment & verify secret encrypted in DB
    const enrollment = await authService.startTwoFactorEnrollment(tenant.user);
    assert.ok(enrollment.qrDataUrl.startsWith("data:image/png;base64,"));
    assert.ok(enrollment.manualKey.length >= 16);

    const dbUserBeforeConfirm = await User.findById(tenant.user._id).select("+twoFactorPendingSecretEncrypted").lean();
    assert.notEqual(dbUserBeforeConfirm.twoFactorPendingSecretEncrypted, enrollment.manualKey, "Secret must be encrypted at rest");
    assert.equal(decryptSecret(dbUserBeforeConfirm.twoFactorPendingSecretEncrypted), enrollment.manualKey);

    // 2. Confirm enrollment with current TOTP
    const currentStep = Math.floor(Date.now() / 1000 / 30);
    const validTotp = computeHotp(enrollment.manualKey, currentStep, 6);
    const confirmRes = await authService.confirmTwoFactorEnrollment(tenant.user, validTotp);
    assert.equal(confirmRes.twoFactorEnabled, true);
    assert.equal(confirmRes.recoveryCodes.length, 8);

    // 3. Password login returns 2FA challenge WITHOUT accessToken
    const loginStep1 = await authService.login({ email: tenant.user.email, password: "StrongPass!123" });
    assert.equal(loginStep1.requiresTwoFactor, true);
    assert.ok(loginStep1.challengeToken);
    assert.equal(loginStep1.accessToken, undefined);

    // 4. TOTP replay protection rejects the exact same step code used in confirmation
    await assert.rejects(
      () => authService.verifyTwoFactorLogin({ challengeToken: loginStep1.challengeToken, code: validTotp }),
      /already used/
    );

    // 5. Recovery code works ONCE, then is rejected on reuse
    const oneRecoveryCode = confirmRes.recoveryCodes[0];
    const loginStep2 = await authService.verifyTwoFactorLogin({
      challengeToken: loginStep1.challengeToken,
      recoveryCode: oneRecoveryCode,
    });
    assert.ok(loginStep2.accessToken, "Valid single-use recovery code completes login");

    const loginRetry = await authService.login({ email: tenant.user.email, password: "StrongPass!123" });
    await assert.rejects(
      () => authService.verifyTwoFactorLogin({ challengeToken: loginRetry.challengeToken, recoveryCode: oneRecoveryCode }),
      /Invalid two-factor verification code/
    );

    // 6. Disable 2FA requires reauthentication & revokes all active RefreshTokens
    const secondRecovery = confirmRes.recoveryCodes[1];
    await authService.disableTwoFactor(tenant.user, { password: "StrongPass!123", recoveryCode: secondRecovery });
    const activeRefreshCount = await RefreshToken.countDocuments({ userId: tenant.user._id, revokedAt: null });
    assert.equal(activeRefreshCount, 0, "Disabling 2FA must revoke all existing refresh sessions");

    // Helper smoke check
    assert.equal(generateRecoveryCodes(4).plainCodes.length, 4);
  } finally {
    await tenant.cleanup();
    await mongoose.disconnect();
  }
});

test("TASK 05: Visual Workflow node coordinate persistence & circular workflow DAG rejection", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const tenant = await makeTempTenant("wf");
  try {
    const automationController = require("../src/controllers/automationController");
    let createdResp = null;
    await automationController.createWorkflow(
      {
        companyId: tenant.company._id,
        user: tenant.user,
        body: {
          name: "Visual XY Flow",
          trigger: { type: "MANUAL" },
          nodes: [
            { id: "n1", type: "TRIGGER", label: "Start", nextId: "n2", position: { x: 150, y: 50 } },
            { id: "n2", type: "IF_ELSE", label: "Check", trueNextId: "n3", falseNextId: "n4", position: { x: 150, y: 180 } },
            { id: "n3", type: "ADD_TAG", label: "Hot", nextId: null, position: { x: 40, y: 320 } },
            { id: "n4", type: "EXIT", label: "End", nextId: null, position: { x: 280, y: 320 } },
          ],
        },
      },
      { status() { return this; }, json(p) { createdResp = p; } }
    );
    const savedWf = createdResp.data.workflow;
    assert.equal(savedWf.nodes[2].position.x, 40);
    assert.equal(savedWf.nodes[1].trueNextId, "n3");
    assert.equal(savedWf.nodes[1].falseNextId, "n4");

    // Circular graph update must throw 400
    await assert.rejects(
      () => automationController.updateWorkflow({
        companyId: tenant.company._id,
        params: { id: savedWf._id },
        body: {
          nodes: [
            { id: "n1", type: "TRIGGER", nextId: "n2" },
            { id: "n2", type: "WAIT", nextId: "n1" }, // circular!
          ],
        },
      }, { json() {} }),
      /Circular workflow/
    );
  } finally {
    await tenant.cleanup();
    await mongoose.disconnect();
  }
});

test("TASK 06 & TASK 08: Valid XLSX/PDF binary exports, tenant isolation & integration status check", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const tenantA = await makeTempTenant("repA");
  const tenantB = await makeTempTenant("repB");
  try {
    await Campaign.create({
      campaignName: "Tenant A Private Campaign",
      companyId: tenantA.company._id,
      createdBy: tenantA.user._id,
      channel: "email",
      status: "COMPLETED",
      metrics: { totalRecipients: 10, successCount: 10, openCount: 4, clickCount: 2 },
    });

    // Tenant B report dataset MUST contain zero Tenant A campaigns
    const datasetB = await generateReportDataset(tenantB.company._id, "campaigns", {});
    assert.equal(datasetB.rows.some((r) => String(r[0]).includes("Tenant A Private Campaign")), false);

    const datasetA = await generateReportDataset(tenantA.company._id, "campaigns", {});
    assert.equal(datasetA.rows.length, 1);

    const xlsxBuf = Buffer.from(await buildReportXlsxBuffer(datasetA));
    assert.equal(xlsxBuf[0], 0x50);
    assert.equal(xlsxBuf[1], 0x4b);

    const pdfBuf = await buildReportPdfBuffer(datasetA);
    assert.equal(pdfBuf.subarray(0, 5).toString("utf8"), "%PDF-");

    // Integration status does not expose raw secret keys
    const readiness = await getIntegrationsReadinessStatus(tenantA.company._id);
    const serialized = JSON.stringify(readiness);
    assert.ok(readiness.crmBusiness);
    assert.ok(readiness.gyanviAi);
    assert.equal(serialized.includes(process.env.SMTP_PASS || "__NONE__"), false, "Secrets must never appear in readiness status");
  } finally {
    await tenantA.cleanup();
    await tenantB.cleanup();
    await mongoose.disconnect();
  }
});
