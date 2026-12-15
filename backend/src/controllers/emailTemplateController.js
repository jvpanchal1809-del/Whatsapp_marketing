const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const EmailTemplate = require("../models/EmailTemplate");
const TemplateVersion = require("../models/TemplateVersion");
const { seedStarterTemplates } = require("../services/templateSeedService");
const { sanitizeEmailHtml, lintEmailTemplate } = require("../services/templateLintService");
const { AppError, getPublicBaseUrl } = require("../utils/helpers");

async function recordTemplateVersion(tmpl, userId, notes = "") {
  const versionNumber = Number(tmpl.currentVersion || 1);
  await TemplateVersion.findOneAndUpdate(
    { templateId: tmpl._id, versionNumber },
    {
      $setOnInsert: {
        templateId: tmpl._id,
        companyId: tmpl.companyId,
        versionNumber,
        name: tmpl.name,
        subject: tmpl.subject,
        previewText: tmpl.previewText || "",
        htmlContent: tmpl.htmlContent || "",
        plainText: tmpl.plainText || "",
        designJson: tmpl.designJson || null,
        notes,
        createdBy: userId || null,
      },
    },
    { upsert: true }
  ).catch(() => {});
}

/**
 * List all email templates for company (auto-seeds starter templates if empty)
 */
async function getEmailTemplates(req, res) {
  const { category, folder, search } = req.query;

  // Auto-seed starter templates on first load
  await seedStarterTemplates(req.companyId, req.user._id);

  const query = { companyId: req.companyId };
  if (category && category !== "All" && category !== "ALL") {
    query.category = category.toUpperCase();
  }
  if (folder && folder !== "All") {
    query.folder = String(folder).trim();
  }
  if (search && typeof search === "string" && search.trim()) {
    query.$or = [
      { name: { $regex: search.trim(), $options: "i" } },
      { subject: { $regex: search.trim(), $options: "i" } },
    ];
  }

  const templates = await EmailTemplate.find(query).sort({ isPrebuilt: -1, createdAt: -1 }).lean();
  return res.json({ success: true, data: { templates } });
}

/**
 * Get single template by ID
 */
async function getEmailTemplateById(req, res) {
  const { id } = req.params;
  const template = await EmailTemplate.findOne({ _id: id, companyId: req.companyId }).lean();
  if (!template) {
    throw new AppError(404, "Email template not found.");
  }
  return res.json({ success: true, data: { template } });
}

/**
 * Create a new custom email template
 */
async function createEmailTemplate(req, res) {
  const {
    name,
    category = "MARKETING",
    channelScope = "EMAIL",
    subject,
    previewText = "",
    htmlContent,
    designJson = null,
    plainText = "",
    variables = [],
    isOmnichannel = false,
    whatsappContent = null,
  } = req.body;

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "Template name must be at least 2 characters.");
  }
  if (!subject || typeof subject !== "string" || !subject.trim()) {
    throw new AppError(400, "Email subject line is required.");
  }
  if (!htmlContent || typeof htmlContent !== "string" || !htmlContent.trim()) {
    throw new AppError(400, "Template HTML content is required.");
  }

  const normalizedChannelScope = ["EMAIL", "WHATSAPP", "BOTH"].includes(String(channelScope).toUpperCase())
    ? String(channelScope).toUpperCase()
    : Boolean(isOmnichannel || (whatsappContent && whatsappContent.body))
      ? "BOTH"
      : "EMAIL";

  // Extract variables automatically from subject and HTML body
  const detectedVariables = new Set(Array.isArray(variables) ? variables : []);
  const matches = (subject + " " + htmlContent).matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g);
  for (const m of matches) {
    if (m[1]) detectedVariables.add(m[1].toLowerCase());
  }

  const cleanHtml = sanitizeEmailHtml(htmlContent.trim());

  const template = await EmailTemplate.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: name.trim(),
    category: category.toUpperCase(),
    folder: typeof req.body?.folder === "string" && req.body.folder.trim() ? req.body.folder.trim() : "General",
    currentVersion: 1,
    channelScope: normalizedChannelScope,
    subject: subject.trim(),
    previewText: previewText.trim(),
    htmlContent: cleanHtml,
    designJson,
    plainText: plainText.trim() || cleanHtml.replace(/<[^>]+>/g, "").trim(),
    variables: [...detectedVariables],
    isPrebuilt: false,
    isOmnichannel: normalizedChannelScope === "BOTH" || Boolean(isOmnichannel || (whatsappContent && whatsappContent.body)),
    ...(whatsappContent
      ? {
          whatsappContent: {
            header: whatsappContent.header?.trim() || "",
            body: whatsappContent.body?.trim() || "",
            footer: whatsappContent.footer?.trim() || "",
            buttons: Array.isArray(whatsappContent.buttons) ? whatsappContent.buttons : [],
          },
        }
      : {}),
  });

  await recordTemplateVersion(template, req.user._id, "Initial template created");

  return res.status(201).json({
    success: true,
    data: { template, message: "Email template created successfully." },
  });
}

