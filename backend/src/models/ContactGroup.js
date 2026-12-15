const mongoose = require("mongoose");

const contactGroupSchema = new mongoose.Schema(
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
      maxlength: 100,
    },
    description: {
      type: String,
      default: "",
    },
    color: {
      type: String,
      default: "#2563eb",
    },
  },
  { timestamps: true }
);

contactGroupSchema.index({ companyId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model("ContactGroup", contactGroupSchema);
