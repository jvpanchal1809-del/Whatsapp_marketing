const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Lead = require("../src/models/Lead");
const AutomationWorkflow = require("../src/models/AutomationWorkflow");
const WorkflowExecution = require("../src/models/WorkflowExecution");
const LeadScoreRule = require("../src/models/LeadScoreRule");
const { enrollContactInWorkflow, advanceExecution } = require("../src/services/automationEngineService");
const { computeAbTestConfidence, splitAbAudience } = require("../src/services/abTestService");
const { applyBehavioralScore, classifyLeadCategory, inferProductInterest } = require("../src/services/leadScoringService");

test("Phase 09: A/B testing statistical confidence detects insufficient data, inconclusive splits, and true winners", () => {
  const lowSample = computeAbTestConfidence({ sentA: 10, winsA: 5, sentB: 10, winsB: 1 });
  assert.equal(lowSample.insufficientData, true);
  assert.equal(lowSample.winnerSuggestion, "INCONCLUSIVE");

  const clearWinner = computeAbTestConfidence({ sentA: 200, winsA: 60, sentB: 200, winsB: 15 });
  assert.equal(clearWinner.insufficientData, false);
  assert.equal(clearWinner.winnerSuggestion, "A");
  assert.ok(clearWinner.confidencePct >= 95);

  const list = Array.from({ length: 100 }, (_, i) => ({ email: `u${i}@example.com` }));
  const { groupA, groupB, holdout } = splitAbAudience(list, 20);
  assert.equal(groupA.length + groupB.length + holdout.length, 100);
  assert.equal(groupA.length, 10);
  assert.equal(groupB.length, 10);
});

test("Phase 08 & 10 E2E: Workflow DAG execution with IF_ELSE/WAIT + Behavioral Lead Scoring & Product Intelligence", async () => {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();
  const suffix = Date.now();

  let contact = null;
  let wf = null;

  try {
    contact = await Contact.create({
      companyId: company._id,
      createdBy: owner._id,
      name: "Automation Prospect",
      email: `p8-${suffix}@example.org`,
      consentStatus: "OPTED_IN",
      leadScore: 0,
    });

    // Phase 10: Bot traffic must NOT inflate lead score
    const botRes = await applyBehavioralScore(company._id, contact._id, "CLICK", {
      humanConfidence: "BOT_SUSPECTED",
      urlOrLabel: "https://gitakshmi.com/sap-ams",
    });
    assert.equal(botRes, null);

    // Real high-confidence clicks & conversion update score + infer SAP AMS & Business CRM interests
    await applyBehavioralScore(company._id, contact._id, "CLICK", {
      humanConfidence: "HIGH",
      urlOrLabel: "https://gitakshmi.com/sap-ams-services",
    });
    const scored = await applyBehavioralScore(company._id, contact._id, "CONVERSION", {
      humanConfidence: "HIGH",
      urlOrLabel: "SAP Demo Requested",
    });
    assert.ok(scored.leadScore >= 45);
    assert.ok(["HOT", "HIGH_INTENT"].includes(scored.leadCategory));
    assert.ok(scored.productInterests.includes("SAP AMS"));
    assert.equal(classifyLeadCategory(10), "PASSIVE");
    assert.equal(inferProductInterest("Gitakshmi HRMS payroll"), "Gitakshmi HRMS");

    // Phase 08: Workflow with TRIGGER -> IF_ELSE (leadScore >= 30) -> ADD_TAG -> WAIT
    wf = await AutomationWorkflow.create({
      companyId: company._id,
      createdBy: owner._id,
      name: `P8 Flow ${suffix}`,
      status: "PUBLISHED",
      trigger: { type: "MANUAL" },
      nodes: [
        { id: "n1", type: "TRIGGER", label: "Start", nextId: "n2" },
        { id: "n2", type: "IF_ELSE", label: "Score Check", config: { field: "leadScore", operator: "gte", value: 30 }, trueNextId: "n3", falseNextId: "n5" },
        { id: "n3", type: "ADD_TAG", label: "Tag Qualified", config: { tag: "p8-qualified" }, nextId: "n4" },
        { id: "n4", type: "WAIT", label: "Wait 5m", config: { minutes: 5 }, nextId: "n5" },
        { id: "n5", type: "EXIT", label: "Exit", nextId: null },
      ],
    });

    const enroll = await enrollContactInWorkflow(wf._id, contact._id, company._id);
    assert.equal(enroll.enrolled, true);

    const exec = await advanceExecution(enroll.execution);
    assert.equal(exec.status, "WAITING");
    assert.equal(exec.currentNodeId, "n5");

    const updatedContact = await Contact.findById(contact._id).lean();
    assert.ok(updatedContact.tags.includes("p8-qualified"));

    // Duplicate enrollment must be blocked when allowReentry = false
    const dupEnroll = await enrollContactInWorkflow(wf._id, contact._id, company._id);
    assert.equal(dupEnroll.enrolled, false);
  } finally {
    if (contact) {
      await Lead.deleteMany({ companyId: company._id, contactId: contact._id });
      await WorkflowExecution.deleteMany({ contactId: contact._id });
      await Contact.deleteOne({ _id: contact._id });
    }
    if (wf) await AutomationWorkflow.deleteOne({ _id: wf._id });
    await mongoose.disconnect();
  }
});
