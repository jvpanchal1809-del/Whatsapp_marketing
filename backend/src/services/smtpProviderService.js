const nodemailer = require("nodemailer");

/**
 * Classifies SMTP errors safely so ambiguous timeouts are NOT blindly retried,
 * while transient 4xx deferrals receive controlled exponential backoff.
 */
function classifySmtpError(err) {
  const msg = String(err?.message || err || "SMTP error");
  const code = String(err?.responseCode || err?.code || "");

  // Ambiguous network drops / socket timeouts during SMTP DATA phase -> do not blindly resend
  if (/ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET/i.test(msg) || /ETIMEDOUT|ESOCKETTIMEDOUT|ECONNRESET/i.test(code)) {
    return { category: "AMBIGUOUS_TIMEOUT", retryable: false, code: code || "ETIMEDOUT", message: msg };
  }

  // Permanent 5xx rejections (hard bounce, invalid recipient, auth fail)
  if (/^5\d\d/.test(code) || /\b(535|550|551|552|553|554)\b/.test(msg)) {
    return { category: "PERMANENT", retryable: false, code: code || "550", message: msg };
  }

  // Transient 4xx deferrals / connection refused -> safe for exponential backoff
  if (/^4\d\d/.test(code) || /\b(421|450|451|452)\b/.test(msg) || /ECONNREFUSED|EAI_AGAIN|ENOTFOUND/i.test(msg)) {
    return { category: "TRANSIENT", retryable: true, code: code || "421", message: msg };
  }

  return { category: "PERMANENT", retryable: false, code: code || "UNKNOWN", message: msg };
}

function computeNextBackoffMs(attemptNumber = 1) {
  const mins = Math.min(60, Math.pow(2, Math.max(1, attemptNumber)));
  return mins * 60 * 1000;
}

async function checkSmtpProviderHealth(customConfig = null) {
  if (process.env.SMTP_SIMULATE_ONLY === "true" && !customConfig?.host) {
    return {
      configured: false,
      healthy: true,
      mode: "SIMULATED_DEV",
      host: "localhost-stream",
      port: 0,
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
    };
  }
  const host = customConfig?.host || process.env.SMTP_HOST || "";
  const port = Number(customConfig?.port || process.env.SMTP_PORT || 587);
  const user = customConfig?.user || process.env.SMTP_USER || "";
  const pass = customConfig?.pass || process.env.SMTP_PASS || "";

  if (!host || !user || !pass) {
    return {
      configured: false,
      healthy: true,
      mode: "SIMULATED_DEV",
      host: "localhost-stream",
      port: 0,
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
    };
  }

  const started = Date.now();
  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: customConfig?.secure ?? process.env.SMTP_SECURE === "true",
      auth: { user, pass },
      connectionTimeout: 8000,
    });
    await transporter.verify();
    return {
      configured: true,
      healthy: true,
      mode: "SMTP_LIVE",
      host,
      port,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      configured: true,
      healthy: false,
      mode: "SMTP_LIVE",
      host,
      port,
      error: err.message,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  }
}

module.exports = {
  classifySmtpError,
  computeNextBackoffMs,
  checkSmtpProviderHealth,
};
