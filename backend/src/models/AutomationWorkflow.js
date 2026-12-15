const mongoose = require("mongoose");

const workflowNodeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: ["TRIGGER", "SEND_EMAIL", "SEND_WHATSAPP", "ADD_TAG", "REMOVE_TAG", "UPDATE_FIELD", "WAIT", "IF_ELSE", "CREATE_CRM_LEAD", "WEBHOOK", "EXIT"],
      required: true,
    },
    label: { type: String, default: "" },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    nextId: { type: String, default: null },
    trueNextId: { type: String, default: null },
    falseNextId: { type: String, default: null },
    position: {
      x: { type: Number, default: 100 },
      y: { type: Number, default: 80 },
    },
  },
  { _id: false }
);

const automationWorkflowSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, default: "", maxlength: 400 },
    status: { type: String, enum: ["DRAFT", "PUBLISHED", "PAUSED", "STOPPED"], default: "DRAFT", index: true },
    version: { type: Number, default: 1 },
    trigger: {
      type: {
        type: String,
        enum: ["CONTACT_CREATED", "CONTACT_IMPORTED", "ADDED_TO_GROUP", "TAG_ADDED", "EMAIL_CLICKED", "EMAIL_REPLIED", "FORM_SUBMITTED", "CHATBOT_INQUIRY", "CONVERSION", "MANUAL"],
        default: "MANUAL",
      },
      config: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    nodes: { type: [workflowNodeSchema], default: [] },
    allowReentry: { type: Boolean, default: false },
    enrolledCount: { type: Number, default: 0 },
    completedCount: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AutomationWorkflow", automationWorkflowSchema);
