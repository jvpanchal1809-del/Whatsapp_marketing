const mongoose = require("mongoose");
const crypto = require("crypto");

const webhookSubscriptionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    targetUrl: { type: String, required: true, trim: true },
    events: { type: [String], default: ["CONTACT_CREATED", "EMAIL_CLICKED", "CHATBOT_INQUIRY", "FORM_SUBMITTED", "CONVERSION"] },
    secret: { type: String, default: () => crypto.randomBytes(24).toString("hex") },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("WebhookSubscription", webhookSubscriptionSchema);
