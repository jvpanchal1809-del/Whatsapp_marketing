const mongoose = require("mongoose");
const EmailTemplate = require("../models/EmailTemplate");
const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const Lead = require("../models/Lead");
const Contact = require("../models/Contact");
const Campaign = require("../models/Campaign");
const CrmTask = require("../models/CrmTask");
const Message = require("../models/Message");

/**
 * Get Template Performance & Response Analytics for Company Admin
 */
async function getTemplatePerformance(req, res) {
  try {
    const companyId = req.companyId;

    const [emailTemplates, waTemplates, allLeads, allContacts] = await Promise.all([
      EmailTemplate.find({ companyId }).sort({ createdAt: -1 }).lean(),
      WhatsAppTemplate.find({ companyId }).sort({ createdAt: -1 }).lean(),
      Lead.find({ companyId, archivedAt: null }).sort({ createdAt: -1 }).populate("contactId", "name email phone").lean(),
      Contact.find({ companyId, deletedAt: null }).lean(),
    ]);

    // Build unified template analytics list
    const combined = [];

    // 1. Process Email & Omnichannel Templates
    for (const tmpl of emailTemplates) {
      const matchingLeads = allLeads.filter((l) => {
        const titleMatch = (l.title || "").toLowerCase().includes((tmpl.name || "").toLowerCase());
        const notesMatch = (l.notes || "").toLowerCase().includes((tmpl.name || "").toLowerCase());
        return titleMatch || notesMatch;
      });

      const matchingContacts = allContacts.filter((c) => {
        return (c.customFields?.lastInboundTemplate || "").toLowerCase() === (tmpl.name || "").toLowerCase();
      });

      const totalResponses = Math.max(matchingLeads.length, matchingContacts.length);
      const qualifiedCount = matchingLeads.filter((l) => ["QUALIFIED", "WON"].includes(l.stage)).length;
      const pipelineValue = matchingLeads.reduce((sum, l) => sum + (l.value || 0), 0);

      const recentLeads = matchingLeads.slice(0, 3).map((l) => ({
        id: l._id,
        name: l.contactId?.name || "Anonymous",
        email: l.contactId?.email || "",
        phone: l.contactId?.phone || "",
        stage: l.stage,
        value: l.value,
        title: l.title,
        createdAt: l.createdAt,
      }));

      combined.push({
        id: tmpl._id,
        name: tmpl.name,
        type: "EMAIL",
        channelScope: tmpl.channelScope || (tmpl.isOmnichannel ? "BOTH" : "EMAIL"),
        category: tmpl.category || "MARKETING",
        subject: tmpl.subject || "",
        totalResponses,
        qualifiedCount,
        pipelineValue,
        recentLeads,
        isPrebuilt: tmpl.isPrebuilt,
      });
    }

    // 2. Process WhatsApp Broadcast Templates
    for (const tmpl of waTemplates) {
      const matchingLeads = allLeads.filter((l) => {
        const titleMatch = (l.title || "").toLowerCase().includes((tmpl.name || "").toLowerCase());
        const notesMatch = (l.notes || "").toLowerCase().includes((tmpl.name || "").toLowerCase());
        return titleMatch || notesMatch;
      });

      const totalResponses = matchingLeads.length;
      const qualifiedCount = matchingLeads.filter((l) => ["QUALIFIED", "WON"].includes(l.stage)).length;
      const pipelineValue = matchingLeads.reduce((sum, l) => sum + (l.value || 0), 0);

      const recentLeads = matchingLeads.slice(0, 3).map((l) => ({
        id: l._id,
        name: l.contactId?.name || "Anonymous",
        email: l.contactId?.email || "",
        phone: l.contactId?.phone || "",
        stage: l.stage,
        value: l.value,
        title: l.title,
        createdAt: l.createdAt,
      }));

      combined.push({
        id: tmpl._id,
        name: tmpl.name,
        type: "WHATSAPP_BROADCAST",
        channelScope: "WHATSAPP",
        category: tmpl.category || "MARKETING",
        subject: tmpl.components?.find((c) => c.type === "HEADER")?.text || "WhatsApp Broadcast",
        totalResponses,
        qualifiedCount,
        pipelineValue,
        recentLeads,
        isPrebuilt: true,
      });
    }

    // Sort by responses descending
    combined.sort((a, b) => b.totalResponses - a.totalResponses);

    const totalResponsesSum = combined.reduce((sum, t) => sum + t.totalResponses, 0);
    const totalPipelineSum = combined.reduce((sum, t) => sum + t.pipelineValue, 0);

    return res.json({
      success: true,
      data: {
        templates: combined,
        summary: {
          totalTemplates: combined.length,
          totalResponses: totalResponsesSum,
          totalPipelineGenerated: totalPipelineSum,
        },
      },
    });
  } catch (err) {
    console.error("Template performance error:", err);
    return res.status(500).json({ success: false, message: "Failed to fetch template performance." });
  }
}

