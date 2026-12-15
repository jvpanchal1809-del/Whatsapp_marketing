const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const Company = require("../models/Company");
const { AppError } = require("../utils/helpers");
const whatsappService = require("../services/whatsappService");

const DEFAULT_WHATSAPP_TEMPLATES = [
  {
    templateId: "wa-tmpl-welcome",
    name: "welcome_onboarding",
    language: "en",
    category: "UTILITY",
    status: "APPROVED",
    variableCount: 2,
    components: [
      {
        type: "HEADER",
        format: "TEXT",
        text: "Welcome to Gitakshmi Suite",
      },
      {
        type: "BODY",
        format: "TEXT",
        text: "Hello {{1}}, welcome aboard! Your business account at {{2}} is fully active. You can now engage customers and dispatch verified WhatsApp broadcasts seamlessly.",
      },
      {
        type: "FOOTER",
        format: "TEXT",
        text: "Reply STOP to unsubscribe",
      },
      {
        type: "BUTTONS",
        buttons: [
          { type: "URL", text: "Open Dashboard", url: "https://gitakshmi.com/dashboard" },
          { type: "QUICK_REPLY", text: "Contact Support" },
        ],
      },
    ],
  },
  {
    templateId: "wa-tmpl-festive-offer",
    name: "festive_mega_offer",
    language: "en",
    category: "MARKETING",
    status: "APPROVED",
    variableCount: 2,
    components: [
      {
        type: "HEADER",
        format: "TEXT",
        text: "🎉 MEGA FESTIVE SALE",
      },
      {
        type: "BODY",
        format: "TEXT",
        text: "Hello {{1}}, unlock an exclusive 30% discount on all marketing and CRM tools for {{2}}! Use code FESTIVE30 at checkout. Tap below to claim before midnight.",
      },
      {
        type: "FOOTER",
        format: "TEXT",
        text: "Gitakshmi Marketing Suite",
      },
      {
        type: "BUTTONS",
        buttons: [
          { type: "URL", text: "Claim 30% Off", url: "https://campaigns.gitakshmi.com/offers" },
          { type: "QUICK_REPLY", text: "Speak to Sales" },
        ],
      },
    ],
  },
  {
    templateId: "wa-tmpl-flash-sale",
    name: "flash_sale_vip",
    language: "en",
    category: "MARKETING",
    status: "APPROVED",
    variableCount: 2,
    components: [
      {
        type: "HEADER",
        format: "TEXT",
        text: "⚡ 24-HOUR FLASH SALE",
      },
      {
        type: "BODY",
        format: "TEXT",
        text: "Hi {{1}}, your VIP special discount for {{2}} is ending soon! Get 40% OFF on high-speed messaging broadcast credits. Claim now before expiration.",
      },
      {
        type: "FOOTER",
        format: "TEXT",
        text: "Valid for 24 hours only",
      },
      {
        type: "BUTTONS",
        buttons: [
          { type: "URL", text: "Grab 40% Off", url: "https://campaigns.gitakshmi.com/flash" },
          { type: "QUICK_REPLY", text: "Remind Me in 2h" },
        ],
      },
    ],
  },
  {
    templateId: "wa-tmpl-b2b-growth",
    name: "b2b_growth_demo",
    language: "en",
    category: "MARKETING",
    status: "APPROVED",
    variableCount: 2,
    components: [
      {
        type: "HEADER",
        format: "TEXT",
        text: "🚀 Scale Your Conversions",
      },
      {
        type: "BODY",
        format: "TEXT",
        text: "Hi {{1}}, how is {{2}} managing WhatsApp broadcast outreach? Join a free 15-minute walkthrough to see how top brands achieve 98% open rates.",
      },
      {
        type: "FOOTER",
        format: "TEXT",
        text: "Gitakshmi Business Growth",
      },
      {
        type: "BUTTONS",
        buttons: [
          { type: "URL", text: "Schedule Demo", url: "https://calendly.com/gitakshmi-sales" },
          { type: "QUICK_REPLY", text: "Request Callback" },
        ],
      },
    ],
  },
];

async function ensureSeedTemplates(companyId) {
  if (!companyId) return;

  const count = await WhatsAppTemplate.countDocuments({ companyId });
  if (count === 0) {
    const templatesToInsert = DEFAULT_WHATSAPP_TEMPLATES.map((tmpl) => ({
      ...tmpl,
      companyId,
    }));
    await WhatsAppTemplate.insertMany(templatesToInsert);
  }
}

/**
 * Get all WhatsApp templates
 */
