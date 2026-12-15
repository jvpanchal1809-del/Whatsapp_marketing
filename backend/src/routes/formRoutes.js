const express = require("express");
const mongoose = require("mongoose");
const FormDefinition = require("../models/FormDefinition");
const FormSubmission = require("../models/FormSubmission");
const LandingPage = require("../models/LandingPage");
const LandingPageEvent = require("../models/LandingPageEvent");
const {
  resolveUniqueSlug,
  sanitizeFormFields,
  safeColor,
  safeRedirectUrl,
  sanitizeCustomPageCss,
} = require("../services/landingPageService");
const { sanitizeEmailHtml } = require("../services/templateLintService");
const { sanitizeCsvCell } = require("../services/excelImportService");
const { authenticate, authorizeRoles, requireCompany, verifyClientOrigin } = require("../middleware/authMiddleware");
const { AppError } = require("../utils/helpers");

const router = express.Router();

router.use(authenticate, authorizeRoles("COMPANY_OWNER", "COMPANY_ADMIN", "MARKETING_MANAGER"), requireCompany);

function sanitizeFormTheme(raw = {}) {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    primaryColor: safeColor(raw.primaryColor, "#0f766e"),
    buttonBgColor: safeColor(raw.buttonBgColor || raw.primaryColor, "#0f766e"),
    buttonTextColor: safeColor(raw.buttonTextColor, "#ffffff"),
    backgroundColor: safeColor(raw.backgroundColor, "#f8fafc"),
    cardBackground: safeColor(raw.cardBackground, "#ffffff"),
    borderRadius: Math.max(4, Math.min(24, Number(raw.borderRadius ?? 12) || 12)),
    submitButtonText: String(raw.submitButtonText || "Submit Inquiry").trim().slice(0, 80) || "Submit Inquiry",
  };
}

function sanitizePageTheme(raw = {}) {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    primaryColor: safeColor(raw.primaryColor, "#0f766e"),
    accentColor: safeColor(raw.accentColor, "#1d4ed8"),
    backgroundColor: safeColor(raw.backgroundColor, "#f8fafc"),
    surfaceColor: safeColor(raw.surfaceColor, "#ffffff"),
    textColor: safeColor(raw.textColor, "#0f172a"),
    fontFamily: String(raw.fontFamily || "Inter, system-ui, -apple-system, sans-serif").trim().slice(0, 120),
    maxWidth: Math.max(640, Math.min(1400, Number(raw.maxWidth ?? 1080) || 1080)),
  };
}

function sanitizeStringArray(arr, limit = 20) {
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.map((v) => String(v || "").trim()).filter(Boolean))].slice(0, limit);
}

router.get("/forms", async (req, res) => {
  const forms = await FormDefinition.find({ companyId: req.companyId }).sort({ createdAt: -1 }).lean();
  return res.json({ success: true, data: { forms } });
});

router.post("/forms", verifyClientOrigin, async (req, res) => {
  const {
    name,
    slug,
    title,
    description,
    fields,
    consentText,
    consentRequired,
    subscriptionTopics,
    submitAction,
    successMessage,
    redirectUrl,
    groupName,
    tagsToApply,
    syncToCrm,
    notifyEmails,
    theme,
    status,
  } = req.body || {};

  if (!name || String(name).trim().length < 2) throw new AppError(400, "Form name required.");
  const cleanFields = fields !== undefined ? sanitizeFormFields(fields) : null;
  if (fields !== undefined && !cleanFields) {
    throw new AppError(400, "At least one valid form field is required.");
  }

  const finalSlug = await resolveUniqueSlug(FormDefinition, slug || name, "form");
  const cleanRedirect = safeRedirectUrl(redirectUrl);

  const form = await FormDefinition.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: String(name).trim(),
    slug: finalSlug,
    ...(title !== undefined ? { title: String(title).trim() } : {}),
    ...(description !== undefined ? { description: String(description).trim() } : {}),
    ...(cleanFields ? { fields: cleanFields } : {}),
    ...(consentText !== undefined ? { consentText: String(consentText).trim() } : {}),
    ...(consentRequired !== undefined ? { consentRequired: Boolean(consentRequired) } : {}),
    ...(Array.isArray(subscriptionTopics) ? { subscriptionTopics: sanitizeStringArray(subscriptionTopics, 15) } : {}),
    submitAction: submitAction === "REDIRECT" && cleanRedirect ? "REDIRECT" : "MESSAGE",
    ...(successMessage !== undefined ? { successMessage: String(successMessage).trim() } : {}),
    redirectUrl: cleanRedirect,
    ...(groupName !== undefined ? { groupName: String(groupName).trim() || "Form Leads" } : {}),
    tagsToApply: sanitizeStringArray(tagsToApply, 20),
    syncToCrm: Boolean(syncToCrm),
    notifyEmails: sanitizeStringArray(notifyEmails, 10),
    ...(theme ? { theme: sanitizeFormTheme(theme) } : {}),
    status: status === "DRAFT" ? "DRAFT" : "PUBLISHED",
  });
  return res.status(201).json({ success: true, data: { form } });
});