/**
 * Update an existing email template
 */
async function updateEmailTemplate(req, res) {
  const { id } = req.params;
  const {
    name,
    category,
    channelScope,
    subject,
    previewText,
    htmlContent,
    designJson,
    plainText,
    variables,
    isOmnichannel,
    whatsappContent,
  } = req.body;

  const template = await EmailTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) {
    throw new AppError(404, "Email template not found.");
  }

  if (channelScope !== undefined && ["EMAIL", "WHATSAPP", "BOTH"].includes(String(channelScope).toUpperCase())) {
    template.channelScope = String(channelScope).toUpperCase();
    if (template.channelScope === "BOTH") {
      template.isOmnichannel = true;
    }
  }
  if (name !== undefined) template.name = name.trim();
  if (category !== undefined) template.category = category.toUpperCase();
  if (subject !== undefined) template.subject = subject.trim();
  if (previewText !== undefined) template.previewText = previewText.trim();
  if (designJson !== undefined) template.designJson = designJson;
  if (isOmnichannel !== undefined) template.isOmnichannel = Boolean(isOmnichannel);
  if (whatsappContent !== undefined) {
    template.whatsappContent = {
      header: whatsappContent.header?.trim() || "",
      body: whatsappContent.body?.trim() || "",
      footer: whatsappContent.footer?.trim() || "",
      buttons: Array.isArray(whatsappContent.buttons) ? whatsappContent.buttons : [],
    };
    if (whatsappContent.body) {
      template.isOmnichannel = true;
    }
  }
  if (htmlContent !== undefined) {
    const cleanHtml = sanitizeEmailHtml(htmlContent.trim());
    template.htmlContent = cleanHtml;
    template.plainText = plainText !== undefined ? plainText.trim() : cleanHtml.replace(/<[^>]+>/g, "").trim();

    // Re-detect variables
    const detectedVariables = new Set(Array.isArray(variables) ? variables : []);
    const matches = (template.subject + " " + template.htmlContent).matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g);
    for (const m of matches) {
      if (m[1]) detectedVariables.add(m[1].toLowerCase());
    }
    template.variables = [...detectedVariables];
  }
  if (typeof req.body?.folder === "string" && req.body.folder.trim()) {
    template.folder = req.body.folder.trim();
  }
  template.currentVersion = (template.currentVersion || 1) + 1;

  await template.save();
  await recordTemplateVersion(template, req.user._id, "Updated template content");

  return res.json({
    success: true,
    data: { template, message: "Email template updated successfully." },
  });
}

/**
 * Upload an image for the Visual Drag-and-Drop Email Builder
 */
async function uploadTemplateImage(req, res) {
  if (!req.file) {
    throw new AppError(400, "No image file provided.");
  }

  const baseUrl = getPublicBaseUrl(req) || process.env.BACKEND_URL || `${req.protocol}://${req.get("host")}`;
  const imageUrl = `${baseUrl.replace(/\/+$/, "")}/uploads/campaigns/${req.file.filename}`;

  return res.status(200).json({
    success: true,
    url: imageUrl,
  });
}

/**
 * Pure-Node ZIP reader with ZIP Slip & ZIP Bomb protections (max 200 entries, 20MB/entry, 50MB total)
 */
