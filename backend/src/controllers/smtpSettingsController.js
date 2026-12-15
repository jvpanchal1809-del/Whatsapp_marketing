const crypto = require("crypto");
const nodemailer = require("nodemailer");
const Company = require("../models/Company");
const { AppError } = require("../utils/helpers");

function deriveSmtpEncryptionKey() {
  const configured = (process.env.WACM_CREDENTIAL_ENCRYPTION_KEY || "").trim();
  if (/^[a-f\d]{64}$/i.test(configured)) {
    return Buffer.from(configured, "hex");
  }
  if (/^[a-z\d+/]+={0,2}$/i.test(configured) && configured.length % 4 !== 1) {
    const buf = Buffer.from(configured, "base64");
    if (buf.length === 32 && buf.toString("base64").replace(/=+$/, "") === configured.replace(/=+$/, "")) {
      return buf;
    }
  }
  const fallbackSecret = process.env.JWT_ACCESS_SECRET || "gitakshmi-smtp-fallback-secret";
  return crypto.createHash("sha256").update(fallbackSecret).digest();
}

function encryptSmtpPass(plainText) {
  if (!plainText) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveSmtpEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plainText), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

function decryptSmtpPass(encrypted) {
  if (!encrypted) return "";
  const [encodedIv, encodedTag, encodedCiphertext] = String(encrypted).split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext) return "";
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveSmtpEncryptionKey(),
      Buffer.from(encodedIv, "base64url")
    );
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

function formatPublicSmtp(smtpConfig = {}) {
  return {
    enabled: Boolean(smtpConfig.enabled),
    host: smtpConfig.host || "",
    port: Number(smtpConfig.port) || 587,
    secure: Boolean(smtpConfig.secure),
    user: smtpConfig.user || "",
    hasPassword: Boolean(smtpConfig.passEncrypted),
    fromName: smtpConfig.fromName || "",
    fromEmail: smtpConfig.fromEmail || "",
    replyTo: smtpConfig.replyTo || "",
    configuredAt: smtpConfig.configuredAt || null,
    verifiedAt: smtpConfig.verifiedAt || null,
  };
}

/**
 * GET /api/v1/settings/smtp
 */
async function getSmtpConfig(req, res) {
  const company = await Company.findById(req.companyId)
    .select("name smtpConfig +smtpConfig.passEncrypted")
    .lean();
  if (!company) throw new AppError(404, "Company workspace not found.");

  const hasEnvFallback = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  return res.json({
    success: true,
    data: {
      smtp: formatPublicSmtp(company.smtpConfig || {}),
      hasEnvFallback,
      envHost: hasEnvFallback ? process.env.SMTP_HOST : "",
      envFromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "",
    },
  });
}

/**
 * PUT /api/v1/settings/smtp
 */
async function updateSmtpConfig(req, res) {
  const {
    enabled = true,
    host = "",
    port = 587,
    secure = false,
    user = "",
    pass = "",
    fromName = "",
    fromEmail = "",
    replyTo = "",
  } = req.body || {};

  const cleanHost = String(host || "").trim();
  const cleanUser = String(user || "").trim();
  const cleanPort = Number(port) || 587;
  const cleanSecure = Boolean(secure) || cleanPort === 465;

  if (enabled && (!cleanHost || !cleanUser)) {
    throw new AppError(400, "SMTP Host and Username are required when custom SMTP is enabled.");
  }
  if (cleanPort < 1 || cleanPort > 65535) {
    throw new AppError(400, "SMTP Port must be between 1 and 65535.");
  }

  const company = await Company.findById(req.companyId).select("+smtpConfig.passEncrypted");
  if (!company) throw new AppError(404, "Company workspace not found.");

  const existingPassEncrypted = company.smtpConfig?.passEncrypted || "";
  const newPass = typeof pass === "string" && pass.length > 0 ? encryptSmtpPass(pass) : existingPassEncrypted;

  if (enabled && !newPass) {
    throw new AppError(400, "SMTP Password is required.");
  }

  company.smtpConfig = {
    enabled: Boolean(enabled),
    host: cleanHost,
    port: cleanPort,
    secure: cleanSecure,
    user: cleanUser,
    passEncrypted: newPass,
    fromName: String(fromName || "").trim(),
    fromEmail: String(fromEmail || "").trim() || cleanUser,
    replyTo: String(replyTo || "").trim(),
    configuredAt: new Date(),
    verifiedAt: company.smtpConfig?.verifiedAt || null,
  };

  await company.save();

  return res.json({
    success: true,
    message: "SMTP configuration saved successfully.",
    data: {
      smtp: formatPublicSmtp(company.smtpConfig),
    },
  });
}

