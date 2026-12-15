class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
  }
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function publicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    companyId: user.companyId ? user.companyId.toString() : null,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  };
}

function publicCompany(company) {
  if (!company) return null;

  return {
    id: company._id.toString(),
    name: company.name,
    status: company.status,
    defaultTimezone: company.defaultTimezone || "Asia/Kolkata",
    requireTwoFactorForTeam: Boolean(company.requireTwoFactorForTeam),
  };
}

function isAllowedClientOrigin(origin, req) {
  if (!origin) return true;

  const normalizedOrigin = origin.trim().replace(/\/$/, "");

  if (req) {
    const host = req.get("host");
    const forwardedHost = req.get("x-forwarded-host");
    const protocol = req.protocol || "http";

    if (host && normalizedOrigin === `${protocol}://${host}`) {
      return true;
    }
    if (forwardedHost) {
      const forwardedHostClean = forwardedHost.split(",")[0].trim();
      if (
        normalizedOrigin === `http://${forwardedHostClean}` ||
        normalizedOrigin === `https://${forwardedHostClean}` ||
        normalizedOrigin === `${protocol}://${forwardedHostClean}`
      ) {
        return true;
      }
    }
  }

  const configuredOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);

  if (configuredOrigins.includes("*") || configuredOrigins.includes(normalizedOrigin)) {
    return true;
  }

  try {
    const originUrl = new URL(normalizedOrigin);
    for (const allowed of configuredOrigins) {
      if (allowed === "*") return true;
      const allowedUrl = new URL(allowed.startsWith("http") ? allowed : `http://${allowed}`);
      if (allowedUrl.hostname === originUrl.hostname) {
        return true;
      }
    }
  } catch (_) {}

  return false;
}

function isLocalHostname(urlStr = "") {
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(String(urlStr).trim());
}

/**
 * Resolves the clean public domain base URL without dev ports in production.
 */
function getPublicBaseUrl(req = null) {
  const envPublicUrl = (process.env.PUBLIC_APP_URL || process.env.TRACKING_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");

  const configuredOrigins = (process.env.CLIENT_URL || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  let reqOrigin = "";
  if (req) {
    const fwdHost = req.get?.("x-forwarded-host")?.split(",")[0]?.trim();
    const fwdProto = req.get?.("x-forwarded-proto")?.split(",")[0]?.trim() || req.protocol || "https";
    const headerOrigin = req.get?.("origin")?.trim().replace(/\/+$/, "");
    const host = req.get?.("host")?.trim();

    if (fwdHost && !isLocalHostname(`http://${fwdHost}`)) {
      reqOrigin = `${fwdProto}://${fwdHost}`;
    } else if (headerOrigin && !isLocalHostname(headerOrigin)) {
      reqOrigin = headerOrigin;
    } else if (host && !isLocalHostname(`http://${host}`)) {
      reqOrigin = `${req.protocol || "https"}://${host}`;
    } else if (headerOrigin) {
      reqOrigin = headerOrigin;
    } else if (host) {
      reqOrigin = `${req.protocol || "http"}://${host}`;
    }
  }

  if (reqOrigin && !isLocalHostname(reqOrigin)) {
    return reqOrigin;
  }

  if (envPublicUrl) {
    return envPublicUrl;
  }

  const httpsPublic = configuredOrigins.find((o) => o.startsWith("https://") && !isLocalHostname(o));
  if (httpsPublic) return httpsPublic;

  const anyPublic = configuredOrigins.find((o) => !isLocalHostname(o));
  if (anyPublic) return anyPublic;

  if (reqOrigin) return reqOrigin;
  if (configuredOrigins[0]) return configuredOrigins[0];

  return `http://localhost:${process.env.PORT || 9009}`;
}

module.exports = { AppError, getPublicBaseUrl, isAllowedClientOrigin, normalizeEmail, publicCompany, publicUser };