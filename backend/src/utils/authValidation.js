const { AppError, normalizeEmail } = require("./helpers");

function requireObjectBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "A JSON object is required.");
  }
}

function validateRegistration(body) {
  requireObjectBody(body);
  const { name, companyName, email, phone, password } = body;

  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
    throw new AppError(400, "Name must be between 2 and 120 characters.");
  }
  if (typeof companyName !== "string" || companyName.trim().length < 2 || companyName.trim().length > 120) {
    throw new AppError(400, "Company name must be between 2 and 120 characters.");
  }
  if (typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new AppError(400, "A valid email address is required.");
  }
  if (typeof phone !== "string" || !/^\+?[0-9().\-\s]{7,32}$/.test(phone.trim()) || phone.replace(/\D/g, "").length < 7) {
    throw new AppError(400, "A valid phone number is required.");
  }
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError(400, "Password must be at least 8 characters and no more than 72 bytes.");
  }

  return {
    name: name.trim(),
    companyName: companyName.trim(),
    email: normalizeEmail(email),
    phone: phone.trim(),
    password,
  };
}

function validateLogin(body) {
  requireObjectBody(body);
  const { email, password } = body;

  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new AppError(400, "A valid email address is required.");
  }
  if (typeof password !== "string" || password.length === 0 || Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError(400, "Password is required.");
  }

  return { email: normalizeEmail(email), password };
}

function validateAgent(body) {
  requireObjectBody(body);
  const { name, email, phone, password } = body;

  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
    throw new AppError(400, "Name must be between 2 and 120 characters.");
  }
  if (typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new AppError(400, "A valid email address is required.");
  }
  if (typeof phone !== "string" || !/^\+?[0-9().\-\s]{7,32}$/.test(phone.trim()) || phone.replace(/\D/g, "").length < 7) {
    throw new AppError(400, "A valid phone number is required.");
  }
  if (typeof password !== "string" || password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError(400, "Agent password must be at least 12 characters and no more than 72 bytes.");
  }

  return {
    name: name.trim(),
    email: normalizeEmail(email),
    phone: phone.trim(),
    password,
  };
}

function teamMemberRole(ownerRole, requestedRole) {
  const role = requestedRole === undefined ? "AGENT" : requestedRole;
  if (!["COMPANY_OWNER", "COMPANY_ADMIN"].includes(ownerRole)
    || !["AGENT", "COMPANY_ADMIN"].includes(role)
    || (ownerRole === "COMPANY_ADMIN" && role !== "AGENT")) {
    throw new AppError(403, "You cannot create an account with that role.");
  }
  return role;
}

module.exports = { teamMemberRole, validateAgent, validateLogin, validateRegistration };
