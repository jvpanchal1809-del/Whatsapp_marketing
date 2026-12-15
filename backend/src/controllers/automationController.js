const mongoose = require("mongoose");
const AutomationWorkflow = require("../models/AutomationWorkflow");
const WorkflowExecution = require("../models/WorkflowExecution");
const {
  STARTER_WORKFLOW_TEMPLATES,
  validateWorkflowAcyclic,
  enrollContactInWorkflow,
  advanceExecution,
} = require("../services/automationEngineService");
const { AppError } = require("../utils/helpers");

async function listWorkflows(req, res) {
  const workflows = await AutomationWorkflow.find({ companyId: req.companyId }).sort({ updatedAt: -1 }).lean();
  return res.json({ success: true, data: { workflows, templates: STARTER_WORKFLOW_TEMPLATES } });
}

async function createWorkflow(req, res) {
  const { name, description = "", trigger = { type: "MANUAL" }, nodes = [], allowReentry = false } = req.body || {};
  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "Workflow name must be at least 2 characters.");
  }
  if (Array.isArray(nodes) && !validateWorkflowAcyclic(nodes)) {
    throw new AppError(400, "Circular workflow transition detected and rejected.");
  }
  const wf = await AutomationWorkflow.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: name.trim().slice(0, 140),
    description: String(description || "").slice(0, 400),
    status: "DRAFT",
    trigger,
    nodes: Array.isArray(nodes) ? nodes : [],
    allowReentry: Boolean(allowReentry),
  });
  return res.status(201).json({ success: true, data: { workflow: wf } });
}

async function updateWorkflow(req, res) {
  const wf = await AutomationWorkflow.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!wf) throw new AppError(404, "Workflow not found.");
  const { name, description, trigger, nodes, status, allowReentry } = req.body || {};

  if (name !== undefined) wf.name = String(name).trim().slice(0, 140);
  if (description !== undefined) wf.description = String(description).slice(0, 400);
  if (trigger !== undefined) wf.trigger = trigger;
  if (Array.isArray(nodes)) {
    if (!validateWorkflowAcyclic(nodes)) {
      throw new AppError(400, "Circular workflow transition detected and rejected.");
    }
    wf.nodes = nodes;
    wf.version += 1;
  }
  if (allowReentry !== undefined) wf.allowReentry = Boolean(allowReentry);
  if (status && ["DRAFT", "PUBLISHED", "PAUSED", "STOPPED"].includes(status)) {
    if (status === "PUBLISHED" && !validateWorkflowAcyclic(wf.nodes)) {
      throw new AppError(400, "Cannot publish workflow containing circular node loops.");
    }
    wf.status = status;
  }
  await wf.save();
  return res.json({ success: true, data: { workflow: wf } });
}

async function cloneWorkflow(req, res) {
  const src = await AutomationWorkflow.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!src) throw new AppError(404, "Workflow not found.");
  const copy = await AutomationWorkflow.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: `${src.name} (Copy)`.slice(0, 140),
    description: src.description,
    status: "DRAFT",
    trigger: src.trigger,
    nodes: src.nodes,
    allowReentry: src.allowReentry,
  });
  return res.status(201).json({ success: true, data: { workflow: copy } });
}

async function enrollContact(req, res) {
  const { contactId } = req.body || {};
  if (!mongoose.isValidObjectId(contactId)) throw new AppError(400, "Valid contactId required.");
  const resEnroll = await enrollContactInWorkflow(req.params.id, contactId, req.companyId);
  if (!resEnroll.enrolled) throw new AppError(400, resEnroll.reason || "Could not enroll contact.");
  const exec = await advanceExecution(resEnroll.execution);
  return res.status(201).json({ success: true, data: { execution: exec } });
}

async function listWorkflowExecutions(req, res) {
  const executions = await WorkflowExecution.find({ workflowId: req.params.id, companyId: req.companyId })
    .populate("contactId", "name email phone")
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();
  return res.json({ success: true, data: { executions } });
}

async function deleteWorkflow(req, res) {
  await WorkflowExecution.deleteMany({ workflowId: req.params.id, companyId: req.companyId });
  await AutomationWorkflow.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
}

module.exports = {
  listWorkflows,
  createWorkflow,
  updateWorkflow,
  cloneWorkflow,
  enrollContact,
  listWorkflowExecutions,
  deleteWorkflow,
};
