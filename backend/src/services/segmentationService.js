const mongoose = require("mongoose");
const Contact = require("../models/Contact");
const AudienceSegment = require("../models/AudienceSegment");
const { AppError } = require("../utils/helpers");

const ALLOWED_DIRECT_FIELDS = new Set([
  "name",
  "email",
  "phone",
  "groups",
  "tags",
  "lifecycleStage",
  "consentStatus",
  "source",
  "companyName",
  "designation",
  "industry",
  "city",
  "country",
  "leadScore",
  "leadCategory",
  "lastEngagedAt",
  "createdAt",
  "updatedAt",
]);

const NUMERIC_FIELDS = new Set(["leadScore"]);
const DATE_FIELDS = new Set(["lastEngagedAt", "createdAt", "updatedAt"]);

function escapeRegex(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveSafeFieldPath(rawField = "") {
  const field = String(rawField || "").trim();
  if (!field || field.startsWith("$") || field.includes("..")) {
    throw new AppError(400, `Unsupported segmentation field: ${field}`);
  }
  if (ALLOWED_DIRECT_FIELDS.has(field)) return field;
  if (field.startsWith("customFields.")) {
    const subKey = field.slice("customFields.".length);
    if (!/^[a-zA-Z0-9_ -]{1,80}$/.test(subKey) || ["__proto__", "constructor", "prototype"].includes(subKey.toLowerCase())) {
      throw new AppError(400, `Invalid custom field key: ${subKey}`);
    }
    return `customFields.${subKey}`;
  }
  // Allow shorthand alias "company" -> companyName
  if (field === "company") return "companyName";
  throw new AppError(400, `Field "${field}" is not allowed in dynamic segmentation.`);
}

function coerceConditionValue(fieldPath, rawValue) {
  if (NUMERIC_FIELDS.has(fieldPath)) {
    const n = Number(rawValue);
    if (Number.isNaN(n)) throw new AppError(400, `Numeric value required for ${fieldPath}`);
    return n;
  }
  if (DATE_FIELDS.has(fieldPath)) {
    const d = new Date(rawValue);
    if (Number.isNaN(d.getTime())) throw new AppError(400, `Valid date required for ${fieldPath}`);
    return d;
  }
  return rawValue;
}

function buildConditionClause(cond = {}) {
  const fieldPath = resolveSafeFieldPath(cond.field);
  const op = String(cond.operator || "equals").trim();
  const val = cond.value;

  switch (op) {
    case "equals": {
      if (typeof val === "string" && !NUMERIC_FIELDS.has(fieldPath) && !DATE_FIELDS.has(fieldPath)) {
        return { [fieldPath]: { $regex: `^${escapeRegex(val.trim())}$`, $options: "i" } };
      }
      return { [fieldPath]: coerceConditionValue(fieldPath, val) };
    }
    case "not_equals": {
      if (typeof val === "string" && !NUMERIC_FIELDS.has(fieldPath) && !DATE_FIELDS.has(fieldPath)) {
        return { [fieldPath]: { $not: new RegExp(`^${escapeRegex(val.trim())}$`, "i") } };
      }
      return { [fieldPath]: { $ne: coerceConditionValue(fieldPath, val) } };
    }
    case "contains":
      return { [fieldPath]: { $regex: escapeRegex(String(val ?? "").trim()), $options: "i" } };
    case "not_contains":
      return { [fieldPath]: { $not: new RegExp(escapeRegex(String(val ?? "").trim()), "i") } };
    case "starts_with":
      return { [fieldPath]: { $regex: `^${escapeRegex(String(val ?? "").trim())}`, $options: "i" } };
    case "ends_with":
      return { [fieldPath]: { $regex: `${escapeRegex(String(val ?? "").trim())}$`, $options: "i" } };
    case "gt":
      return { [fieldPath]: { $gt: coerceConditionValue(fieldPath, val) } };
    case "lt":
      return { [fieldPath]: { $lt: coerceConditionValue(fieldPath, val) } };
    case "between": {
      const fromVal = coerceConditionValue(fieldPath, val);
      const toVal = coerceConditionValue(fieldPath, cond.valueTo ?? val);
      return { [fieldPath]: { $gte: fromVal, $lte: toVal } };
    }
    case "exists":
      return { [fieldPath]: { $exists: true, $nin: [null, ""] } };
    case "not_exists":
      return { $or: [{ [fieldPath]: { $exists: false } }, { [fieldPath]: null }, { [fieldPath]: "" }] };
    case "within_last_n_days": {
      const days = Math.max(1, Math.min(3650, Number.parseInt(val, 10) || 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      return { [fieldPath]: { $gte: since } };
    }
    default:
      throw new AppError(400, `Unsupported segmentation operator: ${op}`);
  }
}

function buildSegmentMongoFilter(companyId, segmentDef = {}) {
  const baseFilter = {
    companyId: new mongoose.Types.ObjectId(companyId),
    deletedAt: null,
  };

  const groups = Array.isArray(segmentDef.groups) ? segmentDef.groups : [];
  if (!groups.length && Array.isArray(segmentDef.conditions) && segmentDef.conditions.length) {
    groups.push({ logic: segmentDef.logic || "AND", conditions: segmentDef.conditions });
  }

  const groupClauses = [];
  for (const grp of groups) {
    const conds = Array.isArray(grp.conditions) ? grp.conditions : [];
    if (!conds.length) continue;
    const built = conds.map(buildConditionClause);
    if (built.length === 1) {
      groupClauses.push(built[0]);
    } else {
      groupClauses.push(String(grp.logic || "AND").toUpperCase() === "OR" ? { $or: built } : { $and: built });
    }
  }

  if (!groupClauses.length) return baseFilter;
  if (groupClauses.length === 1) return { ...baseFilter, ...groupClauses[0] };

  const rootOp = String(segmentDef.logic || "AND").toUpperCase() === "OR" ? "$or" : "$and";
  return { ...baseFilter, [rootOp]: groupClauses };
}

async function evaluateSegmentPreview(companyId, segmentDef = {}, limit = 25) {
  const filter = buildSegmentMongoFilter(companyId, segmentDef);
  const [count, sample] = await Promise.all([
    Contact.countDocuments(filter),
    Contact.find(filter)
      .select("name email phone groups tags lifecycleStage leadScore industry companyName city country")
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean(),
  ]);
  return { count, sample };
}

async function resolveSegmentContacts(companyId, segmentId) {
  if (!mongoose.isValidObjectId(segmentId)) {
    throw new AppError(400, "Invalid audience segment ID.");
  }
  const segment = await AudienceSegment.findOne({ _id: segmentId, companyId }).lean();
  if (!segment) {
    throw new AppError(404, "Audience segment not found.");
  }
  const filter = buildSegmentMongoFilter(companyId, segment);
  const contacts = await Contact.find(filter).sort({ updatedAt: -1 }).lean();
  await AudienceSegment.updateOne(
    { _id: segment._id },
    { $set: { cachedCount: contacts.length, lastEvaluatedAt: new Date() } }
  ).catch(() => {});
  return contacts;
}

module.exports = {
  buildSegmentMongoFilter,
  evaluateSegmentPreview,
  resolveSegmentContacts,
};
