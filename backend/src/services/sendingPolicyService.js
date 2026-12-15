const ContactDailyFrequency = require("../models/ContactDailyFrequency");
const {
  DEFAULT_TIMEZONE,
  normalizeTimezone,
  getWorkspaceDayKey,
  isTimezoneInQuietHours,
} = require("./timezoneService");

const DEFAULT_SENDING_POLICIES = Object.freeze({
  maxEmailsPerContactPerDay: 0,
  defaultTimezone: DEFAULT_TIMEZONE,
  defaultTimezoneMode: "CAMPAIGN_TZ",
  quietHours: { enabled: false, startHour: 21, endHour: 8 },
  requireManagerApproval: false,
  providerMaxEmailsPerMinute: 0,
  allowCampaignFrequencyOverride: true,
  allowCampaignQuietHoursOverride: true,
  allowCampaignTimezoneOverride: true,
  allowCampaignApprovalOverride: true,
});

function clampHour(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(23, Math.trunc(num)));
}

function normalizeSendingPolicies(company = {}) {
  const raw = company?.sendingPolicies || {};
  const fallbackTz = normalizeTimezone(company?.defaultTimezone, DEFAULT_TIMEZONE);
  const rawMax = Number(raw.maxEmailsPerContactPerDay ?? 0);
  const rawProv = Number(raw.providerMaxEmailsPerMinute ?? 0);

  return {
    maxEmailsPerContactPerDay: Number.isFinite(rawMax) && rawMax > 0 ? Math.min(100, Math.trunc(rawMax)) : 0,
    defaultTimezone: normalizeTimezone(raw.defaultTimezone || fallbackTz, DEFAULT_TIMEZONE),
    defaultTimezoneMode: raw.defaultTimezoneMode === "RECIPIENT_LOCAL" ? "RECIPIENT_LOCAL" : "CAMPAIGN_TZ",
    quietHours: {
      enabled: Boolean(raw.quietHours?.enabled),
      startHour: clampHour(raw.quietHours?.startHour, 21),
      endHour: clampHour(raw.quietHours?.endHour, 8),
    },
    requireManagerApproval: Boolean(raw.requireManagerApproval),
    providerMaxEmailsPerMinute: Number.isFinite(rawProv) && rawProv > 0 ? Math.min(5000, Math.trunc(rawProv)) : 0,
    allowCampaignFrequencyOverride: raw.allowCampaignFrequencyOverride !== false,
    allowCampaignQuietHoursOverride: raw.allowCampaignQuietHoursOverride !== false,
    allowCampaignTimezoneOverride: raw.allowCampaignTimezoneOverride !== false,
    allowCampaignApprovalOverride: raw.allowCampaignApprovalOverride !== false,
  };
}

function getProviderSendingLimits(policy = null) {
  const throttleMs = Math.max(0, Number.parseInt(process.env.EMAIL_THROTTLE_MS || "150", 10) || 150);
  const maxConcurrentBatches = Math.max(1, Number.parseInt(process.env.BATCH_CONCURRENCY || "5", 10) || 5);
  const envMaxPerHour = Math.max(0, Number.parseInt(process.env.SMTP_MAX_PER_HOUR || "0", 10) || 0);
  const smtpMode =
    process.env.SMTP_SIMULATE_ONLY === "true" || !process.env.SMTP_HOST || !process.env.SMTP_USER
      ? "SIMULATED_OR_CUSTOM"
      : "ENV_SMTP_CONFIGURED";
  const workspacePerMin = policy?.providerMaxEmailsPerMinute ? Number(policy.providerMaxEmailsPerMinute) : 0;
  const computedRatePerMin = throttleMs > 0 ? Math.floor((60000 / throttleMs) * maxConcurrentBatches) : 0;

  return {
    throttleMs,
    maxConcurrentBatches,
    envMaxPerHour,
    workspacePerMinute: workspacePerMin,
    estimatedMaxPerMinute: workspacePerMin > 0 ? workspacePerMin : computedRatePerMin,
    smtpMode,
  };
}

/**
 * Computes effective sending policy for a campaign.
 * Strict non-weakening guarantee: campaign overrides can tighten restrictions (when permitted)
 * but can NEVER loosen workspace daily caps, disable mandatory quiet hours, or bypass approval.
 */
