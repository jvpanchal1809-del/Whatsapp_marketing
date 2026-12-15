const mongoose = require("mongoose");

const templateVersionSchema = new mongoose.Schema(
  {
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: "EmailTemplate", required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    versionNumber: { type: Number, required: true, default: 1 },
    name: { type: String, default: "" },
    subject: { type: String, default: "" },
    previewText: { type: String, default: "" },
    htmlContent: { type: String, default: "" },
    plainText: { type: String, default: "" },
    designJson: { type: mongoose.Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

templateVersionSchema.index({ templateId: 1, versionNumber: 1 }, { unique: true });

module.exports = mongoose.model("TemplateVersion", templateVersionSchema);