router.patch("/forms/:id", verifyClientOrigin, async (req, res) => {
  const {
    name,
    slug,
    title,
    description,
    fields,
    consentText,
    consentRequired,
    subscriptionTopics,
    submitAction,
    successMessage,
    redirectUrl,
    groupName,
    tagsToApply,
    syncToCrm,
    notifyEmails,
    theme,
    status,
  } = req.body || {};

  const form = await FormDefinition.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!form) throw new AppError(404, "Form not found.");

  if (name !== undefined && String(name).trim().length >= 2) form.name = String(name).trim();
  if (slug !== undefined && String(slug).trim() && String(slug).trim().toLowerCase() !== form.slug) {
    form.slug = await resolveUniqueSlug(FormDefinition, slug, form.name, form._id);
  }
  if (title !== undefined) form.title = String(title).trim();
  if (description !== undefined) form.description = String(description).trim();
  if (fields !== undefined) {
    const cleanFields = sanitizeFormFields(fields);
    if (!cleanFields) throw new AppError(400, "At least one valid form field is required.");
    form.fields = cleanFields;
  }
  if (consentText !== undefined) form.consentText = String(consentText).trim();
  if (consentRequired !== undefined) form.consentRequired = Boolean(consentRequired);
  if (Array.isArray(subscriptionTopics)) form.subscriptionTopics = sanitizeStringArray(subscriptionTopics, 15);
  if (redirectUrl !== undefined) form.redirectUrl = safeRedirectUrl(redirectUrl);
  if (submitAction !== undefined) {
    form.submitAction = submitAction === "REDIRECT" && form.redirectUrl ? "REDIRECT" : "MESSAGE";
  }
  if (successMessage !== undefined) form.successMessage = String(successMessage).trim();
  if (groupName !== undefined) form.groupName = String(groupName).trim() || "Form Leads";
  if (tagsToApply !== undefined) form.tagsToApply = sanitizeStringArray(tagsToApply, 20);
  if (syncToCrm !== undefined) form.syncToCrm = Boolean(syncToCrm);
  if (notifyEmails !== undefined) form.notifyEmails = sanitizeStringArray(notifyEmails, 10);
  if (theme !== undefined) form.theme = sanitizeFormTheme(theme);
  if (status && ["DRAFT", "PUBLISHED"].includes(status)) form.status = status;

  await form.save();
  return res.json({ success: true, data: { form } });
});

router.post("/forms/:id/duplicate", verifyClientOrigin, async (req, res) => {
  const source = await FormDefinition.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!source) throw new AppError(404, "Form not found.");

  const copyName = `${source.name} (Copy)`.slice(0, 140);
  const newSlug = await resolveUniqueSlug(FormDefinition, copyName, "form");
  const cloned = await FormDefinition.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: copyName,
    slug: newSlug,
    title: source.title,
    description: source.description,
    fields: source.fields,
    consentText: source.consentText,
    consentRequired: source.consentRequired !== false,
    subscriptionTopics: source.subscriptionTopics || [],
    submitAction: source.submitAction || "MESSAGE",
    successMessage: source.successMessage,
    redirectUrl: source.redirectUrl || "",
    groupName: source.groupName || "Form Leads",
    tagsToApply: source.tagsToApply || [],
    syncToCrm: Boolean(source.syncToCrm),
    notifyEmails: source.notifyEmails || [],
    theme: source.theme || {},
    status: "DRAFT",
    viewsCount: 0,
    startsCount: 0,
    submissionsCount: 0,
  });
  return res.status(201).json({ success: true, data: { form: cloned } });
});