async function getTemplates(req, res) {
  await ensureSeedTemplates(req.companyId);

  // Auto-sync approved templates from connected WACM account
  try {
    const conn = await whatsappService.connectionStatus(req.companyId);
    if (conn.connected) {
      const payload = await whatsappService.requestForCompany(req.companyId, "templates");
      const items = whatsappService.collectionFrom(payload, ["templates", "items", "results", "data"]);
      if (Array.isArray(items) && items.length > 0) {
        for (const tmpl of items) {
          const name = tmpl.name || tmpl.template_name;
          if (!name) continue;
          const language = tmpl.language || tmpl.language_code || "en";
          const bodyComp = tmpl.components?.find((c) => c.type === "BODY") || { text: tmpl.body || "" };
          const bodyMatches = (bodyComp.text || "").match(/\{\{\d+\}\}/g) || [];

          await WhatsAppTemplate.findOneAndUpdate(
            { companyId: req.companyId, name, language },
            {
              templateId: String(tmpl.id || tmpl.template_id || name),
              name,
              language,
              category: (tmpl.category || "MARKETING").toUpperCase(),
              status: (tmpl.status || tmpl.approval_status || "APPROVED").toUpperCase(),
              components: tmpl.components || [{ type: "BODY", format: "TEXT", text: tmpl.body || "" }],
              variableCount: tmpl.variable_count !== undefined ? tmpl.variable_count : bodyMatches.length,
              lastSyncedAt: new Date(),
            },
            { upsert: true }
          );
        }
      }
    }
  } catch (syncErr) {
    console.warn("WACM templates auto-sync notice:", syncErr.message);
  }

  const { status, category, search } = req.query;
  const query = { companyId: req.companyId };
  if (status && status !== "All") query.status = status.toUpperCase();
  if (category && category !== "All") query.category = category.toUpperCase();
  if (search && typeof search === "string" && search.trim()) {
    query.name = { $regex: search.trim(), $options: "i" };
  }

  const templates = await WhatsAppTemplate.find(query).sort({ status: 1, name: 1 }).lean();
  return res.json({ success: true, data: { templates } });
}

/**
 * Sync from Meta Graph API or refresh seed templates
 */
