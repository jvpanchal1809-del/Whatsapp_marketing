/**
 * Lightweight sliding-window rate limiter middleware (zero external dependencies)
 */
const buckets = new Map();

function createRateLimiter({ windowMs = 60 * 1000, maxRequests = 120, keyPrefix = "global" } = {}) {
  return (req, res, next) => {
    const forwarded = req.headers?.["x-forwarded-for"];
    const ip = (typeof forwarded === "string" && forwarded.split(",")[0].trim())
      || req.socket?.remoteAddress
      || req.ip
      || "unknown";
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    let timestamps = buckets.get(key) || [];
    timestamps = timestamps.filter((ts) => ts > cutoff);
    timestamps.push(now);
    buckets.set(key, timestamps);

    // Opportunistic memory guard
    if (buckets.size > 10000) {
      for (const [k, arr] of buckets.entries()) {
        if (!arr.length || arr[arr.length - 1] <= cutoff) {
          buckets.delete(k);
        }
      }
    }

    const remaining = Math.max(0, maxRequests - timestamps.length);
    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (timestamps.length > maxRequests) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please slow down and try again shortly.",
      });
    }
    return next();
  };
}

module.exports = { createRateLimiter };
