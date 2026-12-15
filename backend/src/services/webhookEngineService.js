const crypto = require("crypto");
const WebhookSubscription = require("../models/WebhookSubscription");
const WebhookDelivery = require("../models/WebhookDelivery");

function isSafeWebhookDestination(rawUrl = "") {
  try {
    const parsed = new URL(String(rawUrl));
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata SSRF IPs always
    if (host === "169.254.169.254" || host === "metadata.google.internal") return false;
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_INTERNAL_WEBHOOKS !== "true") {
      if (["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(host)) return false;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function signWebhookPayload(secret, timestampSec, bodyStr) {
  return crypto.createHmac("sha256", String(secret)).update(`${timestampSec}.${bodyStr}`).digest("hex");
}

function verifyWebhookSignature({ secret, timestampSec, bodyStr, signatureHex, maxSkewSec = 300 }) {
  const ts = Number(timestampSec);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > maxSkewSec) {
    return { valid: false, reason: "Timestamp outside allowed replay window" };
  }
  const expected = signWebhookPayload(secret, ts, bodyStr);
  const a = Buffer.from(String(signatureHex || ""), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Invalid HMAC signature" };
  }
  return { valid: true };
}

async function deliverSingleWebhook(sub, { eventType, eventId, idempotencyKey, payload }) {
  if (!isSafeWebhookDestination(sub.targetUrl)) {
    throw new Error("Blocked unsafe webhook target URL.");
  }

  const ts = Math.floor(Date.now() / 1000);
  const bodyObj = { eventId, eventType, timestamp: ts, data: payload };
  const bodyStr = JSON.stringify(bodyObj);
  const sig = signWebhookPayload(sub.secret, ts, bodyStr);

  let status = "FAILED";
  let httpStatus = 0;
  let responseBody = "";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(sub.targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Timestamp": String(ts),
        "X-Webhook-Signature": `sha256=${sig}`,
        "X-Idempotency-Key": idempotencyKey,
      },
      body: bodyStr,
      signal: controller.signal,
    });
    clearTimeout(timer);
    httpStatus = resp.status;
    responseBody = (await resp.text()).slice(0, 500);
    if (resp.ok) status = "DELIVERED";
  } catch (err) {
    responseBody = err.message;
  }

  return WebhookDelivery.findOneAndUpdate(
    { subscriptionId: sub._id, idempotencyKey },
    {
      $set: {
        companyId: sub.companyId,
        eventType,
        eventId,
        status,
        httpStatus,
        responseBody,
        signatureHeader: `sha256=${sig}`,
        payload: bodyObj,
        ...(status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
      },
      $inc: { attempts: 1 },
    },
    { upsert: true, returnDocument: "after" }
  );
}

async function dispatchWebhookEvent(companyId, eventType, payload = {}, explicitEventId = null) {
  if (!companyId || !eventType) return [];
  const subs = await WebhookSubscription.find({
    companyId,
    active: true,
    events: eventType,
  }).lean();
  if (!subs.length) return [];

  const eventId = explicitEventId || crypto.randomUUID();
  const idempotencyKey = `${eventType}:${eventId}`;
  const results = [];
  for (const sub of subs) {
    const res = await deliverSingleWebhook(sub, { eventType, eventId, idempotencyKey, payload }).catch(() => null);
    if (res) results.push(res);
  }
  return results;
}

module.exports = {
  isSafeWebhookDestination,
  signWebhookPayload,
  verifyWebhookSignature,
  deliverSingleWebhook,
  dispatchWebhookEvent,
};
