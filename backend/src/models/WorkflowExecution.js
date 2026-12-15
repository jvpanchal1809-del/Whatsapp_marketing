const mongoose = require("mongoose");

const workflowExecutionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: "AutomationWorkflow", required: true, index: true },
    workflowVersion: { type: Number, default: 1 },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
    status: { type: String, enum: ["ACTIVE", "WAITING", "COMPLETED", "EXITED", "FAILED"], default: "ACTIVE", index: true },
    currentNodeId: { type: String, default: null },
    nextRunAt: { type: Date, default: Date.now, index: true },
    stepsExecuted: { type: Number, default: 0 },
    maxSteps: { type: Number, default: 50 }, // Prevents infinite loops
    exitReason: { type: String, default: "" },
    history: {
      type: [
        new mongoose.Schema(
          {
            nodeId: String,
            nodeType: String,
            label: String,
            outcome: String,
            timestamp: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

workflowExecutionSchema.index({ status: 1, nextRunAt: 1 });
workflowExecutionSchema.index({ workflowId: 1, contactId: 1, createdAt: -1 });

module.exports = mongoose.model("WorkflowExecution", workflowExecutionSchema);
