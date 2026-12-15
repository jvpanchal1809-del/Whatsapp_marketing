const mongoose = require("mongoose");

const subscriptionPreferenceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "Contact", default: null },
    email: { type: String, trim: true, lowercase: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    topics: { type: [String], default: ["Product Updates", "Newsletters", "Events"] },
    globalOptOut: { type: Boolean, default: false },
    doubleOptInConfirmed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

subscriptionPreferenceSchema.index({ companyId: 1, email: 1 }, { sparse: true });

module.exports = mongoose.model("SubscriptionPreference", subscriptionPreferenceSchema);
