const DEFAULT_TIMEZONE = "Asia/Kolkata";

function isValidIanaTimezone(tz) {
  if (!tz || typeof tz !== "string" || tz.trim().length > 64) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

function normalizeTimezone(tz, fallback = DEFAULT_TIMEZONE) {
  if (isValidIanaTimezone(tz)) return String(tz).trim();
  if (isValidIanaTimezone(fallback)) return String(fallback).trim();
  return DEFAULT_TIMEZONE;
}

function getLocalDateTimeParts(date = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const tz = normalizeTimezone(timeZone);
  const d = date instanceof Date ? date : new Date(date);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(d)) {
    if (p.type !== "literal") parts[p.type] = Number.parseInt(p.value, 10);
  }
  const hour = parts.hour === 24 ? 0 : (parts.hour || 0);
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour,
    minute: parts.minute || 0,
    second: parts.second || 0,
  };
}

/**
 * Converts a local calendar wall-clock time in an IANA timezone to a UTC Date.
 * Uses iterative refinement to remain accurate across DST spring-forward and fall-back transitions.
 */
function zonedLocalToUtc({ year, month, day, hour = 0, minute = 0, second = 0 }, timeZone = DEFAULT_TIMEZONE) {
  const tz = normalizeTimezone(timeZone);
  const targetNaiveMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);

  let guess = targetNaiveMs;
  for (let i = 0; i < 3; i++) {
    const local = getLocalDateTimeParts(new Date(guess), tz);
    const actualNaiveMs = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second, 0);
    const diff = targetNaiveMs - actualNaiveMs;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess);
}

function parseHourMinute(hhmm = "", fallbackHour = 9, fallbackMinute = 0) {
  const m = String(hhmm || "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return { hour: fallbackHour, minute: fallbackMinute };
  return { hour: Number.parseInt(m[1], 10), minute: Number.parseInt(m[2], 10) };
}

function resolveContactTimezone(contact, company, campaign) {
  if (isValidIanaTimezone(contact?.timezone)) return String(contact.timezone).trim();
  const customTz = contact?.customFields?.timezone || contact?.customFields?.timeZone;
  if (isValidIanaTimezone(customTz)) return String(customTz).trim();
  if (isValidIanaTimezone(campaign?.timezoneConfig?.fallbackTimezone)) return campaign.timezoneConfig.fallbackTimezone.trim();
  if (isValidIanaTimezone(company?.defaultTimezone)) return company.defaultTimezone.trim();
  if (isValidIanaTimezone(campaign?.timezoneConfig?.campaignTimezone)) return campaign.timezoneConfig.campaignTimezone.trim();
  return DEFAULT_TIMEZONE;
}

/**
 * Resolves the UTC execution Date for a recipient or campaign in their local IANA timezone.
 */
function computeScheduledUtcForTimezone({
  referenceDate = new Date(),
  campaignTimezone = DEFAULT_TIMEZONE,
  targetTimezone = DEFAULT_TIMEZONE,
  sendAtLocalTime = "",
  advanceIfPast = false,
  now = new Date(),
}) {
  const campTz = normalizeTimezone(campaignTimezone);
  const tgtTz = normalizeTimezone(targetTimezone, campTz);
  const refParts = getLocalDateTimeParts(referenceDate, campTz);
  const targetClock = sendAtLocalTime
    ? parseHourMinute(sendAtLocalTime, refParts.hour, refParts.minute)
    : { hour: refParts.hour, minute: refParts.minute };

  let utcDate = zonedLocalToUtc(
    {
      year: refParts.year,
      month: refParts.month,
      day: refParts.day,
      hour: targetClock.hour,
      minute: targetClock.minute,
      second: 0,
    },
    tgtTz
  );

  if (advanceIfPast && utcDate.getTime() < now.getTime()) {
    const nextDayRef = new Date(Date.UTC(refParts.year, refParts.month - 1, refParts.day + 1));
    utcDate = zonedLocalToUtc(
      {
        year: nextDayRef.getUTCFullYear(),
        month: nextDayRef.getUTCMonth() + 1,
        day: nextDayRef.getUTCDate(),
        hour: targetClock.hour,
        minute: targetClock.minute,
        second: 0,
      },
      tgtTz
    );
  }

  return utcDate;
}

/**
 * Advances a local recurrence slot using calendar arithmetic inside the configured IANA timezone
 * so DST transitions preserve the wall-clock hour cleanly and missed historical windows are skipped.
 */
function advanceOneRecurrenceStep(baseDate, recurrence = {}, timeZone = DEFAULT_TIMEZONE) {
  const tz = normalizeTimezone(timeZone);
  const p = getLocalDateTimeParts(baseDate, tz);
  const freq = String(recurrence.frequency || "NONE").toUpperCase();

  let targetYear = p.year;
  let targetMonth = p.month; // 1-based
  let targetDay = p.day;

  if (freq === "DAILY") {
    targetDay += 1;
  } else if (freq === "WEEKLY") {
    targetDay += 7;
  } else if (freq === "MONTHLY") {
    targetMonth += 1;
    // Clamp day of month safely (e.g. Jan 31 -> Feb 28/29)
    const daysInNextMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    targetDay = Math.min(targetDay, daysInNextMonth);
  } else if (freq === "CUSTOM") {
    const days = Math.max(1, Number.parseInt(recurrence.intervalDays, 10) || 1);
    targetDay += days;
  } else {
    return null;
  }

  const normalizedCal = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay));
  return zonedLocalToUtc(
    {
      year: normalizedCal.getUTCFullYear(),
      month: normalizedCal.getUTCMonth() + 1,
      day: normalizedCal.getUTCDate(),
      hour: p.hour,
      minute: p.minute,
      second: 0,
    },
    tz
  );
}

function computeNextFutureOccurrence(lastDate, recurrence = {}, timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const freq = String(recurrence?.frequency || "NONE").toUpperCase();
  if (freq === "NONE") return null;

  let nextDate = advanceOneRecurrenceStep(lastDate || now, recurrence, timeZone);
  let guard = 0;
  // SKIP_MISSED: never backfill expired occurrences if worker restarted after downtime
  while (nextDate && nextDate.getTime() <= now.getTime() && guard < 1000) {
    nextDate = advanceOneRecurrenceStep(nextDate, recurrence, timeZone);
    guard++;
  }

  if (!nextDate) return null;
  if (recurrence.endDate && nextDate.getTime() > new Date(recurrence.endDate).getTime()) {
    return null;
  }
  return nextDate;
}

function getWorkspaceDayKey(timeZone = DEFAULT_TIMEZONE, refDate = new Date()) {
  const { year, month, day } = getLocalDateTimeParts(refDate, timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isTimezoneInQuietHours(quietHours, timeZone = DEFAULT_TIMEZONE, refDate = new Date()) {
  if (!quietHours || !quietHours.enabled) return false;
  const start = Number(quietHours.startHour ?? 21);
  const end = Number(quietHours.endHour ?? 8);
  if (start === end) return false;
  const { hour } = getLocalDateTimeParts(refDate, timeZone);
  if (start > end) return hour >= start || hour < end;
  return hour >= start && hour < end;
}

module.exports = {
  DEFAULT_TIMEZONE,
  isValidIanaTimezone,
  normalizeTimezone,
  getLocalDateTimeParts,
  getWorkspaceDayKey,
  zonedLocalToUtc,
  parseHourMinute,
  resolveContactTimezone,
  computeScheduledUtcForTimezone,
  advanceOneRecurrenceStep,
  computeNextFutureOccurrence,
  isTimezoneInQuietHours,
};