/**
 * POST /api/v1/settings/smtp/test
 */
async function testSmtpConfig(req, res) {
  const {
    host,
    port = 587,
    secure = false,
    user,
    pass,
    fromName,
    fromEmail,
    testEmail,
  } = req.body || {};

  const company = await Company.findById(req.companyId).select("+smtpConfig.passEncrypted");
  if (!company) throw new AppError(404, "Company workspace not found.");

  const cleanHost = String(host || company.smtpConfig?.host || "").trim();
  const cleanPort = Number(port || company.smtpConfig?.port || 587);
  const cleanSecure = Boolean(secure ?? company.smtpConfig?.secure) || cleanPort === 465;
  const cleanUser = String(user || company.smtpConfig?.user || "").trim();
  const cleanPass = typeof pass === "string" && pass.length > 0
    ? pass
    : decryptSmtpPass(company.smtpConfig?.passEncrypted || "");

  if (!cleanHost || !cleanUser || !cleanPass) {
    throw new AppError(400, "SMTP Host, Username, and Password are required to test the connection.");
  }

  const transporter = nodemailer.createTransport({
    host: cleanHost,
    port: cleanPort,
    secure: cleanSecure,
    requireTLS: !cleanSecure && cleanPort === 587,
    auth: { user: cleanUser, pass: cleanPass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    tls: { rejectUnauthorized: false },
  });

  try {
    await transporter.verify();
  } catch (err) {
    throw new AppError(400, `SMTP verification failed: ${err.message}`);
  }

  let testSent = false;
  if (testEmail && String(testEmail).trim()) {
    const senderName = String(fromName || company.smtpConfig?.fromName || company.name || "Marketing Suite").trim();
    const senderEmail = String(fromEmail || company.smtpConfig?.fromEmail || cleanUser).trim();
    await transporter.sendMail({
      from: { name: senderName, address: senderEmail },
      to: String(testEmail).trim(),
      subject: `SMTP Test Successful — ${company.name}`,
      html: `<div style="font-family:Arial,sans-serif;padding:20px;border:1px solid #e2e8f0;border-radius:10px;max-width:520px;">
        <h2 style="margin:0 0 8px;color:#0f766e;">SMTP Connected Successfully</h2>
        <p style="margin:0 0 10px;color:#334155;">Your workspace <strong>${company.name}</strong> is ready to send email campaigns using <code>${cleanHost}:${cleanPort}</code>.</p>
        <small style="color:#64748b;">Sent at ${new Date().toLocaleString()}</small>
      </div>`,
      text: `SMTP Connected Successfully for ${company.name} via ${cleanHost}:${cleanPort}.`,
    });
    testSent = true;
  }

  if (company.smtpConfig) {
    company.smtpConfig.verifiedAt = new Date();
    await company.save();
  }

  return res.json({
    success: true,
    message: testSent
      ? `SMTP verified and test email sent to ${String(testEmail).trim()}.`
      : "SMTP connection verified successfully.",
    data: {
      verified: true,
      testSent,
      verifiedAt: company.smtpConfig?.verifiedAt || new Date(),
    },
  });
}

/**
 * DELETE /api/v1/settings/smtp
 */
async function resetSmtpConfig(req, res) {
  const company = await Company.findById(req.companyId);
  if (!company) throw new AppError(404, "Company workspace not found.");

  company.smtpConfig = {
    enabled: false,
    host: "",
    port: 587,
    secure: false,
    user: "",
    passEncrypted: "",
    fromName: "",
    fromEmail: "",
    replyTo: "",
    configuredAt: null,
    verifiedAt: null,
  };
  await company.save();

  return res.json({
    success: true,
    message: "Custom SMTP configuration cleared. Using system default.",
    data: {
      smtp: formatPublicSmtp(company.smtpConfig),
    },
  });
}

module.exports = {
  decryptSmtpPass,
  encryptSmtpPass,
  getSmtpConfig,
  updateSmtpConfig,
  testSmtpConfig,
  resetSmtpConfig,
};
