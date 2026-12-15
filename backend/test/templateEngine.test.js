const test = require("node:test");
const assert = require("node:assert/strict");
const { STARTER_TEMPLATES } = require("../src/services/templateSeedService");

test("starter templates contain balanced Email, WhatsApp, and Both templates", () => {
  assert.equal(STARTER_TEMPLATES.length, 6);

  const emailTemplates = STARTER_TEMPLATES.filter((t) => t.channelScope === "EMAIL");
  const waTemplates = STARTER_TEMPLATES.filter((t) => t.channelScope === "WHATSAPP");
  const bothTemplates = STARTER_TEMPLATES.filter((t) => t.channelScope === "BOTH");

  assert.equal(emailTemplates.length, 2, "Must contain 2 EMAIL templates");
  assert.equal(waTemplates.length, 2, "Must contain 2 WHATSAPP templates");
  assert.equal(bothTemplates.length, 2, "Must contain 2 BOTH templates");
});

test("starter templates have valid variable tags and non-empty content", () => {
  for (const tmpl of STARTER_TEMPLATES) {
    assert.ok(tmpl.name, "Template must have a name");
    assert.ok(tmpl.subject, "Template must have a subject");
    assert.ok(Array.isArray(tmpl.variables), "Template must have variables array");
    assert.ok(tmpl.variables.includes("name"), "Template variables must include 'name'");
    assert.ok(tmpl.variables.includes("company"), "Template variables must include 'company'");

    if (tmpl.channelScope === "WHATSAPP" || tmpl.channelScope === "BOTH") {
      assert.ok(tmpl.whatsappContent, "WhatsApp and Both templates must have whatsappContent");
      assert.ok(tmpl.whatsappContent.body, "whatsappContent must have a body text");
    }
    if (tmpl.channelScope === "EMAIL" || tmpl.channelScope === "BOTH") {
      assert.ok(tmpl.htmlContent && tmpl.htmlContent.length > 50, "Email and Both templates must have HTML content");
    }
  }
});
