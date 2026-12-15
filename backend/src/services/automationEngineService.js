const AutomationWorkflow = require("../models/AutomationWorkflow");
const WorkflowExecution = require("../models/WorkflowExecution");
const Contact = require("../models/Contact");
const Lead = require("../models/Lead");
const Campaign = require("../models/Campaign");
const Company = require("../models/Company");
const emailService = require("./emailService");
const { isRecipientSuppressed } = require("./suppressionService");
const {
  resolveEffectiveCampaignPolicy,
  isEffectiveQuietHoursActive,
  claimDailyFrequencySlot,
  releaseDailyFrequencySlot,
} = require("./sendingPolicyService");

const STARTER_WORKFLOW_TEMPLATES = [
  {
    name: "Welcome Email Series",
    description: "Send a welcome email, wait 2 days, then tag engaged subscribers.",
    trigger: { type: "CONTACT_CREATED", config: {} },
    nodes: [
      { id: "n1", type: "TRIGGER", label: "Contact Created", config: {}, nextId: "n2", position: { x: 80, y: 80 } },
      { id: "n2", type: "SEND_EMAIL", label: "Send Welcome Email", config: { subject: "Welcome to Gitakshmi!", htmlMessage: "<p>Hi {{name}}, welcome aboard!</p>" }, nextId: "n3", position: { x: 80, y: 190 } },
      { id: "n3", type: "WAIT", label: "Wait 2 Days", config: { minutes: 2880 }, nextId: "n4", position: { x: 80, y: 300 } },
      { id: "n4", type: "ADD_TAG", label: "Tag Onboarded", config: { tag: "onboarded" }, nextId: "n5", position: { x: 80, y: 410 } },
      { id: "n5", type: "EXIT", label: "Exit Workflow", config: {}, nextId: null, position: { x: 80, y: 520 } },
    ],
  },
  {
    name: "High-Intent Lead Nurturing",
    description: "Check lead score and automatically create a qualified CRM lead for sales.",
    trigger: { type: "EMAIL_CLICKED", config: {} },
    nodes: [
      { id: "n1", type: "TRIGGER", label: "Email Clicked", config: {}, nextId: "n2", position: { x: 80, y: 80 } },
      { id: "n2", type: "IF_ELSE", label: "High Score?", config: { field: "leadScore", operator: "gte", value: 30 }, trueNextId: "n3", falseNextId: "n4", position: { x: 80, y: 190 } },
      { id: "n3", type: "CREATE_CRM_LEAD", label: "Create Hot CRM Lead", config: { titlePrefix: "Automation Hot Lead", stage: "QUALIFIED" }, nextId: "n5", position: { x: 20, y: 310 } },
      { id: "n4", type: "ADD_TAG", label: "Tag Warm Prospect", config: { tag: "warm-nurture" }, nextId: "n5", position: { x: 200, y: 310 } },
      { id: "n5", type: "EXIT", label: "Complete", config: {}, nextId: null, position: { x: 80, y: 430 } },
    ],
  },
];

async function enrollContactInWorkflow(workflowId, contactId, companyId) {
  const workflow = await AutomationWorkflow.findOne({ _id: workflowId, companyId }).lean();
  if (!workflow || workflow.status !== "PUBLISHED") {
    return { enrolled: false, reason: "Workflow must be PUBLISHED to enroll contacts." };
  }
  const contact = await Contact.findOne({ _id: contactId, companyId, deletedAt: null }).lean();
  if (!contact) return { enrolled: false, reason: "Contact not found." };
  if (contact.consentStatus === "OPTED_OUT") {
    return { enrolled: false, reason: "Contact opted out." };
  }

  if (!workflow.allowReentry) {
    const existing = await WorkflowExecution.findOne({
      workflowId,
      contactId,
      status: { $in: ["ACTIVE", "WAITING", "COMPLETED"] },
    }).select("_id").lean();
    if (existing) {
      return { enrolled: false, reason: "Re-entry disabled and contact already enrolled." };
    }
  }

  const startNode = workflow.nodes?.[0]?.id || null;
  if (!startNode) return { enrolled: false, reason: "Workflow has no start node." };

  const exec = await WorkflowExecution.create({
    companyId,
    workflowId,
    workflowVersion: workflow.version || 1,
    contactId,
    status: "ACTIVE",
    currentNodeId: startNode,
    nextRunAt: new Date(),
  });

  await AutomationWorkflow.updateOne({ _id: workflowId }, { $inc: { enrolledCount: 1 } }).catch(() => {});
  return { enrolled: true, execution: exec };
}

