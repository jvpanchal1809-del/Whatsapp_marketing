const mongoose = require("mongoose");
const AudienceSegment = require("../models/AudienceSegment");
const SuppressionList = require("../models/SuppressionList");
const Contact = require("../models/Contact");
const { evaluateSegmentPreview } = require("../services/segmentationService");
const { suppressRecipient, removeSuppression } = require("../services/suppressionService");
const { AppError } = require("../utils/helpers");

async function listSegments(req, res) {
  const segments = await AudienceSegment.find({ companyId: req.companyId })
    .sort({ updatedAt: -1 })
    .lean();
  return res.json({ success: true, data: { segments } });
}

async function previewSegment(req, res) {
  const { logic = "AND", groups = [], conditions = [] } = req.body || {};
  const result = await evaluateSegmentPreview(req.companyId, { logic, groups, conditions });
  return res.json({ success: true, data: result });
}

async function createSegment(req, res) {
  const { name, description = "", logic = "AND", groups = [], conditions = [] } = req.body || {};
  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "Segment name must be at least 2 characters.");
  }

  const normalizedGroups = Array.isArray(groups) && groups.length
    ? groups
    : (Array.isArray(conditions) && conditions.length ? [{ logic, conditions }] : []);

  const preview = await evaluateSegmentPreview(req.companyId, { logic, groups: normalizedGroups }, 1);

  const segment = await AudienceSegment.create({
    companyId: req.companyId,
    name: name.trim().slice(0, 120),
    description: String(description || "").trim().slice(0, 300),
    logic: String(logic).toUpperCase() === "OR" ? "OR" : "AND",
    groups: normalizedGroups,
    cachedCount: preview.count,
    lastEvaluatedAt: new Date(),
    createdBy: req.user._id,
  });

  return res.status(201).json({ success: true, data: { segment } });
}

async function deleteSegment(req, res) {
  const { segmentId } = req.params;
  if (!mongoose.isValidObjectId(segmentId)) {
    throw new AppError(404, "Segment not found.");
  }
  const deleted = await AudienceSegment.findOneAndDelete({ _id: segmentId, companyId: req.companyId });
  if (!deleted) {
    throw new AppError(404, "Segment not found.");
  }
  return res.json({ success: true, data: { deleted: true } });
}

async function listSuppression(req, res) {
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const reason = typeof req.query.reason === "string" ? req.query.reason.trim().toUpperCase() : "";
  const query = { companyId: req.companyId };
  if (reason && ["UNSUBSCRIBED", "HARD_BOUNCE", "SPAM_COMPLAINT", "INVALID_EMAIL", "MANUAL_BLOCK", "CONSENT_REVOKED"].includes(reason)) {
    query.reason = reason;
  }
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$or = [
      { email: { $regex: escaped, $options: "i" } },
      { phone: { $regex: escaped, $options: "i" } },
    ];
  }

  const [entries, total] = await Promise.all([
    SuppressionList.find(query).sort({ suppressedAt: -1 }).limit(200).lean(),
    SuppressionList.countDocuments(query),
  ]);
  return res.json({ success: true, data: { entries, total } });
}

async function addSuppression(req, res) {
  const { email = "", phone = "", reason = "MANUAL_BLOCK", notes = "" } = req.body || {};
  if (!String(email).trim() && !String(phone).trim()) {
    throw new AppError(400, "Provide an email or phone number to suppress.");
  }
  const entry = await suppressRecipient({
    companyId: req.companyId,
    email,
    phone,
    reason,
    source: "admin",
    notes,
  });
  return res.status(201).json({ success: true, data: { entry } });
}

async function deleteSuppression(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(404, "Suppression entry not found.");
  }
  const existing = await SuppressionList.findOne({ _id: id, companyId: req.companyId });
  if (!existing) {
    throw new AppError(404, "Suppression entry not found.");
  }
  await removeSuppression(req.companyId, { email: existing.email, phone: existing.phone });
  if (existing.email || existing.phone) {
    const or = [];
    if (existing.email) or.push({ email: existing.email });
    if (existing.phone) or.push({ phone: existing.phone });
    if (or.length) {
      await Contact.updateMany(
        { companyId: req.companyId, $or: or, consentStatus: "OPTED_OUT" },
        { $set: { consentStatus: "UNKNOWN" } }
      ).catch(() => {});
    }
  }
  return res.json({ success: true, data: { removed: true } });
}

module.exports = {
  listSegments,
  previewSegment,
  createSegment,
  deleteSegment,
  listSuppression,
  addSuppression,
  deleteSuppression,
};
