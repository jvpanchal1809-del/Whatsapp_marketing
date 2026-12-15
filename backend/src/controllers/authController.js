const authService = require("../services/authService");

const REFRESH_COOKIE_NAME = "refreshToken";

function refreshCookieOptions(req) {
  const refreshDays = Number(process.env.REFRESH_TOKEN_DAYS || 30);
  const isHttps = req ? Boolean(req.secure || req.get("x-forwarded-proto") === "https") : false;
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: refreshDays * 24 * 60 * 60 * 1000,
  };
}

function clearRefreshCookie(res, req) {
  const { httpOnly, secure, sameSite, path } = refreshCookieOptions(req);
  res.clearCookie(REFRESH_COOKIE_NAME, { httpOnly, secure, sameSite, path });
}

function sendSession(res, session, statusCode = 200, req) {
  res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, refreshCookieOptions(req));
  return res.status(statusCode).json({
    success: true,
    data: {
      user: session.user,
      company: session.company,
      accessToken: session.accessToken,
    },
  });
}

async function register(req, res) {
  const session = await authService.register(req.body);
  return sendSession(res, session, 201, req);
}

async function login(req, res) {
  const session = await authService.login(req.body);
  if (session.requiresTwoFactor) {
    return res.status(200).json({
      success: true,
      data: {
        requiresTwoFactor: true,
        challengeToken: session.challengeToken,
        user: session.user,
        company: session.company,
      },
    });
  }
  return sendSession(res, session, 200, req);
}

async function verifyTwoFactorLogin(req, res) {
  const session = await authService.verifyTwoFactorLogin(req.body || {});
  return sendSession(res, session, 200, req);
}

async function startTwoFactorEnrollment(req, res) {
  const result = await authService.startTwoFactorEnrollment(req.user);
  return res.json({ success: true, data: result });
}

async function confirmTwoFactorEnrollment(req, res) {
  const result = await authService.confirmTwoFactorEnrollment(req.user, req.body?.code);
  return res.json({ success: true, data: result });
}

async function disableTwoFactor(req, res) {
  const result = await authService.disableTwoFactor(req.user, req.body || {});
  clearRefreshCookie(res, req);
  return res.json({ success: true, data: result });
}

async function regenerateRecoveryCodes(req, res) {
  const result = await authService.regenerateRecoveryCodes(req.user, req.body || {});
  return res.json({ success: true, data: result });
}

async function currentUser(req, res) {
  const profile = await authService.getCurrentUser(req.user);
  return res.json({ success: true, data: profile });
}

async function createAgent(req, res) {
  const agent = await authService.createAgent(req.user, req.body);
  return res.status(201).json({ success: true, data: { user: agent } });
}

async function refresh(req, res, next) {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!token) {
      return res.json({
        success: true,
        data: { authenticated: false, accessToken: null },
      });
    }
    const session = await authService.refresh(token);
    return sendSession(res, session, 200, req);
  } catch (error) {
    clearRefreshCookie(res, req);
    return next(error);
  }
}

async function logout(req, res) {
  await authService.logout(req.cookies[REFRESH_COOKIE_NAME]);
  clearRefreshCookie(res, req);
  return res.json({ success: true, message: "Logged out successfully." });
}

module.exports = {
  confirmTwoFactorEnrollment,
  createAgent,
  currentUser,
  disableTwoFactor,
  login,
  logout,
  refresh,
  regenerateRecoveryCodes,
  register,
  startTwoFactorEnrollment,
  verifyTwoFactorLogin,
};