function parseZipEntries(zipBuffer) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) return [];
  const MAX_ENTRIES = 200;
  const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65558);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  if (totalEntries > MAX_ENTRIES) {
    throw new AppError(400, `ZIP archive exceeds maximum entry limit (${MAX_ENTRIES}).`);
  }
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let totalDecompressedBytes = 0;

  for (let idx = 0; idx < totalEntries && cdOffset + 46 <= zipBuffer.length; idx++) {
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    const compSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const uncompSize = zipBuffer.readUInt32LE(cdOffset + 24);
    const nameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);
    const fileName = zipBuffer.toString("utf8", cdOffset + 46, cdOffset + 46 + nameLen);

    cdOffset += 46 + nameLen + extraLen + commentLen;
    if (fileName.endsWith("/") || fileName.startsWith("__MACOSX/")) continue;

    // ZIP Slip guard: reject path traversal, absolute paths, drive letters, null bytes
    const norm = fileName.replace(/\\/g, "/");
    if (
      norm.includes("..") ||
      norm.startsWith("/") ||
      /^[a-zA-Z]:/.test(norm) ||
      norm.includes("\0")
    ) {
      throw new AppError(400, `Unsafe ZIP entry path rejected: ${fileName}`);
    }
    if (uncompSize > MAX_ENTRY_BYTES) {
      throw new AppError(400, `ZIP entry "${fileName}" exceeds 20 MB limit.`);
    }

    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > zipBuffer.length) continue;

    const compressedSlice = zipBuffer.subarray(dataStart, dataStart + compSize);
    let data = null;
    if (method === 0) {
      data = Buffer.from(compressedSlice);
    } else if (method === 8) {
      try {
        data = zlib.inflateRawSync(compressedSlice, { maxOutputLength: MAX_ENTRY_BYTES });
      } catch (infErr) {
        if (infErr && infErr.code === "ERR_BUFFER_TOO_LARGE") {
          throw new AppError(400, `ZIP bomb detected while extracting "${fileName}".`);
        }
        data = null;
      }
    }
    if (data) {
      totalDecompressedBytes += data.length;
      if (totalDecompressedBytes > MAX_TOTAL_BYTES) {
        throw new AppError(400, "Total decompressed ZIP content exceeds 50 MB limit.");
      }
      entries.push({ fileName, data });
    }
  }
  return entries;
}

function saveImageBufferToCampaignUploads(buffer, originalName, baseUrl) {
  const uploadsDir = path.join(__dirname, "../../public/uploads/campaigns");
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  const ext = (path.extname(originalName || "").toLowerCase() || ".png").replace(/[^a-z0-9.]/g, "");
  const safeBase = path.basename(originalName || "img", ext).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "asset";
  const fileName = `bundle-${Date.now()}-${Math.round(Math.random() * 1e6)}-${safeBase}${ext}`;
  fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
  const cleanBase = String(baseUrl || "").replace(/\/+$/, "");
  return {
    fileName,
    url: cleanBase ? `${cleanBase}/uploads/campaigns/${fileName}` : `/uploads/campaigns/${fileName}`,
  };
}

