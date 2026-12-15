const EmailTemplate = require("../models/EmailTemplate");
const Company = require("../models/Company");
const User = require("../models/User");

const STARTER_TEMPLATES = [
  {
    name: "Festive & Promotional 30% Mega Sale",
    category: "MARKETING",
    channelScope: "BOTH",
    isOmnichannel: true,
    subject: "🎉 Exclusive Festive Offer for {{name}}: Unlock 30% Off Everything!",
    previewText: "Celebrate with 30% off automated messaging suites for {{company}}.",
    variables: ["name", "company"],
    whatsappContent: {
      header: "🎉 MEGA FESTIVE OFFER",
      body: "Hi {{name}}, celebrate this festive season with an exclusive *30% DISCOUNT* on all Gitakshmi WhatsApp & Email marketing suites for *{{company}}*! 🚀\n\nUse voucher code: *FESTIVE30*\n\n✅ Unlimited broadcast speed\n✅ Verified WhatsApp green badge support\n✅ Real-time delivery & click tracking\n\nTap below to claim your discount before midnight!",
      footer: "Gitakshmi Marketing • Reply STOP to unsubscribe",
      buttons: [
        { type: "URL", text: "Claim 30% Off Now", url: "{{appUrl}}/chat?tmpl=Festive%20Mega%20Sale&name={{name}}&email={{email}}&company={{company}}&group={{group}}" },
        { type: "QUICK_REPLY", text: "Speak to Specialist" },
      ],
    },
    htmlContent: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Festive Mega Sale</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #0f172a; }
    .container { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; }
    .hero { background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 50%, #db2777 100%); padding: 44px 32px; text-align: center; color: #ffffff; }
    .hero-badge { display: inline-block; background: rgba(255,255,255,0.22); backdrop-filter: blur(8px); border: 1px solid rgba(255,255,255,0.4); padding: 6px 16px; border-radius: 20px; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 14px; }
    .hero h1 { margin: 0; font-size: 28px; font-weight: 800; line-height: 1.25; }
    .hero p { margin: 10px 0 0; font-size: 15px; opacity: 0.95; line-height: 1.5; }
    .body-content { padding: 36px 32px; font-size: 15px; line-height: 1.65; color: #334155; }
    .offer-box { background: linear-gradient(180deg, #fdf4ff 0%, #fae8ff 100%); border: 2px dashed #c084fc; border-radius: 12px; padding: 24px; text-align: center; margin: 28px 0; }
    .promo-tag { font-size: 12px; font-weight: 700; color: #86198f; text-transform: uppercase; letter-spacing: 1px; }
    .promo-code { font-size: 32px; font-weight: 800; color: #701a75; letter-spacing: 4px; margin: 8px 0; font-family: monospace; }
    .feature-grid { margin: 24px 0; border-top: 1px solid #f1f5f9; padding-top: 20px; }
    .feature-item { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px; font-size: 14px; }
    .check-icon { color: #16a34a; font-weight: bold; font-size: 16px; line-height: 1; }
    .cta-btn { display: inline-block; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #ffffff !important; padding: 14px 36px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 15px; box-shadow: 0 4px 14px rgba(79, 70, 229, 0.4); transition: transform 0.2s; }
    .footer { text-align: center; padding: 24px; font-size: 12px; color: #94a3b8; background: #fafafa; border-top: 1px solid #f1f5f9; }
  </style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <div class="hero-badge">Limited Time Festival Exclusive</div>
      <h1>Unlock 30% OFF for {{name}}</h1>
      <p>Supercharge business communication & engagement at <strong>{{company}}</strong></p>
    </div>
    <div class="body-content">
      <p>Hello <strong>{{name}}</strong>,</p>
      <p>We are thrilled to celebrate this festive season with you! To help <strong>{{company}}</strong> reach more customers and maximize engagement, we have activated an exclusive 30% savings voucher on our enterprise marketing suite.</p>
      
      <div class="offer-box">
        <div class="promo-tag">Your Exclusive Promo Code</div>
        <div class="promo-code">FESTIVE30</div>
        <small style="color: #64748b;">Instant 30% off any quarterly or annual campaign plan. Expires in 48 hours.</small>
      </div>

      <div class="feature-grid">
        <div class="feature-item"><span class="check-icon">✓</span> <span>High-throughput WhatsApp broadcasts with Meta Cloud API</span></div>
        <div class="feature-item"><span class="check-icon">✓</span> <span>Responsive drag-and-drop email designs with real-time analytics</span></div>
        <div class="feature-item"><span class="check-icon">✓</span> <span>Dynamic variables, lead segmentation, and automated tracking</span></div>
      </div>

      <div style="text-align: center; margin: 32px 0 10px;">
        <a href="{{appUrl}}/chat?tmpl=Festive%20Mega%20Sale&name={{name}}&email={{email}}&company={{company}}&group={{group}}" class="cta-btn">Claim Your 30% Discount & Chat →</a>
      </div>
    </div>
    <div class="footer">
      Sent by <strong>Gitakshmi Technologies Private Limited</strong> • Delivering seamless omnichannel marketing.<br>
      © 2026 Gitakshmi Technologies. All rights reserved.
    </div>
  </div>
</body>
</html>`,
    plainText: "Hello {{name}},\n\nCelebrate with an exclusive 30% OFF on all Gitakshmi marketing suites for {{company}}!\n\nUse promo code FESTIVE30 at https://campaigns.gitakshmi.com/offers",
  },
  {
    name: "New Product Launch & Automation Suite",
    category: "MARKETING",
    channelScope: "EMAIL",
    isOmnichannel: false,
    subject: "🚀 Introducing Gitakshmi 2.0: The Future of Omnichannel Engagement",
    previewText: "Scale your customer outreach with automated WhatsApp & Email workflows.",
    variables: ["name", "company"],
    htmlContent: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>New Product Launch</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
    .header { background: #0f172a; padding: 36px 28px; text-align: center; color: #ffffff; }
    .pill { display: inline-block; background: #2563eb; color: #ffffff; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; text-transform: uppercase; margin-bottom: 12px; }
    .header h1 { margin: 0; font-size: 26px; font-weight: 800; }
    .header p { margin: 8px 0 0; font-size: 14px; color: #94a3b8; }
    .content { padding: 32px 28px; font-size: 15px; line-height: 1.6; }
    .card { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 20px; margin: 20px 0; }
    .btn { display: inline-block; background: #2563eb; color: #ffffff !important; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; }
    .footer { text-align: center; padding: 20px; font-size: 12px; color: #64748b; border-top: 1px solid #f1f5f9; background: #fafafa; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="pill">Major Platform Release</div>
      <h1>Welcome to Gitakshmi 2.0</h1>
      <p>Engineered for high-performing marketing teams</p>
    </div>
    <div class="content">
      <p>Dear <strong>{{name}}</strong>,</p>
      <p>We are delighted to introduce the next evolution of communication software built specifically to empower <strong>{{company}}</strong>.</p>
      <div class="card">
        <h4 style="margin: 0 0 10px; color: #1e40af;">🚀 What is New in Version 2.0:</h4>
        <ul style="margin: 0; padding-left: 20px; color: #334155;">
          <li><strong>Unified Broadcast Studio:</strong> Compose WhatsApp & Email campaigns simultaneously.</li>
          <li><strong>Smart Audience Segmentation:</strong> Filter contacts dynamically by tags and CRM lead stage.</li>
          <li><strong>Direct Baileys & Meta API:</strong> Maximum deliverability with fallback support.</li>
        </ul>
      </div>
      <p>Take a tour of the updated studio and launch your first synchronized campaign today.</p>
      <div style="text-align: center; margin: 28px 0;">
        <a href="{{appUrl}}/chat?tmpl=Product%20Launch%20Suite&name={{name}}&email={{email}}&company={{company}}&group={{group}}" class="btn">Explore Features & Chat →</a>
      </div>
    </div>
    <div class="footer">
      © 2026 Gitakshmi Technologies Private Limited. All rights reserved.
    </div>
  </div>
</body>
</html>`,
    plainText: "Dear {{name}},\n\nDiscover Gitakshmi 2.0: The next evolution of omnichannel communication for {{company}}.\n\nExplore at https://campaigns.gitakshmi.com/dashboard",
  },
  {
    name: "VIP Special Offer (Email & WhatsApp)",
    category: "MARKETING",
    channelScope: "BOTH",
    isOmnichannel: true,
    subject: "Special VIP Offer for {{name}}: Unlock 20% Off! 🎉",
    previewText: "Exclusive VIP promotional offer just for you and {{company}}.",
    whatsappContent: {
      header: "VIP Special Discount",
      body: "Hi {{name}}, we have an exciting VIP offer for {{company}}! Enjoy *20% OFF* on communication and CRM plans this week only with code *GROWTH20*. Tap below to claim.",
      footer: "Gitakshmi Promotions • Reply STOP to unsubscribe",
      buttons: [
        { type: "URL", text: "Claim 20% Off", url: "https://campaigns.gitakshmi.com/offers" },
        { type: "QUICK_REPLY", text: "Remind Me Later" },
      ],
    },
    variables: ["name", "company"],
    htmlContent: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #faf5ff; margin: 0; padding: 24px; color: #2d3748; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06); border: 1px solid #f3e8ff; }
    .header { background: linear-gradient(135deg, #7e22ce, #9333ea); padding: 32px 28px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 700; }
    .content { padding: 30px 28px; line-height: 1.6; font-size: 15px; }
    .coupon-box { text-align: center; background: #faf5ff; border: 2px dashed #c084fc; border-radius: 10px; padding: 20px; margin: 24px 0; }
    .coupon-code { font-size: 26px; font-weight: 800; letter-spacing: 3px; color: #7e22ce; margin: 6px 0; font-family: monospace; }
    .btn { display: inline-block; background: #7e22ce; color: #ffffff !important; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 14px; }
    .footer { text-align: center; padding: 20px; font-size: 12px; color: #94a3b8; border-top: 1px solid #f1f5f9; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Exclusive VIP Special Offer</h1>
      <p style="margin: 6px 0 0; opacity: 0.9;">Curated especially for {{name}}</p>
    </div>
    <div class="content">
      <p>Hi <strong>{{name}}</strong>,</p>
      <p>As a valued partner at <strong>{{company}}</strong>, enjoy an exclusive <strong>20% discount</strong> on our advanced communication plans.</p>
      <div class="coupon-box">
        <div style="font-size: 12px; color: #6b21a8; font-weight: 600; text-transform: uppercase;">Your Promo Voucher</div>
        <div class="coupon-code">GROWTH20</div>
        <small style="color: #64748b;">Valid for the next 7 days only.</small>
      </div>
      <div style="text-align: center;">
        <a href="{{appUrl}}/chat?tmpl=VIP%20Special%20Offer&name={{name}}&email={{email}}&company={{company}}&group={{group}}" class="btn">Claim 20% Discount & Chat →</a>
      </div>
    </div>
    <div class="footer">
      Sent with ❤️ by Gitakshmi Technologies. Unsubscribe anytime.
    </div>
  </div>
</body>
</html>`,
    plainText: "Hi {{name}},\n\nEnjoy an exclusive 20% discount for {{company}} with code GROWTH20.\n\nClaim now at https://campaigns.gitakshmi.com/offers",
  },
  {
    name: "Webinar & Free Demo Booking",
    category: "MARKETING",
    channelScope: "EMAIL",
    isOmnichannel: false,
    subject: "🎯 Private Invitation: 3x Your Outbound Conversions with {{company}}",
    previewText: "Reserve your seat for the live omnichannel marketing workshop.",
    variables: ["name", "company"],
    htmlContent: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
    .header { background: linear-gradient(135deg, #059669, #10b981); padding: 32px 28px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 700; }
    .content { padding: 30px 28px; font-size: 15px; line-height: 1.6; }
    .btn { display: inline-block; background: #059669; color: #ffffff !important; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; }
    .footer { text-align: center; padding: 20px; font-size: 12px; color: #64748b; border-top: 1px solid #f1f5f9; background: #fafafa; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Exclusive Live Strategy Masterclass</h1>
      <p style="margin: 6px 0 0; opacity: 0.95;">Reserved for {{name}} & team {{company}}</p>
    </div>
    <div class="content">
      <p>Hi <strong>{{name}}</strong>,</p>
      <p>How would <strong>{{company}}</strong> benefit from sending personalized WhatsApp campaigns with 98% open rates alongside verified email flows?</p>
      <p>Join our live 30-minute interactive demo to learn:</p>
      <ul>
        <li>Setting up verified WhatsApp templates with zero approval delays</li>
        <li>Audience segmentation tricks that prevent spam reports</li>
        <li>Real-time campaign automation and CRM lead synchronization</li>
      </ul>
      <div style="text-align: center; margin: 28px 0;">
        <a href="{{appUrl}}/chat?tmpl=Webinar%20Demo%20Booking&name={{name}}&email={{email}}&company={{company}}&group={{group}}" class="btn">Reserve My Free Seat & Chat →</a>
      </div>
    </div>
    <div class="footer">
      Gitakshmi Technologies Private Limited • Helping modern businesses scale.
    </div>
  </div>
</body>
</html>`,
    plainText: "Hi {{name}},\n\nReserve your free seat for our live omnichannel masterclass for {{company}}.\n\nRegister: https://calendly.com/gitakshmi-sales",
  },
  {
    name: "WhatsApp Direct Customer Notice",
    category: "MARKETING",
    channelScope: "WHATSAPP",
    isOmnichannel: false,
    subject: "WhatsApp Direct Customer Outreach",
    previewText: "Fast direct WhatsApp message for customer communication",
    variables: ["name", "company"],
    htmlContent: "<p>Hello {{name}}, we have an important service update regarding your business account at {{company}}.</p>",
    plainText: "Hello {{name}}, we have an important service update for your account at {{company}}. Reply to this message if you have questions.",
    whatsappContent: {
      header: "Direct Notification",
      body: "Hello {{name}}, we have an important service update regarding your business account at {{company}}. Our support team is available 24/7. Reply directly to this message if you need immediate assistance.",
      footer: "Gitakshmi Support Team",
      buttons: [
        { type: "QUICK_REPLY", text: "Contact Support" },
        { type: "QUICK_REPLY", text: "View Details" },
      ],
    },
  },
  {
    name: "Fast Flash Sale 24h Countdown",
    category: "MARKETING",
    channelScope: "WHATSAPP",
    isOmnichannel: false,
    subject: "⚡ 24-Hour Flash Sale Countdown",
    previewText: "Urgent 24-hour promotional broadcast on WhatsApp",
    variables: ["name", "company"],
    htmlContent: "<p>⚡ 24-HOUR FLASH SALE: Hello {{name}}, enjoy 40% OFF today only!</p>",
    plainText: "⚡ 24-HOUR FLASH SALE: Hello {{name}}, enjoy 40% OFF today only for {{company}}!",
    whatsappContent: {
      header: "⚡ 24-HOUR FLASH SALE",
      body: "Hey {{name}}, clock is ticking! ⏳\n\nFor the next 24 hours only, get an incredible *40% OFF* on all messaging credits and enterprise plan upgrades for *{{company}}*.\n\nCode: *FLASH40*\n\nTap below to activate before the timer hits zero!",
      footer: "Gitakshmi Flash Deals",
      buttons: [
        { type: "URL", text: "Grab Flash Deal", url: "https://campaigns.gitakshmi.com/flash" },
        { type: "QUICK_REPLY", text: "Remind Me in 2 Hours" },
      ],
    },
  },
];

/**
 * Seeds prebuilt starter templates for the company if none exist.
 */
async function seedStarterTemplates(companyId, userId) {
  if (!companyId) return;

  const count = await EmailTemplate.countDocuments({ companyId });
  if (count > 0) return;

  // Resolve creator user if not provided
  let creatorId = userId;
  if (!creatorId) {
    const owner = await User.findOne({ companyId, role: { $in: ["COMPANY_OWNER", "COMPANY_ADMIN"] } }).select("_id").lean();
    creatorId = owner?._id;
  }
  if (!creatorId) return;

  const docs = STARTER_TEMPLATES.map((tmpl) => ({
    ...tmpl,
    companyId,
    createdBy: creatorId,
    isPrebuilt: true,
  }));

  await EmailTemplate.insertMany(docs);
}

module.exports = {
  STARTER_TEMPLATES,
  seedStarterTemplates,
};
