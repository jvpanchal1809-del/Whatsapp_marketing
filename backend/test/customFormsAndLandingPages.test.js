const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const path = require("path");
const bcrypt = require("bcryptjs");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });
process.env.SMTP_SIMULATE_ONLY = "true";

const app = require("../src/app");
const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignLog = require("../src/models/CampaignLog");
const CampaignEvent = require("../src/models/CampaignEvent");
const FormDefinition = require("../src/models/FormDefinition");
const FormSubmission = require("../src/models/FormSubmission");
const LandingPage = require("../src/models/LandingPage");
const LandingPageEvent = require("../src/models/LandingPageEvent");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const WorkflowExecution = require("../src/models/WorkflowExecution");
const RefreshToken = require("../src/models/RefreshToken");

function requestRaw(baseUrl, method, urlPath, token, body = null) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(`${baseUrl}${urlPath}`);
    const payload = body !== null ? JSON.stringify(body) : null;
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
          Origin: baseUrl,
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          let parsedJson = null;
          try {
            parsedJson = JSON.parse(data);
          } catch {
            parsedJson = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text: data, json: parsedJson });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function createTenant(prefix) {
  const suffix = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const company = await Company.create({ name: `FormTest ${suffix}`, status: "ACTIVE" });
  const passwordHash = await bcrypt.hash("FormPass123!", 10);
  const owner = await User.create({
    name: `Owner ${suffix}`,
    email: `owner_${suffix}@test.gitakshmi.local`,
    phone: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    passwordHash,
    role: "COMPANY_OWNER",
    companyId: company._id,
    status: "ACTIVE",
  });
  return {
    company,
    owner,
    password: "FormPass123!",
    async cleanup() {
      await Promise.all([
        WorkflowExecution.deleteMany({ companyId: company._id }),
        AutomationWorkflow.deleteMany({ companyId: company._id }),
        LandingPageEvent.deleteMany({ companyId: company._id }),
        FormSubmission.deleteMany({ companyId: company._id }),
        LandingPage.deleteMany({ companyId: company._id }),
        FormDefinition.deleteMany({ companyId: company._id }),
        CampaignEvent.deleteMany({ companyId: company._id }),
        CampaignLog.deleteMany({ companyId: company._id }),
        Campaign.deleteMany({ companyId: company._id }),
        Contact.deleteMany({ companyId: company._id }),
        RefreshToken.deleteMany({ userId: owner._id }),
        User.deleteMany({ companyId: company._id }),
        Company.deleteOne({ _id: company._id }),
      ]);
    },
  };
}