function evaluateCondition(contact, config = {}) {
  const field = String(config.field || "leadScore");
  const op = String(config.operator || "equals");
  const expected = config.value;
  const actual = contact?.[field];
  if (op === "gte") return Number(actual || 0) >= Number(expected || 0);
  if (op === "lte") return Number(actual || 0) <= Number(expected || 0);
  if (op === "contains") return Array.isArray(actual) ? actual.includes(expected) : String(actual || "").toLowerCase().includes(String(expected || "").toLowerCase());
  return String(actual ?? "").toLowerCase() === String(expected ?? "").toLowerCase();
}

async function advanceExecution(execution) {
  const workflow = await AutomationWorkflow.findOne({ _id: execution.workflowId, companyId: execution.companyId }).lean();
  if (!workflow || workflow.status === "STOPPED") {
    execution.status = "EXITED";
    execution.exitReason = workflow ? "Workflow stopped" : "Workflow deleted";
    await execution.save();
    return execution;
  }
  if (workflow.status === "PAUSED") return execution;

  const contact = await Contact.findOne({ _id: execution.contactId, companyId: execution.companyId, deletedAt: null });
  if (!contact || contact.consentStatus === "OPTED_OUT") {
    execution.status = "EXITED";
    execution.exitReason = "Unsubscribed or deleted contact";
    await execution.save();
    return execution;
  }

  // Advance up to 10 synchronous nodes per pass, stopping at WAIT or EXIT
  for (let hop = 0; hop < 10; hop++) {
    if (execution.stepsExecuted >= (execution.maxSteps || 50)) {
      execution.status = "EXITED";
      execution.exitReason = "Infinite loop guard triggered (max steps reached)";
      await execution.save();
      return execution;
    }

    const node = (workflow.nodes || []).find((n) => n.id === execution.currentNodeId);
    if (!node || node.type === "EXIT") {
      execution.status = "COMPLETED";
      execution.exitReason = "Reached workflow exit";
      execution.currentNodeId = null;
      await execution.save();
      await AutomationWorkflow.updateOne({ _id: workflow._id }, { $inc: { completedCount: 1 } }).catch(() => {});
      return execution;
    }

    let nextId = node.nextId || null;
    let outcome = "EXECUTED";

    if (node.type === "WAIT") {
      const mins = Math.max(1, Number(node.config?.minutes || 60));
      execution.stepsExecuted += 1;
      execution.currentNodeId = nextId;
      execution.status = nextId ? "WAITING" : "COMPLETED";
      execution.nextRunAt = new Date(Date.now() + mins * 60 * 1000);
      execution.history.push({ nodeId: node.id, nodeType: node.type, label: node.label, outcome: `Wait ${mins}m` });
      await execution.save();
      return execution;
    }

    if (node.type === "ADD_TAG" && node.config?.tag) {
      const tag = String(node.config.tag).trim();
      if (tag && !(contact.tags || []).includes(tag)) {
        contact.tags = [...(contact.tags || []), tag];
        await contact.save();
      }
      outcome = `Added tag: ${tag}`;
    } else if (node.type === "REMOVE_TAG" && node.config?.tag) {
      const tag = String(node.config.tag).trim();
      contact.tags = (contact.tags || []).filter((t) => t !== tag);
      await contact.save();
      outcome = `Removed tag: ${tag}`;
    } else if (node.type === "UPDATE_FIELD" && node.config?.field) {
      const allowed = new Set(["lifecycleStage", "industry", "city", "country"]);
      if (allowed.has(node.config.field)) {
        contact[node.config.field] = node.config.value;
        await contact.save();
      }
      outcome = `Updated ${node.config.field}`;
    } else if (node.type === "IF_ELSE") {
      const matched = evaluateCondition(contact, node.config);
      nextId = matched ? node.trueNextId : node.falseNextId;
      outcome = matched ? "Branch TRUE" : "Branch FALSE";
    } else if (node.type === "CREATE_CRM_LEAD") {
      const title = `${node.config?.titlePrefix || workflow.name}: ${contact.name}`.slice(0, 120);
      await Lead.create({
        companyId: execution.companyId,
        contactId: contact._id,
        title,
        stage: node.config?.stage || "QUALIFIED",
        source: "WORKFLOW",
      }).catch(() => {});
      outcome = "CRM Lead created";
    } else if (node.type === "SEND_EMAIL" && contact.email) {
      // Idempotency: prevent re-sending the exact same node email inside the same execution
      if ((execution.history || []).some((h) => h.nodeId === node.id && (String(h.outcome || "").startsWith("Email") || String(h.outcome || "").startsWith("Skipped email")))) {
        outcome = `Skipped duplicate node email to ${contact.email}`;
      } else {
        const supp = await isRecipientSuppressed(execution.companyId, { email: contact.email, phone: contact.phone });
        if (supp.suppressed) {
          execution.status = "EXITED";
          execution.exitReason = `Suppressed (${supp.reason})`;
          await execution.save();
          return execution;
        }

        const companyDoc = await Company.findById(execution.companyId).select("defaultTimezone sendingPolicies").lean();
        const policyRes = resolveEffectiveCampaignPolicy(companyDoc || {}, {});
        const maxPerDay = Number(policyRes.effective.maxEmailsPerContactPerDay || 0);
        const capTz = policyRes.effective.workspaceCapTimezone;

        if (isEffectiveQuietHoursActive(policyRes, policyRes.effective.timezoneConfig.campaignTimezone, new Date())) {
          execution.status = "WAITING";
          execution.nextRunAt = new Date(Date.now() + 30 * 60 * 1000);
          execution.history.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            outcome: "Deferred 30m due to workspace quiet hours",
          });
          await execution.save();
          return execution;
        }

        const freqSlot = maxPerDay > 0
          ? await claimDailyFrequencySlot({
              companyId: execution.companyId,
              email: contact.email,
              maxPerDay,
              timeZone: capTz,
            })
          : { allowed: true, unlimited: true };

        if (!freqSlot.allowed) {
          outcome = `Skipped email to ${contact.email}: daily frequency cap (${maxPerDay}/day) reached`;
        } else {
          let emailRes = null;
          try {
            emailRes = await emailService.sendCampaignEmail(
              {
                _id: execution.workflowId,
                companyId: execution.companyId,
                channel: "email",
                runVersion: execution.workflowVersion || 1,
                emailConfig: {
                  subject: node.config?.subject || workflow.name,
                  htmlMessage: node.config?.htmlMessage || "<p>Hello {{name}}</p>",
                },
              },
              { _id: execution._id, runKey: `wf${execution._id}` },
              { recipientId: contact._id, name: contact.name, email: contact.email, phone: contact.phone }
            );
          } catch {
            emailRes = null;
          }
          if (emailRes && emailRes.suppressed && !freqSlot.unlimited) {
            await releaseDailyFrequencySlot({
              companyId: execution.companyId,
              email: contact.email,
              dateKey: freqSlot.dateKey,
            });
            execution.status = "EXITED";
            execution.exitReason = "Suppressed at dispatch";
            await execution.save();
            return execution;
          }
          outcome = `Email queued/sent to ${contact.email}`;
        }
      }
    }

    execution.stepsExecuted += 1;
    execution.history.push({ nodeId: node.id, nodeType: node.type, label: node.label, outcome });
    execution.currentNodeId = nextId;
    if (!nextId) {
      execution.status = "COMPLETED";
      await execution.save();
      await AutomationWorkflow.updateOne({ _id: workflow._id }, { $inc: { completedCount: 1 } }).catch(() => {});
      return execution;
    }
  }

  await execution.save();
  return execution;
}

