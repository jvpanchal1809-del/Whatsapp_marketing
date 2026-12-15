const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const ContactGroup = require("../src/models/ContactGroup");
const EmailTemplate = require("../src/models/EmailTemplate");
const WhatsAppTemplate = require("../src/models/WhatsAppTemplate");
const Campaign = require("../src/models/Campaign");
const Lead = require("../src/models/Lead");
const CrmTask = require("../src/models/CrmTask");
const Message = require("../src/models/Message");

const { STARTER_TEMPLATES } = require("../src/services/templateSeedService");

async function seedMasterData() {
  const mongoUri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp";
  console.log("Connecting to MongoDB at:", mongoUri);
  await mongoose.connect(mongoUri);
  console.log("✓ Connected to MongoDB database:", mongoose.connection.name);

  // 1. Locate Target Company & Admin User
  let company = await Company.findOne({ name: "gitakshmi" });
  if (!company) {
    company = await Company.findOne({});
  }
  if (!company) {
    console.error("No company found in database! Please run provisioning first.");
    process.exit(1);
  }

  let owner = await User.findOne({ companyId: company._id, role: "COMPANY_OWNER" });
  if (!owner) {
    owner = await User.findOne({ companyId: company._id });
  }
  if (!owner) {
    console.error("No user found for company:", company.name);
    process.exit(1);
  }

  console.log(`✓ Target Company: "${company.name}" (ID: ${company._id})`);
  console.log(`✓ Active Owner: "${owner.name || owner.email}" (ID: ${owner._id})`);

  // 2. Seed Contact Groups
  console.log("\n--- Seeding Contact Groups ---");
  const groupsData = [
    { name: "VIP Enterprise Clients", description: "Strategic enterprise accounts with high lifetime value", color: "#7c3aed" },
    { name: "Retail & E-commerce", description: "Online stores and retail brand operators", color: "#2563eb" },
    { name: "Technology & SaaS", description: "B2B SaaS companies and tech service providers", color: "#059669" },
    { name: "Festive Early Birds", description: "Contacts who engaged with festive promotional offers", color: "#db2777" },
  ];

  for (const g of groupsData) {
    await ContactGroup.findOneAndUpdate(
      { companyId: company._id, name: g.name },
      { $set: { description: g.description, color: g.color } },
      { upsert: true, new: true }
    );
  }
  console.log(`✓ Seeded ${groupsData.length} Contact Groups.`);

  // 3. Seed Realistic Contacts
  console.log("\n--- Seeding Contacts ---");
  const dummyContacts = [
    {
      name: "Rahul Sharma",
      phone: "+919820123456",
      email: "rahul.sharma@apexretail.in",
      groups: ["VIP Enterprise Clients", "Retail & E-commerce"],
      tags: ["VIP", "High Priority", "Decision Maker"],
      customFields: { company: "Apex Retail Pvt Ltd", city: "Mumbai", designation: "Head of Marketing", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "Website Demo Signup",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Priya Patel",
      phone: "+919876543210",
      email: "priya.patel@nexuslogistics.com",
      groups: ["VIP Enterprise Clients", "Technology & SaaS"],
      tags: ["VIP", "Hot Lead"],
      customFields: { company: "Nexus Logistics Solutions", city: "Ahmedabad", designation: "Chief Operating Officer", discount_code: "GROWTH20" },
      consentStatus: "OPTED_IN",
      consentSource: "Inbound WhatsApp Inquiry",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Amit Verma",
      phone: "+919930456789",
      email: "amit.verma@zenithcloud.io",
      groups: ["Technology & SaaS"],
      tags: ["Tech", "Enterprise", "Customer"],
      customFields: { company: "Zenith Cloud Tech", city: "Bengaluru", designation: "VP Engineering", discount_code: "FLASH40" },
      consentStatus: "OPTED_IN",
      consentSource: "API Integration Webinar",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Ananya Singh",
      phone: "+919811223344",
      email: "ananya.singh@swiftpay.in",
      groups: ["Festive Early Birds", "Retail & E-commerce"],
      tags: ["Hot Lead", "Newsletter"],
      customFields: { company: "SwiftPay Solutions", city: "New Delhi", designation: "Growth Director", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "Social Campaign",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Vikram Malhotra",
      phone: "+919845012345",
      email: "vikram@malhotratextiles.com",
      groups: ["Retail & E-commerce"],
      tags: ["Retail", "High Priority"],
      customFields: { company: "Malhotra Textiles Ltd", city: "Surat", designation: "Managing Director", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "Trade Expo 2026",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Neha Kulkarni",
      phone: "+919765432109",
      email: "neha.k@elevatedigital.agency",
      groups: ["Technology & SaaS", "Festive Early Birds"],
      tags: ["Agency", "Partner"],
      customFields: { company: "Elevate Digital Agency", city: "Pune", designation: "Founder & CEO", discount_code: "GROWTH20" },
      consentStatus: "OPTED_IN",
      consentSource: "Referral Partner",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Rajesh Iyer",
      phone: "+919884019283",
      email: "rajesh.iyer@southernfintech.com",
      groups: ["VIP Enterprise Clients"],
      tags: ["VIP", "Fintech"],
      customFields: { company: "Southern FinTech Corp", city: "Chennai", designation: "Chief Technology Officer", discount_code: "GROWTH20" },
      consentStatus: "OPTED_IN",
      consentSource: "Direct Contact",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Sneha Nair",
      phone: "+919946123456",
      email: "sneha@coastalorganics.in",
      groups: ["Retail & E-commerce", "Festive Early Birds"],
      tags: ["D2C", "Active Shopper"],
      customFields: { company: "Coastal Organics", city: "Kochi", designation: "E-commerce Manager", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "Shopify Store Sync",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Rohan Kapoor",
      phone: "+919810987654",
      email: "rohan.kapoor@novabranding.co",
      groups: ["Technology & SaaS"],
      tags: ["SaaS", "Lead"],
      customFields: { company: "Nova Branding Lab", city: "Gurugram", designation: "Head of Growth", discount_code: "FLASH40" },
      consentStatus: "OPTED_IN",
      consentSource: "Website Form",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Pooja Deshmukh",
      phone: "+919822334455",
      email: "pooja.d@agriplus.com",
      groups: ["Retail & E-commerce"],
      tags: ["Customer", "Newsletter"],
      customFields: { company: "AgriPlus Enterprises", city: "Nagpur", designation: "Commercial Lead", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "Direct Import",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Karan Mehta",
      phone: "+919833445566",
      email: "karan.mehta@urbaninteriors.in",
      groups: ["Festive Early Birds"],
      tags: ["Retail", "Festive"],
      customFields: { company: "Urban Interiors Studio", city: "Hyderabad", designation: "Partner", discount_code: "FESTIVE30" },
      consentStatus: "OPTED_IN",
      consentSource: "WhatsApp Campaign",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
    {
      name: "Deepika Sen",
      phone: "+919830112233",
      email: "deepika.sen@kolkatatech.net",
      groups: ["Technology & SaaS"],
      tags: ["Tech", "Lead"],
      customFields: { company: "Kolkata Tech Works", city: "Kolkata", designation: "Operations Lead", discount_code: "GROWTH20" },
      consentStatus: "OPTED_IN",
      consentSource: "Product Hunt",
      whatsappValid: true,
      whatsappCheckStatus: "COMPLETED",
    },
  ];

  const savedContacts = [];
  for (const c of dummyContacts) {
    const doc = await Contact.findOneAndUpdate(
      { companyId: company._id, phone: c.phone },
      { $set: { ...c, companyId: company._id } },
      { upsert: true, new: true }
    );
    savedContacts.push(doc);
  }
  console.log(`✓ Seeded ${savedContacts.length} Contacts with rich tags and custom fields.`);

  // 4. Seed Rich Email & Both Marketing Templates
  console.log("\n--- Seeding Email & Omnichannel Marketing Templates ---");
  let templateCount = 0;
  for (const tmpl of STARTER_TEMPLATES) {
    await EmailTemplate.findOneAndUpdate(
      { companyId: company._id, name: tmpl.name },
      {
        $set: {
          ...tmpl,
          companyId: company._id,
          createdBy: owner._id,
          isPrebuilt: true,
        },
      },
      { upsert: true, new: true }
    );
    templateCount++;
  }
  console.log(`✓ Seeded ${templateCount} Email & Omnichannel Templates.`);

  // 5. Seed WhatsApp Meta Cloud Broadcast Templates
  console.log("\n--- Seeding WhatsApp Broadcast Templates ---");
  const waTemplatesData = [
    {
      templateId: "wa-tmpl-welcome",
      name: "welcome_onboarding",
      language: "en",
      category: "UTILITY",
      status: "APPROVED",
      variableCount: 2,
      components: [
        { type: "HEADER", format: "TEXT", text: "Welcome to Gitakshmi Suite" },
        { type: "BODY", format: "TEXT", text: "Hello {{1}}, welcome aboard! Your business account at {{2}} is fully active. You can now engage customers and dispatch verified WhatsApp broadcasts seamlessly." },
        { type: "FOOTER", format: "TEXT", text: "Reply STOP to unsubscribe" },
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
        { type: "HEADER", format: "TEXT", text: "🎉 MEGA FESTIVE SALE" },
        { type: "BODY", format: "TEXT", text: "Hello {{1}}, unlock an exclusive 30% discount on all marketing and CRM tools for {{2}}! Use code FESTIVE30 at checkout. Tap below to claim before midnight." },
        { type: "FOOTER", format: "TEXT", text: "Gitakshmi Marketing Suite" },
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
        { type: "HEADER", format: "TEXT", text: "⚡ 24-HOUR FLASH SALE" },
        { type: "BODY", format: "TEXT", text: "Hi {{1}}, your VIP special discount for {{2}} is ending soon! Get 40% OFF on high-speed messaging broadcast credits. Claim now before expiration." },
        { type: "FOOTER", format: "TEXT", text: "Valid for 24 hours only" },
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
        { type: "HEADER", format: "TEXT", text: "🚀 Scale Your Conversions" },
        { type: "BODY", format: "TEXT", text: "Hi {{1}}, how is {{2}} managing WhatsApp broadcast outreach? Join a free 15-minute walkthrough to see how top brands achieve 98% open rates." },
        { type: "FOOTER", format: "TEXT", text: "Gitakshmi Business Growth" },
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

  for (const wt of waTemplatesData) {
    await WhatsAppTemplate.findOneAndUpdate(
      { companyId: company._id, name: wt.name, language: wt.language },
      { $set: { ...wt, companyId: company._id, lastSyncedAt: new Date() } },
      { upsert: true, new: true }
    );
  }
  console.log(`✓ Seeded ${waTemplatesData.length} WhatsApp Broadcast Templates.`);

  // 6. Seed Realistic Marketing Campaigns
  console.log("\n--- Seeding Campaigns ---");
  const festiveTemplate = await EmailTemplate.findOne({ companyId: company._id, name: "Festive & Promotional 30% Mega Sale" });

  const campaignsData = [
    {
      campaignName: "Festive Season Omnichannel Blast 2026",
      companyId: company._id,
      createdBy: owner._id,
      channel: "both",
      audienceFilter: { source: "ALL_CONTACTS", consentRequired: true },
      emailConfig: {
        subject: festiveTemplate?.subject || "🎉 Exclusive Festive Offer: 30% Off Everything!",
        previewText: "Celebrate with 30% off automated messaging suites.",
        htmlMessage: festiveTemplate?.htmlContent || "<p>Festive Mega Sale</p>",
        plainText: festiveTemplate?.plainText || "Festive Mega Sale",
        fromName: "Gitakshmi Marketing",
        fromEmail: "offers@gitakshmi.com",
      },
      whatsappConfig: {
        dispatchMode: "DIRECT_MESSAGE",
        customMessage: festiveTemplate?.whatsappContent?.body || "Exclusive Festive 30% Off Offer",
      },
      metrics: {
        totalRecipients: 450,
        processedCount: 450,
        successCount: 442,
        failedCount: 8,
        verifiedCount: 442,
        openCount: 312,
        clickCount: 128,
        progress: 100,
      },
      status: "COMPLETED",
      startedAt: new Date(Date.now() - 24 * 3600 * 1000),
      completedAt: new Date(Date.now() - 23 * 3600 * 1000),
    },
    {
      campaignName: "WhatsApp Flash Sale 24h VIP Alert",
      companyId: company._id,
      createdBy: owner._id,
      channel: "whatsapp",
      audienceFilter: { source: "ALL_CONTACTS", consentRequired: true },
      whatsappConfig: {
        dispatchMode: "TEMPLATE",
        templateName: "flash_sale_vip",
        templateId: "wa-tmpl-flash-sale",
      },
      metrics: {
        totalRecipients: 320,
        processedCount: 320,
        successCount: 315,
        failedCount: 5,
        verifiedCount: 315,
        openCount: 288,
        clickCount: 94,
        progress: 100,
      },
      status: "COMPLETED",
      startedAt: new Date(Date.now() - 48 * 3600 * 1000),
      completedAt: new Date(Date.now() - 47 * 3600 * 1000),
    },
    {
      campaignName: "Gitakshmi 2.0 Product Launch Announcement",
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      audienceFilter: { source: "ALL_CONTACTS", consentRequired: true },
      emailConfig: {
        subject: "🚀 Introducing Gitakshmi 2.0: The Future of Omnichannel Engagement",
        previewText: "Scale your customer outreach with automated WhatsApp & Email workflows.",
        htmlMessage: "<h1>Welcome to Gitakshmi 2.0</h1>",
        fromName: "Gitakshmi Announcements",
        fromEmail: "team@gitakshmi.com",
      },
      metrics: {
        totalRecipients: 500,
        processedCount: 0,
        successCount: 0,
        failedCount: 0,
        progress: 0,
      },
      status: "SCHEDULED",
      scheduledAt: new Date(Date.now() + 24 * 3600 * 1000),
    },
  ];

  for (const cmp of campaignsData) {
    await Campaign.findOneAndUpdate(
      { companyId: company._id, campaignName: cmp.campaignName },
      { $set: cmp },
      { upsert: true, new: true }
    );
  }
  console.log(`✓ Seeded ${campaignsData.length} Live/Historical Marketing Campaigns.`);

  // 7. Seed CRM Leads & Tasks
  console.log("\n--- Seeding CRM Leads & Tasks ---");
  const leadsData = [
    {
      title: "Enterprise Omnichannel Expansion",
      contactId: savedContacts[0]._id,
      stage: "QUALIFIED",
      value: 45000,
      notes: "Apex Retail wants to broadcast to 50k weekly contacts across India.",
    },
    {
      title: "WhatsApp Automation Suite Setup",
      contactId: savedContacts[1]._id,
      stage: "CONTACTED",
      value: 25000,
      notes: "Nexus Logistics requested demo for logistics status dispatch via WhatsApp.",
    },
    {
      title: "B2B SaaS Broadcast Pilot",
      contactId: savedContacts[2]._id,
      stage: "WON",
      value: 60000,
      notes: "Zenith Cloud Tech signed up for 12 months annual marketing tier.",
    },
    {
      title: "Support Chatbot & Outbound Integration",
      contactId: savedContacts[3]._id,
      stage: "NEW",
      value: 35000,
      notes: "SwiftPay Solutions interested in two-way interactive messaging.",
    },
  ];

  const savedLeads = [];
  for (const l of leadsData) {
    const leadDoc = await Lead.findOneAndUpdate(
      { companyId: company._id, title: l.title },
      {
        $set: {
          ...l,
          companyId: company._id,
          assignedAgentId: owner._id,
          createdBy: owner._id,
        },
      },
      { upsert: true, new: true }
    );
    savedLeads.push(leadDoc);
  }
  console.log(`✓ Seeded ${savedLeads.length} CRM Leads.`);

  const tasksData = [
    {
      title: "Follow up with Rahul Sharma on Festive Campaign Pilot",
      leadId: savedLeads[0]._id,
      dueAt: new Date(Date.now() + 24 * 3600 * 1000),
      notes: "Review ROI dashboard and offer volume discount.",
      status: "OPEN",
    },
    {
      title: "Deliver customized WhatsApp template preview to Nexus Logistics",
      leadId: savedLeads[1]._id,
      dueAt: new Date(Date.now() + 12 * 3600 * 1000),
      notes: "Prepare mobile smartphone mockup screenshot.",
      status: "OPEN",
    },
    {
      title: "Review campaign analytics report with team",
      leadId: savedLeads[2]._id,
      dueAt: new Date(Date.now() + 48 * 3600 * 1000),
      notes: "Prepare export CSV from dashboard.",
      status: "OPEN",
    },
  ];

  for (const t of tasksData) {
    await CrmTask.findOneAndUpdate(
      { companyId: company._id, title: t.title },
      {
        $set: {
          ...t,
          companyId: company._id,
          assignedAgentId: owner._id,
          createdBy: owner._id,
        },
      },
      { upsert: true, new: true }
    );
  }
  console.log(`✓ Seeded ${tasksData.length} CRM Tasks.`);

  // 8. Seed Outbound Messages (for Dashboard stats & recent activity)
  console.log("\n--- Seeding Outbound Messages ---");
  const messagesData = [
    {
      contactId: savedContacts[0]._id,
      direction: "OUTBOUND",
      type: "TEMPLATE",
      content: "Hello Rahul Sharma, celebrate with an exclusive 30% DISCOUNT on Gitakshmi suites!",
      status: "READ",
      templateName: "festive_mega_offer",
      providerStatus: "read",
    },
    {
      contactId: savedContacts[1]._id,
      direction: "OUTBOUND",
      type: "TEMPLATE",
      content: "Hi Priya Patel, your VIP access for Nexus Logistics is now unlocked!",
      status: "DELIVERED",
      templateName: "flash_sale_vip",
      providerStatus: "delivered",
    },
    {
      contactId: savedContacts[2]._id,
      direction: "OUTBOUND",
      type: "TEMPLATE",
      content: "Hi Amit Verma, join our private walkthrough to 3x outbound conversions.",
      status: "READ",
      templateName: "b2b_growth_demo",
      providerStatus: "read",
    },
    {
      contactId: savedContacts[3]._id,
      direction: "OUTBOUND",
      type: "TEMPLATE",
      content: "Hello Ananya Singh, welcome aboard! Your account is active.",
      status: "DELIVERED",
      templateName: "welcome_onboarding",
      providerStatus: "delivered",
    },
    {
      contactId: savedContacts[4]._id,
      direction: "OUTBOUND",
      type: "TEXT",
      content: "Hi Vikram Malhotra, thank you for connecting with Gitakshmi at the Trade Expo.",
      status: "SENT",
      providerStatus: "sent",
    },
  ];

  for (const m of messagesData) {
    await Message.create({
      ...m,
      companyId: company._id,
      sentBy: owner._id,
      createdAt: new Date(),
    });
  }
  console.log(`✓ Seeded ${messagesData.length} Outbound Messages.`);

  console.log("\n=======================================================");
  console.log("🎉 ALL MARKETING TEMPLATES & DUMMY DATA SEEDED SUCCESSFULLY!");
  console.log("=======================================================\n");

  await mongoose.disconnect();
}

seedMasterData().catch((err) => {
  console.error("Error seeding master demo data:", err);
  process.exit(1);
});
