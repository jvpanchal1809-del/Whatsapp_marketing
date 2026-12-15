const crypto = require("crypto");
const QRCode = require("qrcode");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret(byteLength = 20) {
  return base32Encode(crypto.randomBytes(byteLength));
}

function computeHotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  let tmp = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, "0");
}

function verifyTotpToken(secretBase32, candidateToken, options = {}) {
  const { nowMs = Date.now(), stepSec = 30, window = 1, lastUsedStep = -1 } = options;
  const cleanToken = String(candidateToken || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanToken) || !secretBase32) {
    return { valid: false, replayed: false, matchedStep: null };
  }

  const currentStep = Math.floor(nowMs / 1000 / stepSec);
  const tokenBuf = Buffer.from(cleanToken, "utf8");

  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = computeHotp(secretBase32, step, 6);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (expectedBuf.length === tokenBuf.length && crypto.timingSafeEqual(expectedBuf, tokenBuf)) {
      if (typeof lastUsedStep === "number" && step <= lastUsedStep) {
        return { valid: false, replayed: true, matchedStep: step };
      }
      return { valid: true, replayed: false, matchedStep: step };
    }
  }
  return { valid: false, replayed: false, matchedStep: null };
}

function getTwoFactorEncryptionKey() {
  const raw = process.env.TWO_FACTOR_ENCRYPTION_KEY || process.env.EMAIL_ENCRYPTION_KEY || process.env.JWT_ACCESS_SECRET;
  if (!raw || raw.length < 16) {
    throw new Error("Encryption secret (TWO_FACTOR_ENCRYPTION_KEY or JWT_ACCESS_SECRET) must be configured.");
  }
  return crypto.createHash("sha256").update(String(raw)).digest();
}

function encryptSecret(plaintext) {
  const key = getTwoFactorEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function decryptSecret(payload) {
  if (!payload || !String(payload).includes(":")) return "";
  const [ivB64, tagB64, dataB64] = String(payload).split(":");
  const key = getTwoFactorEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

function normalizeRecoveryCode(code = "") {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function hashRecoveryCode(code) {
  return crypto.createHash("sha256").update(normalizeRecoveryCode(code)).digest("hex");
}

function generateRecoveryCodes(count = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // avoids 0/O and 1/I confusion
  const plainCodes = [];
  const hashes = [];
  for (let i = 0; i < count; i++) {
    let raw = "";
    const bytes = crypto.randomBytes(8);
    for (let j = 0; j < 8; j++) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    hashes.push(hashRecoveryCode(formatted));
  }
  return { plainCodes, hashes };
}

function buildOtpAuthUri({ secret, accountName, issuer = "Gitakshmi Marketing Suite" }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName || "user")}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

async function generateQrDataUrl(otpauthUri) {
  return QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
}

module.exports = {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  computeHotp,
  verifyTotpToken,
  encryptSecret,
  decryptSecret,
  normalizeRecoveryCode,
  hashRecoveryCode,
  generateRecoveryCodes,
  buildOtpAuthUri,
  generateQrDataUrl,
};