function rewriteHtmlImageUrls(htmlContent = "", assetMap = new Map()) {
  if (!htmlContent || typeof htmlContent !== "string") {
    return { htmlContent: htmlContent || "", matchedCount: 0, unresolvedImages: [] };
  }

  let matchedCount = 0;
  const unresolvedSet = new Set();

  const resolveMappedUrl = (rawRef = "") => {
    const clean = String(rawRef || "").trim().replace(/^["']|["']$/g, "");
    if (!clean || /^data:|^cid:|^mailto:|^tel:/i.test(clean)) return null;
    if (/^https?:\/\//i.test(clean)) {
      // Also match basename if an external/localhost draft URL points to a filename we just uploaded
      try {
        const u = new URL(clean);
        const base = path.posix.basename(u.pathname).toLowerCase();
        return assetMap.get(base) || null;
      } catch (_) {
        return null;
      }
    }
    const normalizedRel = clean.replace(/\\/g, "/").replace(/^\.\//, "").split("?")[0].split("#")[0].toLowerCase();
    const baseName = path.posix.basename(normalizedRel);
    return assetMap.get(normalizedRel) || assetMap.get(baseName) || null;
  };

  const trackIfUnresolved = (rawRef = "") => {
    const clean = String(rawRef || "").trim();
    if (!clean || /^(https?:\/\/|data:|cid:|\/uploads\/)/i.test(clean)) return;
    unresolvedSet.add(clean);
  };

  // 1. <img src="...">, <v:fill src="...">, <v:imagedata src="...">
  let updated = htmlContent.replace(/(<(?:img|v:fill|v:imagedata)\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi, (match, prefix, quote, src) => {
    const hosted = resolveMappedUrl(src);
    if (hosted) {
      matchedCount += 1;
      return `${prefix}${quote}${hosted}${quote}`;
    }
    trackIfUnresolved(src);
    return match;
  });

  // 2. background="..." attributes on table / td / body
  updated = updated.replace(/(<(?:table|td|th|tr|body)\b[^>]*?\bbackground=)(["'])([^"']+)\2/gi, (match, prefix, quote, src) => {
    const hosted = resolveMappedUrl(src);
    if (hosted) {
      matchedCount += 1;
      return `${prefix}${quote}${hosted}${quote}`;
    }
    trackIfUnresolved(src);
    return match;
  });

  // 3. CSS url(...) in <style> blocks or inline styles
  updated = updated.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (match, quote, src) => {
    const hosted = resolveMappedUrl(src);
    if (hosted) {
      matchedCount += 1;
      return `url(${quote || '"'}${hosted}${quote || '"'})`;
    }
    if (!/^data:|^cid:|^#/i.test(src.trim())) trackIfUnresolved(src);
    return match;
  });

  return {
    htmlContent: updated,
    matchedCount,
    unresolvedImages: Array.from(unresolvedSet),
  };
}

/**
 * Upload multiple template images at once and optionally auto-rewrite pasted HTML
 * POST /api/v1/email-templates/upload-images
 */
async function uploadMultipleTemplateImages(req, res) {
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length) {
    throw new AppError(400, "Select at least one image file to upload.");
  }

  const baseUrl = getPublicBaseUrl(req) || `${req.protocol}://${req.get("host")}`;
  const assetMap = new Map();
  const uploadedImages = [];

  for (const file of files) {
    const isImage = /\.(jpeg|jpg|png|gif|webp|svg)$/i.test(file.originalname || "");
    if (!isImage) continue;
    const saved = saveImageBufferToCampaignUploads(file.buffer, file.originalname, baseUrl);
    const rel = String(file.originalname || "").replace(/\\/g, "/").toLowerCase();
    const baseName = path.posix.basename(rel);
    assetMap.set(rel, saved.url);
    assetMap.set(baseName, saved.url);
    uploadedImages.push({ originalName: file.originalname, url: saved.url });
  }

  const incomingHtml = typeof req.body?.htmlContent === "string" ? req.body.htmlContent : "";
  const rewritten = incomingHtml ? rewriteHtmlImageUrls(incomingHtml, assetMap) : { htmlContent: "", matchedCount: 0, unresolvedImages: [] };

  return res.status(200).json({
    success: true,
    data: {
      uploadedImages,
      ...rewritten,
    },
  });
}

/**
 * 1-Click Outsourced HTML + Images Bundle Importer (.zip OR HTML + multiple images together)
 * POST /api/v1/email-templates/import-bundle
 */
async function importHtmlBundle(req, res) {
  const files = Array.isArray(req.files) ? req.files : [];
  const rawPastedHtml = typeof req.body?.htmlContent === "string" ? req.body.htmlContent : "";
  if (!files.length && !rawPastedHtml.trim()) {
    throw new AppError(400, "Upload a .zip bundle or HTML + image files.");
  }

  const baseUrl = getPublicBaseUrl(req) || `${req.protocol}://${req.get("host")}`;
  const assetMap = new Map();
  const uploadedImages = [];
  let htmlContent = rawPastedHtml;

  const registerImage = (nameInBundle, buf) => {
    const saved = saveImageBufferToCampaignUploads(buf, path.posix.basename(nameInBundle), baseUrl);
    const normalizedPath = String(nameInBundle).replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
    const baseName = path.posix.basename(normalizedPath);
    assetMap.set(normalizedPath, saved.url);
    assetMap.set(baseName, saved.url);
    uploadedImages.push({ originalName: nameInBundle, url: saved.url });
  };

  for (const file of files) {
    const orig = file.originalname || "";
    if (/\.zip$/i.test(orig)) {
      const entries = parseZipEntries(file.buffer);
      for (const entry of entries) {
        if (/\.(html|htm)$/i.test(entry.fileName) && !htmlContent) {
          htmlContent = entry.data.toString("utf8");
        } else if (/\.(jpeg|jpg|png|gif|webp|svg)$/i.test(entry.fileName)) {
          registerImage(entry.fileName, entry.data);
        }
      }
    } else if (/\.(html|htm)$/i.test(orig)) {
      if (!htmlContent) htmlContent = file.buffer.toString("utf8");
    } else if (/\.(jpeg|jpg|png|gif|webp|svg)$/i.test(orig)) {
      registerImage(orig, file.buffer);
    }
  }

  if (!htmlContent || !htmlContent.trim()) {
    throw new AppError(400, "No HTML file or HTML code was found in the uploaded bundle.");
  }

  const { htmlContent: rewrittenHtml, matchedCount, unresolvedImages } = rewriteHtmlImageUrls(htmlContent, assetMap);
  const finalHtml = sanitizeEmailHtml(rewrittenHtml);

  return res.status(200).json({
    success: true,
    data: {
      htmlContent: finalHtml,
      uploadedImages,
      matchedCount,
      unresolvedImages,
    },
  });
}

/**
 * Delete a template
 */
async function deleteEmailTemplate(req, res) {
  const { id } = req.params;
  const template = await EmailTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) {
    throw new AppError(404, "Email template not found.");
  }

  await EmailTemplate.deleteOne({ _id: id });
  return res.json({
    success: true,
    data: { message: "Email template deleted successfully." },
  });
}

/**
 * Generate or retrieve a public share link for a template
 * POST /api/v1/email-templates/:id/share
 */
async function shareEmailTemplate(req, res) {
  const { id } = req.params;
  const template = await EmailTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) {
    throw new AppError(404, "Email template not found.");
  }

  if (!template.shareToken) {
    template.shareToken = crypto.randomBytes(16).toString("hex");
    await template.save();
  }

  const forwardedHost = req.get("x-forwarded-host");
  const host = (forwardedHost ? forwardedHost.split(",")[0].trim() : req.get("host")) || "";
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  const requestOrigin = host ? `${proto}://${host}` : "";
  const baseUrl = (process.env.TRACKING_BASE_URL && /^https?:\/\//i.test(process.env.TRACKING_BASE_URL))
    ? process.env.TRACKING_BASE_URL.replace(/\/+$/, "")
    : requestOrigin;

  const sharePath = `/api/public/templates/share/${template.shareToken}`;
  const shareUrl = baseUrl ? `${baseUrl}${sharePath}` : sharePath;

  return res.json({
    success: true,
    data: {
      shareToken: template.shareToken,
      sharePath,
      shareUrl,
      templateId: template._id,
    },
  });
}

async function duplicateEmailTemplate(req, res) {
  const source = await EmailTemplate.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!source) throw new AppError(404, "Email template not found.");

  const copy = await EmailTemplate.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: `${source.name} (Copy)`.slice(0, 120),
    category: source.category,
    folder: source.folder || "General",
    channelScope: source.channelScope || "EMAIL",
    subject: source.subject,
    previewText: source.previewText || "",
    htmlContent: source.htmlContent || "",
    designJson: source.designJson || null,
    plainText: source.plainText || "",
    variables: source.variables || [],
    isPrebuilt: false,
    isOmnichannel: Boolean(source.isOmnichannel),
    whatsappContent: source.whatsappContent || {},
    currentVersion: 1,
    approvalStatus: "DRAFT",
  });
  await recordTemplateVersion(copy, req.user._id, `Duplicated from ${source.name}`);
  return res.status(201).json({ success: true, data: { template: copy } });
}

