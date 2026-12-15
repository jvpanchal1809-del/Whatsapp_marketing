const mongoose = require("mongoose");

const webhookDeliverySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "WebhookSubscription", required: true, index: true },
    eventType: { type: String, required: true },
    eventId: { type: String, required: true },
    idempotencyKey: { type: String, required: true, index: true },
    status: { type: String, enum: ["PENDING", "DELIVERED", "FAILED"], default: "PENDING" },
    httpStatus: { type: Number, default: 0 },
    attempts: { type: Number, default: 1 },
    responseBody: { type: String, default: "" },
    signatureHeader: { type: String, default: "" },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

webhookDeliverySchema.index({ subscriptionId: 1, idempotencyKey: 1 }, { unique: true });

module.exports = mongoose.model("WebhookDelivery", webhookDeliverySchema);