test("Custom Form Builder, Visual + Custom HTML Landing Pages, Full Tracking Funnel, Attribution, Automation Trigger & Security", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const tenantA = await createTenant("a");
  const tenantB = await createTenant("b");

  try {
    const loginA = await requestRaw(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: tenantA.owner.email,
      password: tenantA.password,
    });
    assert.equal(loginA.status, 200);
    const tokenA = loginA.json.data.accessToken;

    const loginB = await requestRaw(baseUrl, "POST", "/api/v1/auth/login", null, {
      email: tenantB.owner.email,
      password: tenantB.password,
    });
    assert.equal(loginB.status, 200);
    const tokenB = loginB.json.data.accessToken;

    // 1. Create workflow listening on FORM_SUBMITTED
    const wf = await AutomationWorkflow.create({
      companyId: tenantA.company._id,
      createdBy: tenantA.owner._id,
      name: "Form Lead Welcome",
      status: "PUBLISHED",
      trigger: { type: "FORM_SUBMITTED", config: {} },
      nodes: [
        { id: "n1", type: "ADD_TAG", label: "Tag Form", config: { tag: "auto-enrolled" }, nextId: "n2" },
        { id: "n2", type: "EXIT", label: "Done", config: {}, nextId: null },
      ],
    });

    // 2. Create Custom Form with diverse fields & reject unsafe redirectUrl
    const createFormRes = await requestRaw(baseUrl, "POST", "/api/v1/lead-forms/forms", tokenA, {
      name: "Enterprise SAP Custom Form",
      title: "Book Technical Consultation",
      description: "Tell us about your ERP landscape.",
      groupName: "SAP Qualified",
      tagsToApply: ["sap-inquiry", "landing-funnel"],
      submitAction: "REDIRECT",
      redirectUrl: "javascript:alert(1)", // unsafe redirect must be sanitized
      fields: [
        { key: "name", label: "Full Name", type: "text", required: true, width: "half", mapTo: "standard" },
        { key: "email", label: "Business Email", type: "email", required: true, width: "half", mapTo: "standard" },
        { key: "module", label: "SAP Module", type: "select", options: ["SAP MM", "SAP S/4HANA", "SAP BTP"], required: true, width: "full", mapTo: "customField" },
        { key: "urgency", label: "Go-Live Urgency", type: "radio", options: ["Immediate", "Q1"], required: false, width: "full", mapTo: "customField" },
        { key: "notes", label: "Requirements", type: "textarea", required: false, width: "full", mapTo: "customField" },
      ],
      theme: {
        primaryColor: "#0f766e",
        buttonBgColor: "#0f766e",
        buttonTextColor: "#ffffff",
        submitButtonText: "Request SAP Consultation",
      },
    });
    assert.equal(createFormRes.status, 201);
    const customForm = createFormRes.json.data.form;
    assert.equal(customForm.redirectUrl, "", "javascript: redirectUrl must be blocked");
    assert.equal(customForm.fields.length, 5);

    // 3. Hosted standalone form HTML + Embed JS
    const liveFormView = await requestRaw(baseUrl, "GET", `/api/public/forms/${customForm.slug}/view`, null);
    assert.equal(liveFormView.status, 200);
    assert.ok(liveFormView.text.includes("Request SAP Consultation"));
    assert.ok(liveFormView.text.includes('name="module"'));

    const embedJsRes = await requestRaw(baseUrl, "GET", `/api/public/forms/${customForm.slug}/embed.js`, null);
    assert.equal(embedJsRes.status, 200);
    assert.ok(embedJsRes.text.includes(`data-gaxis-form="${customForm.slug}"`));

    // 4. Visual Landing Page with custom sections linked to Custom Form
    const visualPageRes = await requestRaw(baseUrl, "POST", "/api/v1/lead-forms/landing-pages", tokenA, {
      name: "SAP MM Cloud Page",
      builderMode: "VISUAL_BLOCKS",
      formId: customForm._id,
      sections: [
        { type: "HERO", visible: true, headline: "Modernize SAP MM", subheadline: "Cut procurement lag by 40%", primaryCtaLabel: "Book Live Walkthrough" },
        { type: "FEATURES_GRID", visible: true, heading: "Capabilities", items: [{ title: "Fast Rollout", description: "4-week deployment" }] },
        { type: "FORM_SECTION", visible: true, heading: "Get Started" },
      ],
    });
    assert.equal(visualPageRes.status, 201);
    const visualPage = visualPageRes.json.data.page;

    // 5. Custom HTML Landing Page strips <script> XSS and mounts {{LEAD_FORM}}
    const customHtmlRes = await requestRaw(baseUrl, "POST", "/api/v1/lead-forms/landing-pages", tokenA, {
      name: "Custom HTML Studio Offer",
      builderMode: "CUSTOM_HTML",
      formId: customForm._id,
      customHtml: `<div class="hero"><h1>Custom Offer</h1><script>alert("xss")</script>{{LEAD_FORM}}</div>`,
      customCss: `.hero { padding: 20px; }`,
    });
    assert.equal(customHtmlRes.status, 201);
    const customHtmlPage = customHtmlRes.json.data.page;
    const renderCustomHtml = await requestRaw(baseUrl, "GET", `/api/public/pages/${customHtmlPage.slug}`, null);
    assert.equal(renderCustomHtml.status, 200);
    assert.ok(!renderCustomHtml.text.includes('alert("xss")'), "Stored <script> tags in customHtml must be stripped");
    assert.ok(renderCustomHtml.text.includes('name="module"'), "{{LEAD_FORM}} must render dynamic custom form fields");

    // 6. Cross-tenant guard: Tenant B cannot attach Tenant A's formId
    const crossTenantPage = await requestRaw(baseUrl, "POST", "/api/v1/lead-forms/landing-pages", tokenB, {
      name: "Tenant B Hijack Attempt",
      formId: customForm._id,
    });
    assert.equal(crossTenantPage.status, 404);

    // 7. Create a CampaignLog to test ?t= campaign attribution across Landing Page & Form Submit
    const camp = await Campaign.create({
      campaignName: "Attr Campaign",
      companyId: tenantA.company._id,
      createdBy: tenantA.owner._id,
      channel: "email",
      status: "COMPLETED",
    });
    const campContact = await Contact.create({
      companyId: tenantA.company._id,
      createdBy: tenantA.owner._id,
      name: "Vikram Lead",
      email: "vikram.funnel@example.com",
      phone: "+919800112233",
      consentStatus: "OPTED_IN",
    });
    const trackingToken = `tk_funnel_${Date.now()}`;
    await CampaignLog.create({
      campaignId: camp._id,
      companyId: tenantA.company._id,
      recipientId: campContact._id,
      channel: "email",
      recipientEmail: campContact.email,
      recipientName: campContact.name,
      trackingToken,
      status: "SENT",
      deliveryState: "SMTP_ACCEPTED",
    });

    // 8. Visit Visual Landing Page + simulate client tracking events + form submission
    const visitPage = await requestRaw(baseUrl, "GET", `/api/public/pages/${visualPage.slug}?utm_source=email&utm_medium=blast&utm_campaign=sap_mm&t=${trackingToken}`, null);
    assert.equal(visitPage.status, 200);
    assert.ok(visitPage.text.includes('Modernize SAP MM'));
    assert.ok(visitPage.text.includes('name="module"'));

    const visitorId = "vis_test_1";
    // Client PAGE_VIEW with skipVisitIncrement=true (already counted server render once)
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "PAGE_VIEW",
      landingPageId: visualPage._id,
      visitorId,
      sessionId: "sess_1",
      trackingToken,
      skipVisitIncrement: true,
      utmSource: "email",
    });
    // Repeat PAGE_VIEW same visitorId -> uniqueVisitorsCount stays 1
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "PAGE_VIEW",
      landingPageId: visualPage._id,
      visitorId,
      sessionId: "sess_1b",
      skipVisitIncrement: true,
    });
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "CTA_CLICK",
      landingPageId: visualPage._id,
      visitorId,
      trackingToken,
      ctaLabel: "Book Live Walkthrough",
      ctaTargetUrl: "#form-section",
      sectionType: "HERO",
    });
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "FORM_VIEW",
      landingPageId: visualPage._id,
      formId: customForm._id,
      visitorId,
    });
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "FORM_START",
      landingPageId: visualPage._id,
      formId: customForm._id,
      visitorId,
    });
    await requestRaw(baseUrl, "POST", "/api/public/pages/track", null, {
      eventType: "PAGE_EXIT",
      landingPageId: visualPage._id,
      visitorId,
      timeOnPageSec: 42,
      scrollDepthPct: 75,
    });

    // Dynamic required field enforcement
    const missingModule = await requestRaw(baseUrl, "POST", `/api/public/forms/${customForm.slug}/submit`, null, {
      data: { name: "Vikram Lead", email: "vikram.funnel@example.com" },
    });
    assert.equal(missingModule.status, 400, "Missing required custom select field must return 400");

    // Full valid submission with formula injection attempt in notes
    const submitOk = await requestRaw(baseUrl, "POST", `/api/public/forms/${customForm.slug}/submit`, null, {
      landingPageId: visualPage._id,
      visitorId,
      sessionId: "sess_1",
      trackingToken,
      utmSource: "email",
      utmMedium: "blast",
      utmCampaign: "sap_mm",
      data: {
        name: "Vikram Lead",
        email: "vikram.funnel@example.com",
        module: "SAP MM",
        urgency: "Immediate",
        notes: "=CMD|' /C calc'!A0",
      },
      consentGiven: true,
    });
    assert.equal(submitOk.status, 201);

    // Wait briefly for fire-and-forget workflow/conversion hooks
    await new Promise((r) => setTimeout(r, 300));

    // Verify DB assertions
    const [updatedPage, updatedForm, updatedContact, updatedLog, convEvents, wfExecs] = await Promise.all([
      LandingPage.findById(visualPage._id).lean(),
      FormDefinition.findById(customForm._id).lean(),
      Contact.findById(campContact._id).lean(),
      CampaignLog.findOne({ trackingToken }).lean(),
      CampaignEvent.find({ companyId: tenantA.company._id, eventType: "CONVERSION" }).lean(),
      WorkflowExecution.find({ companyId: tenantA.company._id, workflowId: wf._id }).lean(),
    ]);

    assert.equal(updatedPage.visitsCount, 1);
    assert.equal(updatedPage.uniqueVisitorsCount, 1);
    assert.equal(updatedPage.ctaClicksCount, 1);
    assert.equal(updatedPage.conversionsCount, 1);
    assert.equal(updatedPage.avgTimeOnPageSec, 42);
    assert.equal(updatedPage.avgScrollDepthPct, 75);

    assert.equal(updatedForm.viewsCount, 1);
    assert.equal(updatedForm.startsCount, 1);
    assert.equal(updatedForm.submissionsCount, 1);

    assert.ok(updatedContact.groups.includes("SAP Qualified"));
    assert.ok(updatedContact.tags.includes("sap-inquiry"));
    assert.equal(updatedContact.customFields?.module, "SAP MM");
    assert.ok(updatedLog.journeyEvents.some((e) => e.eventType === "FORM_SUBMIT"));
    assert.equal(convEvents.length, 1);
    assert.equal(wfExecs.length, 1, "FORM_SUBMITTED workflow should auto-enroll contact");

    // 9. Analytics endpoint + CSV formula-injection neutralization
    const analyticsRes = await requestRaw(baseUrl, "GET", "/api/v1/lead-forms/analytics", tokenA);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.json.data.campaignAttributedCount, 1);
    assert.equal(analyticsRes.json.data.topCtas[0].label, "Book Live Walkthrough");
    assert.equal(analyticsRes.json.data.utmBreakdown[0].source, "email");

    const exportRes = await requestRaw(baseUrl, "GET", `/api/v1/lead-forms/forms/${customForm._id}/submissions/export`, tokenA);
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.text.includes("'=CMD"), "Formula characters in CSV export must be neutralized");
  } finally {
    await Promise.all([tenantA.cleanup(), tenantB.cleanup()]);
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
});