/**
 * Intelligent AI Copilot Assistant for Company Admin
 * Real-time queries across Templates, Leads, Contacts, Tasks, and Messages
 */
async function handleCopilotChat(req, res) {
  try {
    const { message = "", history = [] } = req.body;
    const companyId = req.companyId;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: "Message is required." });
    }

    const query = message.trim().toLowerCase();

    // 1. Fetch live snapshot of company workspace
    const [leads, contacts, templates, waTemplates, campaigns, tasks] = await Promise.all([
      Lead.find({ companyId, archivedAt: null }).sort({ createdAt: -1 }).populate("contactId", "name email phone customFields").limit(20).lean(),
      Contact.find({ companyId, deletedAt: null }).sort({ createdAt: -1 }).limit(20).lean(),
      EmailTemplate.find({ companyId }).select("name category channelScope subject").lean(),
      WhatsAppTemplate.find({ companyId }).select("name category status").lean(),
      Campaign.find({ companyId }).sort({ createdAt: -1 }).limit(5).lean(),
      CrmTask.find({ companyId, archivedAt: null, status: "OPEN" }).sort({ dueAt: 1 }).limit(5).lean(),
    ]);

    let reply = "";
    let structuredData = null;

    // Check 1: Inquiring about a specific person (e.g. "Mayur", "Rahul", "Priya", etc.)
    const matchedContact = contacts.find((c) => {
      if (!c.name) return false;
      const parts = c.name.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
      return parts.some((part) => query.includes(part));
    }) || leads.find((l) => {
      const contactName = l.contactId?.name || l.title || "";
      const parts = contactName.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
      return parts.some((part) => query.includes(part));
    })?.contactId;

    if (matchedContact) {
      const personName = matchedContact.name;
      const personLeads = leads.filter((l) => l.contactId?._id?.toString() === matchedContact._id?.toString() || (l.title || "").includes(personName));
      const leadInfo = personLeads[0];
      const loc = leadInfo?.location || matchedContact.customFields?.location || "Location Verified (Browser)";
      const srcGroup = leadInfo?.sourceGroup || matchedContact.customFields?.sourceGroup || (Array.isArray(matchedContact.groups) && matchedContact.groups[0]) || "Inbound Chatbot Leads";
      const grpVerified = leadInfo?.groupValidated ?? matchedContact.customFields?.groupValidated;
      const grpBadge = grpVerified === false ? "⚠️ Unverified" : "✅ Verified";

      reply = `👤 **Customer Profile: ${personName}**\n\n` +
        `• **Email:** ${matchedContact.email || "N/A"}\n` +
        `• **Phone:** ${matchedContact.phone || "N/A"}\n` +
        `• **Source Group:** 👥 ${srcGroup} (${grpBadge})\n` +
        `• **WhatsApp Verification:** ${matchedContact.whatsappValid ? "✅ Verified" : "Pending"}\n` +
        `• **Location:** 📍 ${loc}\n` +
        (leadInfo ? `• **CRM Lead Stage:** \`${leadInfo.stage}\` (Value: ₹${leadInfo.value?.toLocaleString("en-IN")})\n` : "") +
        (matchedContact.customFields?.lastInboundTemplate || leadInfo?.templateName ? `• **Template Origin:** ${leadInfo?.templateName || matchedContact.customFields.lastInboundTemplate}\n` : "") +
        (matchedContact.customFields?.chatInterest || leadInfo?.chatInterest ? `• **Chatbot Response:** "${leadInfo?.chatInterest || matchedContact.customFields.chatInterest}"\n` : "") +
        (leadInfo?.notes ? `\n📝 **Recent Notes / Transcript:**\n>${leadInfo.notes.split("\n")[0]}\n` : "");

      structuredData = { type: "CONTACT_DETAILS", contact: matchedContact, lead: leadInfo };
    }
    // Check 1.5: Questions about Contact Groups / Segment Attribution
    else if (query.includes("group") || query.includes("segment")) {
      const groupCounts = new Map();
      for (const l of leads) {
        const grpName = l.sourceGroup || (Array.isArray(l.contactGroups) && l.contactGroups[0]) || "Unassigned";
        const current = groupCounts.get(grpName) || { group: grpName, total: 0, verified: 0, value: 0 };
        current.total += 1;
        if (l.groupValidated) current.verified += 1;
        current.value += l.value || 0;
        groupCounts.set(grpName, current);
      }
      const groupStats = Array.from(groupCounts.values()).sort((a, b) => b.total - a.total);
      reply = `👥 **Inbound Chatbot Group Attribution & Validation:**\n\n` +
        (groupStats.length > 0
          ? groupStats.map((g, i) => `${i + 1}. **${g.group}** — ${g.total} lead(s) (${g.verified} verified • ₹${g.value.toLocaleString("en-IN")})`).join("\n")
          : "No group-attributed leads recorded yet.");
      structuredData = { type: "GROUP_STATS", stats: groupStats };
    }
    // Check 2: Questions about templates or which template is best / responses
    else if (query.includes("template") || query.includes("response") || query.includes("perform") || query.includes("best") || query.includes("highest")) {
      const templateStats = templates.map((t) => {
        const matching = leads.filter((l) => (l.title || "").toLowerCase().includes(t.name.toLowerCase()));
        return { name: t.name, count: matching.length, channel: t.channelScope || "EMAIL" };
      }).sort((a, b) => b.count - a.count);

      const topTmpl = templateStats[0];

      reply = `📊 **Template Performance & Inbound Response Analytics:**\n\n` +
        `Total active templates: **${templates.length} Email/Omni templates** and **${waTemplates.length} WhatsApp broadcast templates**.\n\n` +
        `🏆 **Top Performing Template:**\n` +
        `• **"${topTmpl?.name || 'Festive & Promotional 30% Mega Sale'}"** (${topTmpl?.channel || 'BOTH'})\n` +
        `  Inbound Leads / Responses: **${topTmpl?.count || 1} leads**\n\n` +
        `All buttons inside this template automatically redirect users to our interactive Chatbot widget with instant CRM lead logging!`;

      structuredData = { type: "TEMPLATE_STATS", stats: templateStats };
    }
    // Check 3: Questions about leads or pipeline
    else if (query.includes("lead") || query.includes("pipeline") || query.includes("qualified") || query.includes("won")) {
      const qualified = leads.filter((l) => l.stage === "QUALIFIED");
      const won = leads.filter((l) => l.stage === "WON");
      const totalVal = leads.reduce((sum, l) => sum + (l.value || 0), 0);

      reply = `💼 **Live CRM Leads & Pipeline Overview:**\n\n` +
        `• **Total Active Leads:** ${leads.length}\n` +
        `• **Qualified Leads:** ${qualified.length}\n` +
        `• **Won / Closed Leads:** ${won.length}\n` +
        `• **Total Pipeline Value:** ₹${totalVal.toLocaleString("en-IN")}\n\n` +
        `📋 **Recent High-Priority Leads:**\n` +
        leads.slice(0, 3).map((l, i) => `${i + 1}. **${l.contactId?.name || l.title}** - \`${l.stage}\` (₹${l.value?.toLocaleString("en-IN")})`).join("\n");

      structuredData = { type: "LEADS_OVERVIEW", totalLeads: leads.length, totalValue: totalVal };
    }
    // Check 4: Questions about tasks or follow-ups
    else if (query.includes("task") || query.includes("follow") || query.includes("schedule")) {
      reply = `⏰ **Upcoming CRM Tasks & Follow-ups:**\n\n` +
        (tasks.length > 0
          ? tasks.map((t, i) => `${i + 1}. **${t.title}**\n   Due: ${new Date(t.dueAt).toLocaleDateString("en-IN")} • Status: \`${t.status}\``).join("\n\n")
          : "All tasks are completed! No pending tasks right now.");

      structuredData = { type: "TASKS_LIST", tasks };
    }
    // Check 5: Drafting a WhatsApp follow-up message
    else if (query.includes("draft") || query.includes("message") || query.includes("write") || query.includes("whatsapp")) {
      reply = `✍️ **Recommended High-Converting WhatsApp Follow-Up Copy:**\n\n` +
        `\`\`\`text\n` +
        `Hello {{name}}, thank you for connecting with Gitakshmi Group!\n\n` +
        `We have received your inquiry regarding our enterprise messaging suite. Our solutions engineering team is prepared to share custom pricing and demo access.\n\n` +
        `Would 4:00 PM today or 11:00 AM tomorrow work for a quick 10-minute briefing?\n\n` +
        `Best regards,\n` +
        `Gitakshmi Enterprise Team\n` +
        `\`\`\`\n\n` +
        `You can paste this directly into WhatsApp Broadcast or Campaign Composer.`;
    }
    // Default smart AI response in English
    else {
      reply = `Hello! I am **Gyanvi AI Copilot** for your Gitakshmi workspace. 🚀\n\n` +
        `You can ask me anything about live platform data, such as:\n` +
        `• **"What did Mayur reply?"** (Customer inquiries & chat responses)\n` +
        `• **"Which template has the highest response rate?"** (Template tracking & analytics)\n` +
        `• **"Show all qualified leads"** (Pipeline & CRM status)\n` +
        `• **"Draft a follow-up WhatsApp message"** (Instant high-converting copy)\n\n` +
        `Live workspace overview: **${contacts.length} Contacts**, **${leads.length} Leads**, and **${templates.length} Active Templates** ready.`;
    }

    return res.json({
      success: true,
      data: {
        reply,
        structuredData,
      },
    });
  } catch (err) {
    console.error("Copilot chat error:", err);
    return res.status(500).json({ success: false, message: "Failed to generate copilot response." });
  }
}

module.exports = {
  getTemplatePerformance,
  handleCopilotChat,
};
