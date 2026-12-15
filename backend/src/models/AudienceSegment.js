const mongoose = require("mongoose");

const conditionSchema = new mongoose.Schema(
  {
    field: { type: String, required: true, trim: true, maxlength: 100 },
    operator: {
      type: String,
      enum: [
        "equals",
        "not_equals",
        "contains",
        "not_contains",
        "starts_with",
        "ends_with",
        "gt",
        "lt",
        "between",
        "exists",
        "not_exists",
        "within_last_n_days",
      ],
      required: true,
    },
    value: { type: mongoose.Schema.Types.Mixed, default: "" },
    valueTo: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const conditionGroupSchema = new mongoose.Schema(
  {
    logic: { type: String, enum: ["AND", "OR"], default: "AND" },
    conditions: { type: [conditionSchema], default: [] },
  },
  { _id: false }
);

const audienceSegmentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    logic: {
      type: String,
      enum: ["AND", "OR"],
      default: "AND",
    },
    groups: {
      type: [conditionGroupSchema],
      default: [],
    },
    cachedCount: { type: Number, default: 0 },
    lastEvaluatedAt: { type: Date, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

audienceSegmentSchema.index({ companyId: 1, name: 1 }, { unique: true });

module.exports = mongoose.models.AudienceSegment || mongoose.model("AudienceSegment", audienceSegmentSchema);
