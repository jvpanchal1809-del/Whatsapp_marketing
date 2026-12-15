const jwt = require("jsonwebtoken");
const Company = require("../models/Company");
const User = require("../models/User");
const { AppError, isAllowedClientOrigin } = require("../utils/helpers");

async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const [scheme, token] = authorization.split(" ");

  if (scheme !== "Bearer" || !token) {
    return next(new AppError(401, "Authentication is required."));
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
      issuer: "whatsapp-business-suite",
      audience: "whatsapp-business-suite-api",
    });
  } catch (error) {
    return next(new AppError(401, "Invalid or expired access token."));
  }

  const user = await User.findById(payload.sub);
  if (!user || user.status !== "ACTIVE") {
    return next(new AppError(401, "This account is unavailable."));
  }

  if (user.companyId) {
    const company = await Company.findById(user.companyId);
    if (!company || company.status !== "ACTIVE") {
      return next(new AppError(403, "This company workspace is unavailable."));
    }
    req.company = company;
    req.companyId = user.companyId;
  } else if (user.role !== "SUPER_ADMIN") {
    return next(new AppError(403, "This account is not associated with a company workspace."));
  }

  req.user = user;
  return next();
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError(403, "You do not have permission to access this resource."));
    }

    return next();
  };
}

function requireCompany(req, res, next) {
  if (!req.user || !req.user.companyId) {
    return next(new AppError(403, "A company workspace is required for this resource."));
  }

  req.companyId = req.user.companyId;
  return next();
}

function verifyClientOrigin(req, res, next) {
  const origin = req.get("origin");

  if (isAllowedClientOrigin(origin, req)) {
    return next();
  }

  return next(new AppError(403, "Request origin is not allowed."));
}

module.exports = { authenticate, authorizeRoles, requireCompany, verifyClientOrigin };