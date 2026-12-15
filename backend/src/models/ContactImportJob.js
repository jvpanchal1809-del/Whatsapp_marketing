const mongoose = require("mongoose");

const rowErrorSchema = new mongoose.Schema(
  {
    sourceFile: { type: String, default: "" },
    sourceSheet: { type: String, default: "" },
    rowNumber: { type: Number, required: true },
    importStatus: { type: String, default: "FAILED" },
    name: { type: String, default: "" },
    email: { type: String, default: "" },
    phone: { type: String, default: "" },
    reason: { type: String, required: true },
  },
  { _id: false }
);

const contactImportJobSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    filename: {
      type: String,
      trim: true,
      maxlength: 255,
      default: "contacts-import",
    },
    fileType: {
      type: String,
      enum: ["csv", "xlsx"],
      default: "csv",
    },
    worksheetName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    headerRowIndex: {
      type: Number,
      default: 1,
    },
    status: {
      type: String,
      enum: ["PROCESSING", "COMPLETED", "PARTIAL", "FAILED"],
      default: "COMPLETED",
    },
    duplicateMode: {
      type: String,
      enum: ["SKIP", "UPDATE"],
      default: "SKIP",
    },
    totalRows: { type: Number, default: 0 },
    importedCount: { type: Number, default: 0 },
    newlyCreatedCount: { type: Number, default: 0 },
    updatedCount: { type: Number, default: 0 },
    restoredCount: { type: Number, default: 0 },
    skippedDuplicateCount: { type: Number, default: 0 },
    skippedSameEmailCount: { type: Number, default: 0 },
    skippedSamePhoneCount: { type: Number, default: 0 },
    skippedBothMatchedCount: { type: Number, default: 0 },
    skippedInTrashCount: { type: Number, default: 0 },
    skippedSuppressedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    rowErrors: {
      type: [rowErrorSchema],
      default: [],
    },
  },
  { timestamps: true }
);

contactImportJobSchema.index({ companyId: 1, createdAt: -1 });

module.exports = mongoose.models.ContactImportJob || mongoose.model("ContactImportJob", contactImportJobSchema);
