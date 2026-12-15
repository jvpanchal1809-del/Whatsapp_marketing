const Contact = require("../models/Contact");
const LeadScoreRule = require("../models/LeadScoreRule");

const DEFAULT_RULES = [
  { eventType: "CLICK", label: "Qualified Email Link Click", points: 10 },
  { eventType: "PAGE_VIEW", label: "Website / Pricing Page Visit", points: 5 },
  { eventType: "REPLY", label: "Email Reply Received", points: 20 },
  { eventType: "CHATBOT_INQUIRY", label: "Gyanvi Chatbot Inquiry", points: 25 },
  { eventType: "FORM_SUBMIT", label: "Lead Form Submitted", points: 20 },
  { eventType: "CONVERSION", label: "Conversion Event", points: 35 },
  { eventType: "UNSUBSCRIBE", label: "Unsubscribed / Negative Engagement", points: -30 },
];

const PRODUCT_KEYWORDS = [
  { pattern: /sap|ams|s4hana/i, product: "SAP AMS" },
  { pattern: /hrms|payroll|attendance/i, product: "Gitakshmi HRMS" },
  { pattern: /vendor|procurement/i, product: "Vendor Management" },
  { pattern: /expense|reimburse/i, product: "Expense Management" },
  { pattern: /crm|pipeline|sales/i, product: "Business CRM" },
  { pattern: /sign|esign|signature/i, product: "Gitakshmi Sign" },
  { pattern: /marine|vessel|port/i, product: "Marine Infra" },
];

function classifyLeadCategory(score = 0) {
  const n = Number(score || 0);
  if (n >= 75) return "HIGH_INTENT";
  if (n >= 45) return "HOT";
  if (n >= 20) return "WARM";
  if (n >= 5) return "PASSIVE";
  if (n > 0) return "COLD";
  return "UNENGAGED";
}

function inferProductInterest(text = "") {
  const s = String(text || "");
  for (const item of PRODUCT_KEYWORDS) {
    if (item.pattern.test(s)) return item.product;
  }
  return "";
}

async function ensureDefaultScoringRules(companyId) {
  const existingCount = await LeadScoreRule.countDocuments({ companyId });
  if (existingCount === 0) {
    await LeadScoreRule.insertMany(DEFAULT_RULES.map((r) => ({ ...r, companyId }))).catch(() => {});
  }
}

async function applyBehavioralScore(companyId, contactId, eventType, { humanConfidence = "HIGH", urlOrLabel = "" } = {}) {
  if (!companyId || !contactId || !eventType) return null;
  if (humanConfidence === "BOT_SUSPECTED" || humanConfidence === "LOW_PROXY") {
    return null; // Never inflate scores from security bots or privacy proxies
  }

  await ensureDefaultScoringRules(companyId);
  const rules = await LeadScoreRule.find({ companyId, eventType, active: true }).lean();
  let delta = 0;
  let product = inferProductInterest(urlOrLabel);

  for (const r of rules) {
    if (r.urlPattern) {
      if (String(urlOrLabel || "").toLowerCase().includes(r.urlPattern.toLowerCase())) {
        delta += Number(r.points || 0);
        if (!product && r.productCategory) product = r.productCategory;
      }
    } else {
      delta += Number(r.points || 0);
    }
  }

  const contact = await Contact.findOne({ _id: contactId, companyId, deletedAt: null });
  if (!contact) return null;

  const nextScore = Math.max(0, (contact.leadScore || 0) + delta);
  contact.leadScore = nextScore;
  contact.leadCategory = classifyLeadCategory(nextScore);
  contact.lastEngagedAt = new Date();
  if (product && !(contact.productInterests || []).includes(product)) {
    contact.productInterests = [...(contact.productInterests || []), product].slice(0, 20);
  }
  await contact.save();
  return { leadScore: contact.leadScore, leadCategory: contact.leadCategory, productInterests: contact.productInterests };
}

module.exports = {
  classifyLeadCategory,
  inferProductInterest,
  ensureDefaultScoringRules,
  applyBehavioralScore,
};