function resolveEffectiveCampaignPolicy(company = {}, campaignOverrides = {}) {
  const globalPolicy = normalizeSendingPolicies(company);
  const campCapRaw = Number(campaignOverrides?.frequencyCap?.maxPerDay ?? 0);
  const campCap = Number.isFinite(campCapRaw) && campCapRaw > 0 ? Math.min(100, Math.trunc(campCapRaw)) : 0;

  // 1. Frequency cap: cannot exceed mandatory workspace cap (and cannot set 0 if global > 0)
  let effectiveMaxPerDay = globalPolicy.maxEmailsPerContactPerDay;
  if (globalPolicy.maxEmailsPerContactPerDay > 0) {
    if (globalPolicy.allowCampaignFrequencyOverride && campCap > 0) {
      effectiveMaxPerDay = Math.min(globalPolicy.maxEmailsPerContactPerDay, campCap);
    } else {
      effectiveMaxPerDay = globalPolicy.maxEmailsPerContactPerDay;
    }
  } else if (globalPolicy.allowCampaignFrequencyOverride && campCap > 0) {
    effectiveMaxPerDay = campCap;
  } else {
    effectiveMaxPerDay = 0;
  }

  // 2. Quiet hours: cannot disable workspace quiet hours; campaign override can only add/preserve restriction
  const campQuietRaw = campaignOverrides?.quietHours || {};
  const campQuiet = {
    enabled: Boolean(campQuietRaw.enabled),
    startHour: clampHour(campQuietRaw.startHour, globalPolicy.quietHours.startHour),
    endHour: clampHour(campQuietRaw.endHour, globalPolicy.quietHours.endHour),
  };

  let effectiveQuietHours = { ...globalPolicy.quietHours };
  if (globalPolicy.quietHours.enabled) {
    effectiveQuietHours = { ...globalPolicy.quietHours, enabled: true };
  } else if (globalPolicy.allowCampaignQuietHoursOverride && campQuiet.enabled) {
    effectiveQuietHours = { ...campQuiet, enabled: true };
  }

  // 3. Approval policy: workspace approval requirement is non-bypassable
  const campApprovalReq = Boolean(campaignOverrides?.requireApproval ?? campaignOverrides?.approval?.required);
  const effectiveApprovalRequired = Boolean(
    globalPolicy.requireManagerApproval || (globalPolicy.allowCampaignApprovalOverride && campApprovalReq)
  );

  // 4. Timezone config
  const campTzRaw = campaignOverrides?.timezoneConfig || {};
  const effectiveTimezoneMode = globalPolicy.allowCampaignTimezoneOverride && campTzRaw.mode === "RECIPIENT_LOCAL"
    ? "RECIPIENT_LOCAL"
    : (!globalPolicy.allowCampaignTimezoneOverride
        ? globalPolicy.defaultTimezoneMode
        : (campTzRaw.mode || globalPolicy.defaultTimezoneMode));

  const effectiveCampaignTimezone = globalPolicy.allowCampaignTimezoneOverride && campTzRaw.campaignTimezone
    ? normalizeTimezone(campTzRaw.campaignTimezone, globalPolicy.defaultTimezone)
    : globalPolicy.defaultTimezone;

  const effectiveFallbackTimezone = globalPolicy.allowCampaignTimezoneOverride && campTzRaw.fallbackTimezone
    ? normalizeTimezone(campTzRaw.fallbackTimezone, globalPolicy.defaultTimezone)
    : globalPolicy.defaultTimezone;

  const sendAtLocalTime =
    effectiveTimezoneMode === "RECIPIENT_LOCAL" && typeof campTzRaw.sendAtLocalTime === "string"
      ? campTzRaw.sendAtLocalTime.trim().slice(0, 5)
      : "";

  const providerLimits = getProviderSendingLimits(globalPolicy);

  return {
    globalPolicy,
    providerLimits,
    effective: {
      maxEmailsPerContactPerDay: effectiveMaxPerDay,
      workspaceCapTimezone: globalPolicy.defaultTimezone,
      quietHours: effectiveQuietHours,
      campaignQuietHours: globalPolicy.allowCampaignQuietHoursOverride && campQuiet.enabled ? campQuiet : null,
      requireManagerApproval: effectiveApprovalRequired,
      timezoneConfig: {
        mode: effectiveTimezoneMode,
        campaignTimezone: effectiveCampaignTimezone,
        fallbackTimezone: effectiveFallbackTimezone,
        sendAtLocalTime,
      },
      providerMaxEmailsPerMinute: globalPolicy.providerMaxEmailsPerMinute,
    },
    locks: {
      frequencyCapLockedByPolicy: !globalPolicy.allowCampaignFrequencyOverride,
      frequencyCapMaxAllowed: globalPolicy.maxEmailsPerContactPerDay,
      quietHoursMandatory: globalPolicy.quietHours.enabled,
      quietHoursLockedByPolicy: !globalPolicy.allowCampaignQuietHoursOverride || globalPolicy.quietHours.enabled,
      approvalMandatory: globalPolicy.requireManagerApproval,
      approvalLockedByPolicy: !globalPolicy.allowCampaignApprovalOverride || globalPolicy.requireManagerApproval,
      timezoneLockedByPolicy: !globalPolicy.allowCampaignTimezoneOverride,
    },
  };
}

