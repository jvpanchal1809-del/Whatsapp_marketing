const test = require("node:test");
const assert = require("node:assert/strict");
const { validateLeadInput, validateTaskInput } = require("../src/controllers/crmController");

const validId = "507f1f77bcf86cd799439011";

test("lead input validates company contact, stage, value, and assignment fields", () => {
  assert.deepEqual(validateLeadInput({
    contactId: validId,
    title: "Website enquiry",
    notes: "Follow up next week",
    stage: "QUALIFIED",
    value: "1200",
    assignedAgentId: validId,
  }), {
    contactId: validId,
    title: "Website enquiry",
    notes: "Follow up next week",
    stage: "QUALIFIED",
    value: 1200,
    assignedAgentId: validId,
  });
  assert.throws(() => validateLeadInput({
    contactId: validId,
    title: "Invalid stage",
    stage: "ON_HOLD",
  }), { statusCode: 400, message: /Lead stage must be one of/ });
  assert.throws(() => validateLeadInput({
    contactId: validId,
    title: "Invalid value",
    value: -1,
  }), { statusCode: 400, message: /Lead value must be between/ });
  assert.throws(() => validateLeadInput({
    contactId: "not-an-id",
    title: "Invalid contact",
  }), { statusCode: 400, message: /Contact must be a valid ID/ });
});

test("task input validates dates, statuses, and optional lead links", () => {
  const task = validateTaskInput({
    title: "Call customer",
    notes: "Discuss requested quote",
    leadId: validId,
    dueAt: "2026-11-15T10:00:00.000Z",
  });
  assert.equal(task.title, "Call customer");
  assert.equal(task.leadId, validId);
  assert.equal(task.status, "OPEN");
  assert.equal(task.dueAt.toISOString(), "2026-11-15T10:00:00.000Z");
  assert.throws(() => validateTaskInput({ title: "Bad date", dueAt: "soon" }), {
    statusCode: 400,
    message: "Task due date must be a valid date.",
  });
  assert.throws(() => validateTaskInput({ title: "Bad status", status: "BLOCKED" }), {
    statusCode: 400,
    message: /Task status must be one of/,
  });
  assert.deepEqual(validateTaskInput({ status: "COMPLETED" }, { partial: true }), { status: "COMPLETED" });
});

test("CRM access filters always scope company and restrict agents to assigned records", () => {
  const { accessFilter } = require("../src/controllers/crmController");
  const companyId = "507f191e810c19729de860ea";
  const agentId = "507f1f77bcf86cd799439011";
  assert.deepEqual(accessFilter({ companyId, user: { role: "AGENT", _id: agentId } }), {
    companyId,
    archivedAt: null,
    assignedAgentId: agentId,
  });
  assert.deepEqual(accessFilter({ companyId, user: { role: "COMPANY_OWNER" } }), {
    companyId,
    archivedAt: null,
  });
});