router.get("/forms/:id/submissions", async (req, res) => {
  const form = await FormDefinition.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!form) throw new AppError(404, "Form not found.");
  const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
  const submissions = await FormSubmission.find({ formId: form._id, companyId: req.companyId })
    .populate("landingPageId", "name slug")
    .populate("contactId", "name email phone groups tags")
    .sort({ submittedAt: -1 })
    .limit(limit)
    .lean();
  return res.json({ success: true, data: { form, submissions } });
});

router.get("/forms/:id/submissions/export", async (req, res) => {
  const form = await FormDefinition.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!form) throw new AppError(404, "Form not found.");

  const submissions = await FormSubmission.find({ formId: form._id, companyId: req.companyId })
    .populate("landingPageId", "name slug")
    .sort({ submittedAt: -1 })
    .limit(5000)
    .lean();

  const fieldKeys = (form.fields || []).map((f) => f.key);
  const headers = [
    "Submitted At",
    ...fieldKeys,
    "Landing Page",
    "UTM Source",
    "UTM Medium",
    "UTM Campaign",
    "Device",
    "Referrer",
    "Consent Given",
    "Campaign Linked",
  ];

  const rows = [headers.map((h) => `"${sanitizeCsvCell(h).replace(/"/g, '""')}"`).join(",")];
  for (const s of submissions) {
    const d = s.data || {};
    const vals = [
      new Date(s.submittedAt || s.createdAt).toISOString(),
      ...fieldKeys.map((k) => (d[k] !== undefined ? String(d[k]) : "")),
      s.landingPageId?.name || s.landingPageSlug || "Direct Form",
      s.utmSource || "",
      s.utmMedium || "",
      s.utmCampaign || "",
      s.deviceType || "",
      s.referrer || "",
      s.consentGiven ? "Yes" : "No",
      s.trackingToken ? "Yes" : "No",
    ];
    rows.push(vals.map((v) => `"${sanitizeCsvCell(v).replace(/"/g, '""')}"`).join(","));
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${form.slug}-submissions.csv"`);
  return res.send(rows.join("\n"));
});

router.delete("/forms/:id", verifyClientOrigin, async (req, res) => {
  await Promise.all([
    FormSubmission.deleteMany({ formId: req.params.id, companyId: req.companyId }),
    LandingPageEvent.deleteMany({ formId: req.params.id, companyId: req.companyId }),
    FormDefinition.deleteOne({ _id: req.params.id, companyId: req.companyId }),
  ]);
  return res.json({ success: true, data: { deleted: true } });
});

router.get("/landing-pages", async (req, res) => {
  const pages = await LandingPage.find({ companyId: req.companyId })
    .populate("formId", "name slug fields")
    .sort({ createdAt: -1 })
    .lean();
  return res.json({ success: true, data: { pages } });
});

router.post("/landing-pages", verifyClientOrigin, async (req, res) => {
  const {
    name,
    slug,
    builderMode,
    heroHeadline,
    heroBody,
    ctaText,
    sections,
    customHtml,
    customCss,
    theme,
    seoTitle,
    seoDescription,
    ogImageUrl,
    formId,
    status,
  } = req.body || {};

  if (!name || String(name).trim().length < 2) throw new AppError(400, "Landing page name required.");

  let validFormId = null;
  if (formId && mongoose.isValidObjectId(formId)) {
    const ownedForm = await FormDefinition.findOne({ _id: formId, companyId: req.companyId }).select("_id").lean();
    if (!ownedForm) throw new AppError(404, "Selected lead form does not belong to your workspace.");
    validFormId = ownedForm._id;
  }

  const finalSlug = await resolveUniqueSlug(LandingPage, slug || name, "page");
  const mode = builderMode === "CUSTOM_HTML" ? "CUSTOM_HTML" : "VISUAL_BLOCKS";

  const page = await LandingPage.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: String(name).trim(),
    slug: finalSlug,
    builderMode: mode,
    heroHeadline: heroHeadline || undefined,
    heroBody: heroBody || undefined,
    ctaText: ctaText || undefined,
    sections: Array.isArray(sections) ? sections.slice(0, 30) : [],
    customHtml: customHtml ? sanitizeEmailHtml(String(customHtml)) : "",
    customCss: customCss ? sanitizeCustomPageCss(String(customCss)) : "",
    ...(theme ? { theme: sanitizePageTheme(theme) } : {}),
    seoTitle: seoTitle || String(name).trim(),
    seoDescription: seoDescription || "",
    ogImageUrl: ogImageUrl ? safeRedirectUrl(ogImageUrl) || String(ogImageUrl).trim() : "",
    formId: validFormId,
    status: status === "DRAFT" ? "DRAFT" : "PUBLISHED",
  });
  return res.status(201).json({ success: true, data: { page } });
});

