import fs from "fs";
import path from "path";
import http from "http";
import os from "os";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { chromium } = require("playwright-core");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ContactImportJob = require("../src/models/ContactImportJob");
const Campaign = require("../src/models/Campaign");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const RefreshToken = require("../src/models/RefreshToken");
const AuditLog = require("../src/models/AuditLog");

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

function findBrowserExecutable() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function runBrowserAudit() {
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    console.error("BROWSER_UNAVAILABLE: No Chromium/Edge executable found.");
    process.exit(2);
  }

  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const suffix = Date.now();
  const testEmail = `qa_owner_${suffix}@gitakshmi.test`;
  const testAgentEmail = `qa_agent_${suffix}@gitakshmi.test`;
  const testPassword = "QaAuditPassword123!";
  const pwHash = await bcrypt.hash(testPassword, 10);

  const company = await Company.create({
    name: `QA Audit Co ${suffix}`,
    status: "ACTIVE",
    defaultTimezone: "Asia/Kolkata",
  });
  const owner = await User.create({
    name: "QA Owner",
    email: testEmail,
    phone: "+919998887776",
    passwordHash: pwHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });
  const agent = await User.create({
    name: "QA Agent",
    email: testAgentEmail,
    phone: "+919998887775",
    passwordHash: pwHash,
    role: "AGENT",
    companyId: company._id,
    status: "ACTIVE",
  });

  await Contact.create([
    {
      companyId: company._id,
      createdBy: owner._id,
      name: "QA Prospect",
      email: `prospect_${suffix}@example.com`,
      phone: "+919876500001",
      consentStatus: "OPTED_IN",
      leadScore: 45,
      leadCategory: "WARM",
    },
    {
      companyId: company._id,
      createdBy: owner._id,
      name: "Second QA Lead",
      email: `second_${suffix}@example.com`,
      phone: "+919876500002",
      consentStatus: "OPTED_IN",
    },
  ]);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const screenshotDir = path.resolve(__dirname, "../../docs/qa-screenshots");
  const tempUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-browser-audit-"));

  let browser = null;
  const consoleErrors = [];
  const pageErrors = [];
  const apiErrors = [];
  const results = [];

  try {
    // Retry at most twice on startup (Playwright creates an isolated profile cleanly via newContext)
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        browser = await chromium.launch({
          executablePath,
          headless: true,
          args: ["--no-sandbox", "--disable-gpu"],
        });
        break;
      } catch (err) {
        if (attempt === 2) throw err;
      }
    }

    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 820 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push({ url: page.url(), text: msg.text() });
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push({ url: page.url(), message: err.message });
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        apiErrors.push({ url: res.url(), status: res.status() });
      }
    });

    const recordCheck = async (moduleName, fn) => {
      try {
        await fn();
        results.push({ module: moduleName, status: "PASS" });
      } catch (err) {
        fs.mkdirSync(screenshotDir, { recursive: true });
        const shotPath = path.join(screenshotDir, `${moduleName.replace(/[^a-z0-9]/gi, "_")}.png`);
        await page.screenshot({ path: shotPath, fullPage: true }).catch(() => {});
        results.push({ module: moduleName, status: "FAIL", error: err.message, screenshot: shotPath });
      }
    };

    // 1. Login via real Login form
    await recordCheck("Login Flow", async () => {
      await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
      await page.fill("#email", testEmail);
      await page.fill("#password", testPassword);
      await page.click('button[type="submit"]');
      await page.waitForURL("**/dashboard", { timeout: 10000 });
      await page.waitForSelector("main", { timeout: 10000 });
    });

    // 2. Dashboard Command Center
    const shotsDir = path.resolve(__dirname, "../../docs/screenshots");
    fs.mkdirSync(shotsDir, { recursive: true });
    await recordCheck("Dashboard", async () => {
      await page.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      const text = await page.textContent("body");
      if (!text || text.trim().length < 40) throw new Error("Dashboard rendered blank content");
      await page.screenshot({ path: path.join(shotsDir, "dashboard.png"), fullPage: true });
    });

    // 3. Contacts + Import (.csv / .xlsx accept + History button) + Segments
    await recordCheck("Contacts & XLSX Import UI", async () => {
      await page.goto(`${baseUrl}/contacts?tab=All%20Contacts`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      await page.goto(`${baseUrl}/contacts?tab=Import%20Contacts`, { waitUntil: "networkidle" });
      const acceptAttr = await page.getAttribute('input[type="file"]', "accept");
      if (!acceptAttr || !acceptAttr.includes(".xlsx")) {
        throw new Error(`Expected .xlsx in file input accept attribute, got: ${acceptAttr}`);
      }
      await page.click('button:has-text("Import History")');
      await page.waitForSelector('text=Recent Contact Import Jobs', { timeout: 5000 });
      await page.goto(`${baseUrl}/contacts?tab=Segments%20%26%20Suppression`, { waitUntil: "networkidle" });
    });

    // 4. Campaigns + Create Wizard (Recurrence & IANA Timezone UI)
    await recordCheck("Campaigns & Recurring/Timezone Wizard", async () => {
      await page.goto(`${baseUrl}/campaigns`, { waitUntil: "networkidle" });
      await page.click('button:has-text("Calendar View")');
      await page.goto(`${baseUrl}/campaigns/create`, { waitUntil: "networkidle" });
      await page.fill('input[placeholder*="Summer Promotional Offer"]', 'QA Campaign Test');
      await page.click('button:has-text("Continue to Audience")');
      await page.waitForTimeout(200);
      await page.selectOption('.wizard-step-content select', 'SELECTED_CONTACTS');
      await page.waitForSelector('input[aria-label="Search contacts to select"]', { timeout: 5000 });
      await page.waitForTimeout(400);
      const pickerCheckboxes = page.locator('.wizard-step-content label input[type="checkbox"]').filter({ hasNot: page.locator('[disabled]') });
      // Click first individual contact checkbox in the picker (avoid clicking the consent checkbox outside the picker)
      await page.locator('.wizard-step-content div[style*="overflow-y"] input[type="checkbox"]').first().click();
      await page.waitForTimeout(350);
      const checkedCount = await page.locator('.wizard-step-content div[style*="overflow-y"] input[type="checkbox"]:checked').count();
      if (checkedCount !== 1) {
        throw new Error(`Expected exactly 1 checkbox selected when clicking 1 contact, saw ${checkedCount}`);
      }
      await page.click('button:has-text("Continue to Message")');
      await page.waitForTimeout(200);
      const subjInput = page.locator('input[placeholder*="Exclusive"]').first();
      if (await subjInput.count() > 0) await subjInput.fill("QA Test Subject");
      const htmlBox = page.locator('textarea').first();
      if (await htmlBox.count() > 0) await htmlBox.fill("<p>Hello QA</p>");
      await page.click('button:has-text("Continue to Review")');
      await page.waitForTimeout(300);
      const html = await page.content();
      if (!html.includes("Recurring Schedule") || !html.includes("Timezone Mode")) {
        throw new Error("Missing Recurring Schedule or Timezone Mode controls in Campaign Wizard Step 4");
      }
    });

    // 5. Templates Studio
    await recordCheck("Template Studio", async () => {
      await page.goto(`${baseUrl}/templates`, { waitUntil: "networkidle" });
      const text = await page.textContent("body");
      if (!text.includes("Template")) throw new Error("Template Studio did not render");
    });

    // 6. Visual Automation Builder (React Flow Canvas)
    await recordCheck("Visual Automation Builder (React Flow)", async () => {
      await page.goto(`${baseUrl}/automation`, { waitUntil: "networkidle" });
      await page.fill('input[placeholder="New workflow name..."]', 'QA Visual Flow');
      await page.click('button:has-text("Create Draft Workflow")');
      await page.waitForSelector('.react-flow', { timeout: 8000 });
      const nodeCount = await page.locator('.react-flow__node').count();
      if (nodeCount < 2) throw new Error(`Expected starter React Flow nodes >= 2, saw ${nodeCount}`);
      await page.click('button:has-text("+ Send Email")');
      const nodeCountAfter = await page.locator('.react-flow__node').count();
      if (nodeCountAfter <= nodeCount) throw new Error("Adding node to React Flow canvas did not increase nodes");
      await page.click('button:has-text("Save Draft")');
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(shotsDir, "automation_studio.png"), fullPage: true });
    });

    // 7. A/B Testing Wizard Check + Enhanced Workspace Modules
    await recordCheck("A/B Testing Wizard & Studio", async () => {
      await page.goto(`${baseUrl}/ab-tests`, { waitUntil: "networkidle" });
      await page.click('button:has-text("New Experiment")');
      await page.waitForSelector('input#ab-name', { timeout: 5000 });
      await page.screenshot({ path: path.join(shotsDir, "ab_testing_wizard.png"), fullPage: true });
      await page.keyboard.press('Escape');
    });

    for (const [label, routePath, shotName] of [
      ["Forms & Landing Pages", "/forms", "forms_studio.png"],
      ["Unified Reply Inbox", "/email-inbox", "unified_inbox.png"],
      ["Conversations", "/conversations", null],
      ["Gyanvi AI Studio", "/ai", "gyanvi_ai_studio.png"],
      ["Deliverability Center", "/deliverability", "deliverability_center.png"],
    ]) {
      await recordCheck(label, async () => {
        await page.goto(`${baseUrl}${routePath}`, { waitUntil: "networkidle" });
        const len = (await page.textContent("body"))?.trim().length || 0;
        if (len < 30) throw new Error(`${label} rendered empty body`);
        if (shotName) await page.screenshot({ path: path.join(shotsDir, shotName), fullPage: true });
      });
    }

    // 8. Reports & Binary Excel / PDF Downloads + Recharts Check
    await recordCheck("Reports & Binary XLSX/PDF Export", async () => {
      await page.goto(`${baseUrl}/reports`, { waitUntil: "networkidle" });
      await page.waitForSelector('button:has-text("Export")', { timeout: 5000 });
      await page.screenshot({ path: path.join(shotsDir, "reports_intelligence.png"), fullPage: true });
      await page.click('button:has-text("Export")');
      const [xlsxDl] = await Promise.all([
        page.waitForEvent("download", { timeout: 10000 }),
        page.click('button:has-text("Export Excel (.xlsx)")'),
      ]);
      const xlsxPath = await xlsxDl.path();
      const xlsxBuf = fs.readFileSync(xlsxPath);
      if (xlsxBuf[0] !== 0x50 || xlsxBuf[1] !== 0x4b) {
        throw new Error("Downloaded XLSX file lacks valid PK signature");
      }

      await page.click('button:has-text("Export")');
      const [pdfDl] = await Promise.all([
        page.waitForEvent("download", { timeout: 10000 }),
        page.click('button:has-text("Export PDF (.pdf)")'),
      ]);
      const pdfPath = await pdfDl.path();
      const pdfHead = fs.readFileSync(pdfPath).subarray(0, 5).toString("utf8");
      if (pdfHead !== "%PDF-") {
        throw new Error(`Downloaded PDF lacked %PDF- signature, got ${pdfHead}`);
      }
    });

    // 9. Admin Ops & Integration Readiness
    await recordCheck("Ops & Integrations Readiness", async () => {
      await page.goto(`${baseUrl}/ops`, { waitUntil: "networkidle" });
      await page.click('button:has-text("Integrations Readiness")');
      await page.waitForSelector('text=CRM_Business Lead Sync', { timeout: 5000 });
      await page.waitForSelector('text=Gyanvi AI Marketing Intelligence', { timeout: 5000 });
    });

    // 10. Account Security & 2FA Settings UI
    await recordCheck("Account Security & 2FA Settings", async () => {
      await page.goto(`${baseUrl}/security`, { waitUntil: "networkidle" });
      await page.waitForSelector('text=Two-Factor Authentication', { timeout: 5000 });
      await page.click('button:has-text("Set up 2FA")');
      await page.waitForSelector('img[alt="2FA QR Code"]', { timeout: 5000 });
    });

    // 11. Role Restriction Check (AGENT cannot open /ops — AccessDenied rendered, AdminOps hidden)
    await recordCheck("Role Restriction (AGENT blocked from /ops)", async () => {
      const agentCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const agentPage = await agentCtx.newPage();
      await agentPage.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
      await agentPage.fill("#email", testAgentEmail);
      await agentPage.fill("#password", testPassword);
      await agentPage.click('button[type="submit"]');
      await agentPage.waitForURL("**/inbox", { timeout: 10000 });
      await agentPage.goto(`${baseUrl}/ops`, { waitUntil: "networkidle" });
      const opsBody = await agentPage.textContent("body");
      if (opsBody.includes("System Ops, Security & Webhooks") || opsBody.includes("Emergency Pause Campaigns")) {
        throw new Error("AGENT role was unexpectedly permitted to view AdminOpsPage content");
      }
      await agentCtx.close();
    });

    console.log(
      JSON.stringify(
        {
          browserExecutable: executablePath,
          totalModules: results.length,
          passed: results.filter((r) => r.status === "PASS").length,
          failed: results.filter((r) => r.status === "FAIL").length,
          consoleErrorCount: consoleErrors.length,
          pageErrorCount: pageErrors.length,
          api5xxCount: apiErrors.length,
          results,
          consoleErrors,
          pageErrors,
          apiErrors,
        },
        null,
        2
      )
    );

    const anyFailed = results.some((r) => r.status === "FAIL") || pageErrors.length > 0 || apiErrors.length > 0;
    process.exitCode = anyFailed ? 1 : 0;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    await Promise.all([
      AutomationWorkflow.deleteMany({ companyId: company._id }).catch(() => {}),
      ContactImportJob.deleteMany({ companyId: company._id }).catch(() => {}),
      Contact.deleteMany({ companyId: company._id }).catch(() => {}),
      Campaign.deleteMany({ companyId: company._id }).catch(() => {}),
      RefreshToken.deleteMany({ userId: { $in: [owner._id, agent._id] } }).catch(() => {}),
      AuditLog.deleteMany({ companyId: company._id }).catch(() => {}),
      User.deleteMany({ companyId: company._id }).catch(() => {}),
      Company.deleteOne({ _id: company._id }).catch(() => {}),
    ]);
    await mongoose.disconnect().catch(() => {});
    fs.rmSync(tempUserDir, { recursive: true, force: true });
  }
}

runBrowserAudit().catch((err) => {
  console.error("BROWSER AUDIT CRASH:", err);
  process.exit(1);
});