async function processDueWorkflowExecutions() {
  const now = new Date();
  const dueList = await WorkflowExecution.find({
    status: { $in: ["ACTIVE", "WAITING"] },
    nextRunAt: { $lte: now },
  }).limit(25);

  for (const exec of dueList) {
    await advanceExecution(exec).catch(() => {});
  }
  return dueList.length;
}

async function triggerWorkflowsByEvent(companyId, triggerType, contactId) {
  if (!companyId || !triggerType || !contactId) return 0;
  const matchingWorkflows = await AutomationWorkflow.find({
    companyId,
    status: "PUBLISHED",
    "trigger.type": triggerType,
  }).select("_id").lean();

  let enrolledCount = 0;
  for (const wf of matchingWorkflows) {
    const res = await enrollContactInWorkflow(wf._id, contactId, companyId).catch(() => ({ enrolled: false }));
    if (res.enrolled) {
      enrolledCount += 1;
      await advanceExecution(res.execution).catch(() => {});
    }
  }
  return enrolledCount;
}

function validateWorkflowAcyclic(nodes = []) {
  if (!Array.isArray(nodes) || !nodes.length) return true;
  const adj = new Map();
  for (const n of nodes) {
    if (!n || !n.id) continue;
    const edges = [];
    if (n.nextId) edges.push(n.nextId);
    if (n.trueNextId) edges.push(n.trueNextId);
    if (n.falseNextId) edges.push(n.falseNextId);
    adj.set(n.id, edges);
  }
  const state = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const dfs = (id) => {
    const st = state.get(id) || 0;
    if (st === 1) return false; // cycle detected
    if (st === 2) return true;
    state.set(id, 1);
    for (const next of adj.get(id) || []) {
      if (!dfs(next)) return false;
    }
    state.set(id, 2);
    return true;
  };
  for (const n of nodes) {
    if (n?.id && !dfs(n.id)) return false;
  }
  return true;
}

module.exports = {
  STARTER_WORKFLOW_TEMPLATES,
  validateWorkflowAcyclic,
  enrollContactInWorkflow,
  advanceExecution,
  processDueWorkflowExecutions,
  triggerWorkflowsByEvent,
};