router.patch("/landing-pages/:id", verifyClientOrigin, async (req, res) => {
  const {
    name,
    slug,
    builderMode,
    heroHeadline,
    heroBody,
    ctaText,
    sections,
    customHtml,
    customCss,
    theme,
    seoTitle,
    seoDescription,
    ogImageUrl,
    formId,
    status,
  } = req.body || {};

  const page = await LandingPage.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!page) throw new AppError(404, "Landing page not found.");

  if (name !== undefined && String(name).trim().length >= 2) page.name = String(name).trim();
  if (slug !== undefined && String(slug).trim() && String(slug).trim().toLowerCase() !== page.slug) {
    page.slug = await resolveUniqueSlug(LandingPage, slug, page.name, page._id);
  }
  if (builderMode && ["VISUAL_BLOCKS", "CUSTOM_HTML"].includes(builderMode)) page.builderMode = builderMode;
  if (heroHeadline !== undefined) page.heroHeadline = String(heroHeadline);
  if (heroBody !== undefined) page.heroBody = String(heroBody);
  if (ctaText !== undefined) page.ctaText = String(ctaText);
  if (Array.isArray(sections)) page.sections = sections.slice(0, 30);
  if (customHtml !== undefined) page.customHtml = sanitizeEmailHtml(String(customHtml));
  if (customCss !== undefined) page.customCss = sanitizeCustomPageCss(String(customCss));
  if (theme !== undefined) page.theme = sanitizePageTheme(theme);
  if (seoTitle !== undefined) page.seoTitle = String(seoTitle);
  if (seoDescription !== undefined) page.seoDescription = String(seoDescription);
  if (ogImageUrl !== undefined) page.ogImageUrl = String(ogImageUrl).trim();
  if (formId !== undefined) {
    if (formId && mongoose.isValidObjectId(formId)) {
      const ownedForm = await FormDefinition.findOne({ _id: formId, companyId: req.companyId }).select("_id").lean();
      if (!ownedForm) throw new AppError(404, "Selected lead form does not belong to your workspace.");
      page.formId = ownedForm._id;
    } else {
      page.formId = null;
    }
  }
  if (status && ["DRAFT", "PUBLISHED"].includes(status)) page.status = status;

  await page.save();
  return res.json({ success: true, data: { page } });
});

router.post("/landing-pages/:id/duplicate", verifyClientOrigin, async (req, res) => {
  const source = await LandingPage.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!source) throw new AppError(404, "Landing page not found.");

  const copyName = `${source.name} (Copy)`.slice(0, 140);
  const finalSlug = await resolveUniqueSlug(LandingPage, copyName, "page");
  const cloned = await LandingPage.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: copyName,
    slug: finalSlug,
    builderMode: source.builderMode || "VISUAL_BLOCKS",
    heroHeadline: source.heroHeadline,
    heroBody: source.heroBody,
    ctaText: source.ctaText,
    sections: source.sections || [],
    customHtml: source.customHtml || "",
    customCss: source.customCss || "",
    theme: source.theme || {},
    seoTitle: source.seoTitle || copyName,
    seoDescription: source.seoDescription || "",
    ogImageUrl: source.ogImageUrl || "",
    formId: source.formId || null,
    status: "DRAFT",
  });
  return res.status(201).json({ success: true, data: { page: cloned } });
});

