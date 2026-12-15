const mongoose = require("mongoose");

const formFieldSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 64 },
    label: { type: String, required: true, trim: true, maxlength: 140 },
    type: {
      type: String,
      enum: ["text", "email", "tel", "number", "textarea", "select", "radio", "checkbox", "date", "url", "hidden"],
      default: "text",
    },
    placeholder: { type: String, default: "", maxlength: 160 },
    helpText: { type: String, default: "", maxlength: 240 },
    defaultValue: { type: String, default: "", maxlength: 240 },
    required: { type: Boolean, default: false },
    options: { type: [String], default: [] },
    width: { type: String, enum: ["full", "half"], default: "full" },
    mapTo: { type: String, enum: ["standard", "customField"], default: "standard" },
  },
  { _id: false }
);

const formDefinitionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    title: { type: String, default: "Get in Touch", maxlength: 200 },
    description: { type: String, default: "", maxlength: 600 },
    fields: {
      type: [formFieldSchema],
      default: [
        { key: "name", label: "Full Name", type: "text", placeholder: "Enter your full name", required: true, width: "full", mapTo: "standard" },
        { key: "email", label: "Work Email", type: "email", placeholder: "name@company.com", required: true, width: "full", mapTo: "standard" },
        { key: "phone", label: "Phone / WhatsApp", type: "tel", placeholder: "+91 98765 43210", required: false, width: "half", mapTo: "standard" },
        { key: "companyName", label: "Company", type: "text", placeholder: "Company name", required: false, width: "half", mapTo: "standard" },
      ],
    },
    consentText: { type: String, default: "I agree to receive relevant updates and marketing communications." },
    consentRequired: { type: Boolean, default: true },
    subscriptionTopics: { type: [String], default: ["Product Updates"] },
    submitAction: { type: String, enum: ["MESSAGE", "REDIRECT"], default: "MESSAGE" },
    successMessage: { type: String, default: "Thank you! Our team will connect with you shortly." },
    redirectUrl: { type: String, default: "" },
    groupName: { type: String, default: "Form Leads" },
    tagsToApply: { type: [String], default: [] },
    syncToCrm: { type: Boolean, default: false },
    notifyEmails: { type: [String], default: [] },
    theme: {
      primaryColor: { type: String, default: "#0f766e" },
      buttonBgColor: { type: String, default: "#0f766e" },
      buttonTextColor: { type: String, default: "#ffffff" },
      backgroundColor: { type: String, default: "#f8fafc" },
      cardBackground: { type: String, default: "#ffffff" },
      borderRadius: { type: Number, default: 12 },
      submitButtonText: { type: String, default: "Submit Inquiry" },
    },
    status: { type: String, enum: ["DRAFT", "PUBLISHED"], default: "PUBLISHED" },
    viewsCount: { type: Number, default: 0 },
    startsCount: { type: Number, default: 0 },
    submissionsCount: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("FormDefinition", formDefinitionSchema);
