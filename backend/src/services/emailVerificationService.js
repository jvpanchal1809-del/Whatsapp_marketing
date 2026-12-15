const dns = require("dns");

// Explicit public DNS servers prevent Windows Node.js ECONNREFUSED on 127.0.0.1
const mxResolver = new dns.promises.Resolver();
mxResolver.setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);

const RFC_5322_EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function isValidEmailSyntax(email = "") {
  const clean = String(email || "").trim();
  if (!clean || clean.length > 254) return false;
  return RFC_5322_EMAIL_REGEX.test(clean);
}

async function resolveMxRecords(domain, timeoutMs = 4000) {
  const cleanDomain = String(domain || "").trim().toLowerCase();
  if (!cleanDomain) return [];

  const withTimeout = (promise) =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("MX lookup timed out")), timeoutMs)),
    ]);

  // Try direct MX first; if subdomain has ENODATA/empty MX, walk parent domains & A record (RFC 5321)
  const labels = cleanDomain.split(".").filter(Boolean);
  let lastNotFoundErr = null;

  for (let i = 0; i <= Math.max(0, labels.length - 2); i += 1) {
    const candidate = labels.slice(i).join(".");
    try {
      const mx = await withTimeout(mxResolver.resolveMx(candidate));
      if (Array.isArray(mx) && mx.length > 0) {
        return mx;
      }
    } catch (err) {
      if (i === 0 && err?.code === "ENOTFOUND") {
        lastNotFoundErr = err;
      } else if (err?.code === "NXDOMAIN" || err?.code === "ENOTFOUND") {
        lastNotFoundErr = err;
      }
      // On ENODATA / NODATA, try A record on the exact domain or walk up to parent domain MX
      if (i === 0) {
        try {
          const ipv4 = await withTimeout(mxResolver.resolve4(cleanDomain));
          if (Array.isArray(ipv4) && ipv4.length > 0) {
            return [{ exchange: cleanDomain, priority: 0 }];
          }
        } catch (_) {}
      }
    }
  }

  if (lastNotFoundErr) throw lastNotFoundErr;
  return [];
}

/**
 * Verifies an email address via RFC 5322 syntax check + DNS MX record lookup.
 * Returns { valid: boolean, status: "valid" | "invalid" | "unverified", reason?: string }.
 */
async function verifyEmailAddress(email, domainCache = new Map()) {
  const clean = String(email || "").trim().toLowerCase();
  if (!isValidEmailSyntax(clean)) {
    return { valid: false, status: "invalid", reason: "Invalid email syntax" };
  }

  const domain = clean.split("@")[1];
  if (!domain) {
    return { valid: false, status: "invalid", reason: "Missing email domain" };
  }

  if (domainCache.has(domain)) {
    return domainCache.get(domain);
  }

  try {
    const records = await resolveMxRecords(domain);
    const hasMx = Array.isArray(records) && records.length > 0;
    const result = hasMx
      ? { valid: true, status: "valid" }
      : { valid: false, status: "invalid", reason: `No MX records found for ${domain}` };
    domainCache.set(domain, result);
    return result;
  } catch (err) {
    // NXDOMAIN / ENOTFOUND / ENODATA mean domain has no mail server
    if (["ENOTFOUND", "ENODATA", "NXDOMAIN"].includes(err?.code)) {
      const result = { valid: false, status: "invalid", reason: `Domain ${domain} cannot receive mail (${err.code})` };
      domainCache.set(domain, result);
      return result;
    }
    // Transient DNS/network failure (e.g. offline test environment) -> unverified, allow send
    const fallback = { valid: true, status: "unverified", reason: err.message };
    domainCache.set(domain, fallback);
    return fallback;
  }
}

module.exports = {
  isValidEmailSyntax,
  resolveMxRecords,
  verifyEmailAddress,
};