router.delete("/landing-pages/:id", verifyClientOrigin, async (req, res) => {
  await Promise.all([
    LandingPageEvent.deleteMany({ landingPageId: req.params.id, companyId: req.companyId }),
    LandingPage.deleteOne({ _id: req.params.id, companyId: req.companyId }),
  ]);
  return res.json({ success: true, data: { deleted: true } });
});

router.get("/analytics", async (req, res) => {
  const companyObjId = new mongoose.Types.ObjectId(String(req.companyId));
  const [forms, pages, topCtas, utmBreakdown, deviceBreakdown, campaignAttributedCount] = await Promise.all([
    FormDefinition.find({ companyId: req.companyId })
      .select("name slug status viewsCount startsCount submissionsCount groupName")
      .sort({ submissionsCount: -1 })
      .lean(),
    LandingPage.find({ companyId: req.companyId })
      .select("name slug status builderMode visitsCount uniqueVisitorsCount ctaClicksCount conversionsCount avgScrollDepthPct avgTimeOnPageSec")
      .sort({ visitsCount: -1 })
      .lean(),
    LandingPageEvent.aggregate([
      { $match: { companyId: companyObjId, eventType: "CTA_CLICK" } },
      {
        $group: {
          _id: { label: "$ctaLabel", url: "$ctaTargetUrl", sectionType: "$sectionType" },
          clicks: { $sum: 1 },
          uniqueVisitors: { $addToSet: "$visitorId" },
        },
      },
      { $sort: { clicks: -1 } },
      { $limit: 15 },
    ]),
    FormSubmission.aggregate([
      { $match: { companyId: companyObjId } },
      {
        $group: {
          _id: {
            source: { $ifNull: ["$utmSource", ""] },
            medium: { $ifNull: ["$utmMedium", ""] },
            campaign: { $ifNull: ["$utmCampaign", ""] },
          },
          submissions: { $sum: 1 },
          lastAt: { $max: "$submittedAt" },
        },
      },
      { $sort: { submissions: -1 } },
      { $limit: 15 },
    ]),
    LandingPageEvent.aggregate([
      { $match: { companyId: companyObjId, eventType: { $in: ["PAGE_VIEW", "FORM_VIEW"] } } },
      { $group: { _id: { $ifNull: ["$deviceType", "Desktop"] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    FormSubmission.countDocuments({ companyId: req.companyId, trackingToken: { $gt: "" } }),
  ]);

  return res.json({
    success: true,
    data: {
      forms: forms.map((f) => {
        const views = Number(f.viewsCount || 0);
        const starts = Number(f.startsCount || 0);
        const subs = Number(f.submissionsCount || 0);
        const completionPct = views > 0 ? Math.round((subs / views) * 1000) / 10 : 0;
        const abandonmentPct = starts > 0 ? Math.max(0, Math.round(((starts - subs) / starts) * 1000) / 10) : 0;
        return { ...f, completionPct, abandonmentPct };
      }),
      pages: pages.map((p) => {
        const visits = Number(p.visitsCount || 0);
        const conv = Number(p.conversionsCount || 0);
        return {
          ...p,
          conversionRatePct: visits > 0 ? Math.round((conv / visits) * 1000) / 10 : 0,
        };
      }),
      topCtas: topCtas.map((c) => ({
        label: c._id.label || "CTA Button",
        url: c._id.url || "",
        sectionType: c._id.sectionType || "",
        clicks: c.clicks,
        uniqueVisitors: Array.isArray(c.uniqueVisitors) ? c.uniqueVisitors.length : 0,
      })),
      utmBreakdown: utmBreakdown.map((u) => ({
        source: u._id.source || "Direct / Untracked",
        medium: u._id.medium || "—",
        campaign: u._id.campaign || "—",
        submissions: u.submissions,
        lastAt: u.lastAt,
      })),
      deviceBreakdown: deviceBreakdown.map((d) => ({ device: d._id || "Desktop", count: d.count })),
      campaignAttributedCount,
    },
  });
});

module.exports = router;