async function getTemplateVersions(req, res) {
  const template = await EmailTemplate.findOne({ _id: req.params.id, companyId: req.companyId }).select("_id").lean();
  if (!template) throw new AppError(404, "Email template not found.");
  const versions = await TemplateVersion.find({ templateId: template._id, companyId: req.companyId })
    .sort({ versionNumber: -1 })
    .lean();
  return res.json({ success: true, data: { versions } });
}

async function restoreTemplateVersion(req, res) {
  const { id, versionNumber } = req.params;
  const template = await EmailTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) throw new AppError(404, "Email template not found.");

  const targetVersion = await TemplateVersion.findOne({
    templateId: template._id,
    companyId: req.companyId,
    versionNumber: Number(versionNumber),
  }).lean();
  if (!targetVersion) throw new AppError(404, "Template version not found.");

  template.subject = targetVersion.subject;
  template.previewText = targetVersion.previewText;
  template.htmlContent = targetVersion.htmlContent;
  template.plainText = targetVersion.plainText;
  template.designJson = targetVersion.designJson;
  template.currentVersion = (template.currentVersion || 1) + 1;
  await template.save();

  await recordTemplateVersion(template, req.user._id, `Restored from v${versionNumber}`);
  return res.json({ success: true, data: { template, message: `Restored v${versionNumber} as v${template.currentVersion}.` } });
}

async function lintTemplate(req, res) {
  const result = lintEmailTemplate(req.body || {});
  return res.json({ success: true, data: result });
}

module.exports = {
  getEmailTemplates,
  getEmailTemplateById,
  createEmailTemplate,
  updateEmailTemplate,
  deleteEmailTemplate,
  duplicateEmailTemplate,
  getTemplateVersions,
  restoreTemplateVersion,
  lintTemplate,
  uploadTemplateImage,
  uploadMultipleTemplateImages,
  importHtmlBundle,
  parseZipEntries,
  rewriteHtmlImageUrls,
  shareEmailTemplate,
};