async function syncTemplates(req, res) {
  await ensureSeedTemplates(req.companyId);

  // 1. Sync from company's connected WACM account
  try {
    const payload = await whatsappService.requestForCompany(req.companyId, "templates");
    const items = whatsappService.collectionFrom(payload, ["templates", "items", "results", "data"]);
    if (Array.isArray(items) && items.length > 0) {
      for (const tmpl of items) {
        const name = tmpl.name || tmpl.template_name;
        if (!name) continue;
        const language = tmpl.language || tmpl.language_code || "en";
        const bodyComp = tmpl.components?.find((c) => c.type === "BODY") || { text: tmpl.body || "" };
        const bodyMatches = (bodyComp.text || "").match(/\{\{\d+\}\}/g) || [];

        await WhatsAppTemplate.findOneAndUpdate(
          { companyId: req.companyId, name, language },
          {
            templateId: String(tmpl.id || tmpl.template_id || name),
            name,
            language,
            category: (tmpl.category || "MARKETING").toUpperCase(),
            status: (tmpl.status || tmpl.approval_status || "APPROVED").toUpperCase(),
            components: tmpl.components || [{ type: "BODY", format: "TEXT", text: tmpl.body || "" }],
            variableCount: tmpl.variable_count || bodyMatches.length,
            lastSyncedAt: new Date(),
          },
          { upsert: true }
        );
      }
    }
  } catch (err) {
    console.warn("WACM Sync Notice:", err.message);
  }

  // 2. Fallback: Sync from direct Meta Graph API if environment variables are set
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;

  if (token && wabaId) {
    try {
      const response = await fetch(`https://graph.facebook.com/v18.0/${wabaId}/message_templates?limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.data && Array.isArray(data.data)) {
        for (const tmpl of data.data) {
          const bodyComp = tmpl.components?.find((c) => c.type === "BODY");
          const bodyMatches = bodyComp?.text?.match(/\{\{\d+\}\}/g) || [];

          await WhatsAppTemplate.findOneAndUpdate(
            { companyId: req.companyId, name: tmpl.name, language: tmpl.language },
            {
              templateId: tmpl.id,
              name: tmpl.name,
              language: tmpl.language,
              category: tmpl.category,
              status: tmpl.status,
              components: tmpl.components,
              variableCount: bodyMatches.length,
              lastSyncedAt: new Date(),
            },
            { upsert: true }
          );
        }
      }
    } catch (err) {
      console.warn("Meta Sync Notice:", err.message);
    }
  }

  const templates = await WhatsAppTemplate.find({ companyId: req.companyId }).sort({ createdAt: -1 }).lean();
  return res.json({
    success: true,
    data: { templates, message: `Templates synced successfully (${templates.length} available).` },
  });
}

/**
 * Create a new WhatsApp template draft
 */
async function createTemplate(req, res) {
  const { name, category = "MARKETING", language = "en", headerText = "", bodyText, footerText = "", buttons = [] } = req.body;

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "Template name must be at least 2 characters.");
  }
  if (!bodyText || typeof bodyText !== "string" || !bodyText.trim()) {
    throw new AppError(400, "Message body text is required.");
  }

  const cleanName = name.trim();

  // Check for duplicate name for same company & language
  const existing = await WhatsAppTemplate.findOne({
    companyId: req.companyId,
    name: cleanName,
    language,
  });
  if (existing) {
    throw new AppError(400, `A WhatsApp template named "${cleanName}" already exists for language "${language}".`);
  }

  const components = [];
  if (headerText && typeof headerText === "string" && headerText.trim()) {
    components.push({ type: "HEADER", format: "TEXT", text: headerText.trim() });
  }
  components.push({ type: "BODY", format: "TEXT", text: bodyText.trim() });
  if (footerText && typeof footerText === "string" && footerText.trim()) {
    components.push({ type: "FOOTER", format: "TEXT", text: footerText.trim() });
  }
  if (Array.isArray(buttons) && buttons.length > 0) {
    components.push({
      type: "BUTTONS",
      buttons: buttons
        .filter((b) => b && typeof b.text === "string" && b.text.trim())
        .map((b) => ({
          type: b.type || "QUICK_REPLY",
          text: b.text.trim(),
          url: b.url ? b.url.trim() : "",
          phone_number: b.phone_number ? b.phone_number.trim() : "",
        })),
    });
  }

  const bodyMatches = bodyText.match(/\{\{[^}]+\}\}/g) || [];

  const template = await WhatsAppTemplate.create({
    companyId: req.companyId,
    templateId: `wa-custom-${Date.now()}`,
    name: cleanName,
    category: category.toUpperCase(),
    language,
    status: "APPROVED",
    components,
    variableCount: bodyMatches.length,
    lastSyncedAt: new Date(),
  });

  return res.status(201).json({
    success: true,
    data: { template, message: "WhatsApp template created successfully." },
  });
}

/**
 * Update an existing WhatsApp broadcast template
 */
async function updateTemplate(req, res) {
  const { id } = req.params;
  const { name, category = "MARKETING", language = "en", headerText = "", bodyText, footerText = "", buttons = [] } = req.body;

  const template = await WhatsAppTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) {
    throw new AppError(404, "WhatsApp template not found.");
  }

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "Template name must be at least 2 characters.");
  }
  if (!bodyText || typeof bodyText !== "string" || !bodyText.trim()) {
    throw new AppError(400, "Message body text is required.");
  }

  const cleanName = name.trim();

  const existing = await WhatsAppTemplate.findOne({
    _id: { $ne: id },
    companyId: req.companyId,
    name: cleanName,
    language,
  });
  if (existing) {
    throw new AppError(400, `A WhatsApp template named "${cleanName}" already exists for language "${language}".`);
  }

  const components = [];
  if (headerText && typeof headerText === "string" && headerText.trim()) {
    components.push({ type: "HEADER", format: "TEXT", text: headerText.trim() });
  }
  components.push({ type: "BODY", format: "TEXT", text: bodyText.trim() });
  if (footerText && typeof footerText === "string" && footerText.trim()) {
    components.push({ type: "FOOTER", format: "TEXT", text: footerText.trim() });
  }
  if (Array.isArray(buttons) && buttons.length > 0) {
    components.push({
      type: "BUTTONS",
      buttons: buttons
        .filter((b) => b && typeof b.text === "string" && b.text.trim())
        .map((b) => ({
          type: b.type || "QUICK_REPLY",
          text: b.text.trim(),
          url: b.url ? b.url.trim() : "",
          phone_number: b.phone_number ? b.phone_number.trim() : "",
        })),
    });
  }

  const bodyMatches = bodyText.match(/\{\{[^}]+\}\}/g) || [];

  template.name = cleanName;
  template.category = category.toUpperCase();
  template.language = language;
  template.components = components;
  template.variableCount = bodyMatches.length;
  template.lastSyncedAt = new Date();
  await template.save();

  return res.json({
    success: true,
    data: { template, message: "WhatsApp template updated successfully." },
  });
}

/**
 * Delete a WhatsApp template by ID
 */
async function deleteTemplate(req, res) {
  const { id } = req.params;
  const template = await WhatsAppTemplate.findOne({ _id: id, companyId: req.companyId });
  if (!template) {
    throw new AppError(404, "WhatsApp template not found.");
  }

  await WhatsAppTemplate.deleteOne({ _id: id, companyId: req.companyId });
  return res.json({
    success: true,
    data: { message: "WhatsApp broadcast template deleted successfully." },
  });
}

module.exports = {
  getTemplates,
  syncTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};