/**
 * Checks whether refDate falls inside either mandatory workspace quiet hours OR campaign quiet hours.
 */
function isEffectiveQuietHoursActive(policyResolution, batchOrCampaignTz, refDate = new Date()) {
  const eff = policyResolution?.effective || {};
  const tz = normalizeTimezone(batchOrCampaignTz || eff.timezoneConfig?.campaignTimezone, DEFAULT_TIMEZONE);
  if (eff.quietHours?.enabled && isTimezoneInQuietHours(eff.quietHours, tz, refDate)) {
    return true;
  }
  if (eff.campaignQuietHours?.enabled && isTimezoneInQuietHours(eff.campaignQuietHours, tz, refDate)) {
    return true;
  }
  return false;
}

/**
 * Atomically reserves 1 daily marketing email slot for an individual contact inside a workspace.
 * Daily counter resets consistently at midnight in the workspace IANA timezone.
 */
async function claimDailyFrequencySlot({
  companyId,
  email,
  maxPerDay,
  timeZone = DEFAULT_TIMEZONE,
  refDate = new Date(),
}) {
  const cap = Number(maxPerDay || 0);
  const emailNormalized = String(email || "").trim().toLowerCase();
  const tz = normalizeTimezone(timeZone, DEFAULT_TIMEZONE);
  const dateKey = getWorkspaceDayKey(tz, refDate);

  if (!cap || cap <= 0 || !companyId || !emailNormalized) {
    return { allowed: true, unlimited: true, dateKey, timeZone: tz, sentCountAfter: null, maxPerDay: 0 };
  }

  const ttlExpiresAt = new Date(refDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  try {
    await ContactDailyFrequency.updateOne(
      { companyId, emailNormalized, dateKey },
      { $setOnInsert: { sentCount: 0, ttlExpiresAt } },
      { upsert: true }
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  const updated = await ContactDailyFrequency.findOneAndUpdate(
    {
      companyId,
      emailNormalized,
      dateKey,
      sentCount: { $lt: cap },
    },
    { $inc: { sentCount: 1 } },
    { returnDocument: "after" }
  ).lean();

  if (!updated) {
    return {
      allowed: false,
      unlimited: false,
      dateKey,
      timeZone: tz,
      sentCountAfter: cap,
      maxPerDay: cap,
    };
  }

  return {
    allowed: true,
    unlimited: false,
    dateKey,
    timeZone: tz,
    sentCountAfter: updated.sentCount,
    maxPerDay: cap,
  };
}

/**
 * Releases a claimed slot ONLY when pre-dispatch local guards abort before SMTP transport.
 */
async function releaseDailyFrequencySlot({ companyId, email, dateKey }) {
  const emailNormalized = String(email || "").trim().toLowerCase();
  if (!companyId || !emailNormalized || !dateKey) return;
  await ContactDailyFrequency.updateOne(
    { companyId, emailNormalized, dateKey, sentCount: { $gt: 0 } },
    { $inc: { sentCount: -1 } }
  ).catch(() => {});
}

module.exports = {
  DEFAULT_SENDING_POLICIES,
  normalizeSendingPolicies,
  getProviderSendingLimits,
  resolveEffectiveCampaignPolicy,
  isEffectiveQuietHoursActive,
  claimDailyFrequencySlot,
  releaseDailyFrequencySlot,
};
