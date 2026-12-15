const express = require("express");
const WebhookSubscription = require("../models/WebhookSubscription");
const WebhookDelivery = require("../models/WebhookDelivery");
const { isSafeWebhookDestination, deliverSingleWebhook } = require("../services/webhookEngineService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");
const { AppError } = require("../utils/helpers");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN"), requireCompany);

router.get("/", async (req, res) => {
  const subs = await WebhookSubscription.find({ companyId: req.companyId }).sort({ createdAt: -1 }).lean();
  const masked = subs.map((s) => ({ ...s, secret: s.secret ? `${s.secret.slice(0, 6)}...` : "" }));
  return res.json({ success: true, data: { subscriptions: masked } });
});

router.post("/", verifyClientOrigin, async (req, res) => {
  const { name, targetUrl, events } = req.body || {};
  if (!name || !targetUrl || !isSafeWebhookDestination(targetUrl)) {
    throw new AppError(400, "Valid webhook name and safe target HTTP/HTTPS URL required.");
  }
  const sub = await WebhookSubscription.create({
    companyId: req.companyId,
    name: String(name).trim().slice(0, 120),
    targetUrl: String(targetUrl).trim(),
    ...(Array.isArray(events) && events.length ? { events } : {}),
  });
  return res.status(201).json({ success: true, data: { subscription: sub } });
});

router.get("/deliveries", async (req, res) => {
  const deliveries = await WebhookDelivery.find({ companyId: req.companyId })
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();
  return res.json({ success: true, data: { deliveries } });
});

router.post("/deliveries/:deliveryId/retry", verifyClientOrigin, async (req, res) => {
  const del = await WebhookDelivery.findOne({ _id: req.params.deliveryId, companyId: req.companyId }).lean();
  if (!del) throw new AppError(404, "Delivery record not found.");
  const sub = await WebhookSubscription.findOne({ _id: del.subscriptionId, companyId: req.companyId }).lean();
  if (!sub) throw new AppError(404, "Webhook subscription not found.");

  const updated = await deliverSingleWebhook(sub, {
    eventType: del.eventType,
    eventId: del.eventId,
    idempotencyKey: del.idempotencyKey,
    payload: del.payload?.data || del.payload || {},
  });
  return res.json({ success: true, data: { delivery: updated } });
});

router.delete("/:id", verifyClientOrigin, async (req, res) => {
  await WebhookSubscription.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
});

module.exports = router;
