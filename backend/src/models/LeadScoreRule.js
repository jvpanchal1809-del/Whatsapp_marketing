const mongoose = require("mongoose");

const leadScoreRuleSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    eventType: {
      type: String,
      enum: ["OPEN", "CLICK", "PAGE_VIEW", "SCROLL_MILESTONE", "BUTTON_CLICK", "FORM_SUBMIT", "CONVERSION", "REPLY", "CHATBOT_INQUIRY", "UNSUBSCRIBE"],
      required: true,
    },
    label: { type: String, required: true, trim: true },
    points: { type: Number, required: true },
    productCategory: { type: String, trim: true, default: "" },
    urlPattern: { type: String, trim: true, default: "" },
    maxPerContact: { type: Number, default: 5 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

leadScoreRuleSchema.index({ companyId: 1, eventType: 1 });

module.exports = mongoose.model("LeadScoreRule", leadScoreRuleSchema);
