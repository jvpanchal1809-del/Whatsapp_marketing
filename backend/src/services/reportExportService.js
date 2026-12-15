const mongoose = require("mongoose");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const Company = require("../models/Company");
const Campaign = require("../models/Campaign");
const CampaignLog = require("../models/CampaignLog");
const BounceEvent = require("../models/BounceEvent");
const Contact = require("../models/Contact");
const Lead = require("../models/Lead");
const AutomationWorkflow = require("../models/AutomationWorkflow");
const ABTest = require("../models/ABTest");
const SenderDomain = require("../models/SenderDomain");
const SenderAccount = require("../models/SenderAccount");
const CampaignEvent = require("../models/CampaignEvent");
const { sanitizeCsvCell } = require("./excelImportService");

const MAX_EXPORT_ROWS = 5000;

const REPORT_CATALOG = {
  campaigns: "Campaign Performance Report",
  contacts: "Contact Engagement Report",
  hyperlinks: "Hyperlink Performance Report",
  deliverability: "Deliverability & Sender Health Report",
  bounces: "Bounce Statistics Report",
  automation: "Automation Workflow Performance Report",
  "ab-tests": "A/B Testing Performance Report",
  "lead-scoring": "Behavioral Lead Scoring Report",
  conversions: "Conversion & Attribution Analytics Report",
};

function parseDateRange(from, to) {
  const range = {};
  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      range.$lte = d;
    }
  }
  return Object.keys(range).length ? range : null;
}

async function generateReportDataset(companyIdRaw, reportType = "campaigns", filters = {}) {
  const reportKey = REPORT_CATALOG[reportType] ? reportType : "campaigns";
  const companyId = new mongoose.Types.ObjectId(companyIdRaw);
  const companyDoc = await Company.findById(companyId).select("name defaultTimezone").lean();
  const orgName = companyDoc?.name || "Gitakshmi Workspace";
  const dateFilter = parseDateRange(filters.from, filters.to);
  const channel = filters.channel && ["email", "whatsapp", "both"].includes(filters.channel) ? filters.channel : null;
  const campaignIdFilter = filters.campaignId && mongoose.isValidObjectId(filters.campaignId)
    ? new mongoose.Types.ObjectId(filters.campaignId)
    : null;
  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const limit = Math.min(MAX_EXPORT_ROWS, Math.max(1, Number.parseInt(filters.limit, 10) || MAX_EXPORT_ROWS));

  const dateRangeLabel = filters.from || filters.to
    ? `${filters.from || "Start"} to ${filters.to || "Today"}`
    : "All Available Dates";

  let columns = [];
  let rows = [];
  let summary = [];
  let totalCount = 0;

  if (reportKey === "campaigns") {
    const match = { companyId };
    if (dateFilter) match.createdAt = dateFilter;
    if (channel) match.channel = channel;
    if (campaignIdFilter) match._id = campaignIdFilter;

    const [docs, total] = await Promise.all([
      Campaign.find(match)
        .select("campaignName channel status folder metrics scheduledAt completedAt createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Campaign.countDocuments(match),
    ]);
    totalCount = total;

    columns = ["Campaign Name", "Channel", "Folder", "Status", "Total Recipients", "Sent", "Failed", "Opens", "Clicks", "Created"];
    let sumSent = 0;
    let sumOpens = 0;
    let sumClicks = 0;
    rows = docs.map((c) => {
      const m = c.metrics || {};
      sumSent += m.successCount || 0;
      sumOpens += m.openCount || 0;
      sumClicks += m.clickCount || 0;
      return [
        c.campaignName,
        c.channel,
        c.folder || "General",
        c.status,
        m.totalRecipients || 0,
        m.successCount || 0,
        m.failedCount || 0,
        m.openCount || 0,
        m.clickCount || 0,
        c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 10) : "",
      ];
    });
    summary = [
      { label: "Total Campaigns Matching", value: total },
      { label: "Total Sent (Page)", value: sumSent },
      { label: "Total Opens (Page)", value: sumOpens },
      { label: "Total Clicks (Page)", value: sumClicks },
    ];
  } else if (reportKey === "contacts") {
    const match = { companyId, deletedAt: null };
    if (dateFilter) match.createdAt = dateFilter;

    totalCount = await Contact.countDocuments(match);
    const cursor = Contact.find(match)
      .select("name email phone consentStatus lifecycleStage leadScore leadCategory lastEngagedAt createdAt")
      .sort({ leadScore: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean()
      .cursor({ batchSize: 1000 });

    columns = ["Name", "Email", "Phone", "Consent", "Lifecycle", "Lead Score", "Category", "Last Engaged"];
    let optedIn = 0;
    for await (const c of cursor) {
      if (c.consentStatus === "OPTED_IN") optedIn++;
      rows.push([
        c.name,
        c.email || "",
        c.phone || "",
        c.consentStatus,
        c.lifecycleStage || "LEAD",
        c.leadScore || 0,
        c.leadCategory || "UNENGAGED",
        c.lastEngagedAt ? new Date(c.lastEngagedAt).toISOString().slice(0, 10) : "Never",
      ]);
    }
    summary = [
      { label: "Total Active Contacts", value: totalCount },
      { label: "Rows Included", value: rows.length },
      { label: "Opted-In (Page)", value: optedIn },
    ];
  } else if (reportKey === "hyperlinks") {
    const match = { companyId, clickCount: { $gt: 0 } };
    if (dateFilter) match.createdAt = dateFilter;
    if (channel) match.channel = channel;

    const agg = await CampaignLog.aggregate([
      { $match: match },
      { $unwind: "$clickedUrls" },
      {
        $group: {
          _id: { url: "$clickedUrls.url", label: "$clickedUrls.label" },
          totalClicks: { $sum: { $ifNull: ["$clickedUrls.clickCount", 1] } },
          uniqueRecipients: { $addToSet: "$recipientEmail" },
          lastClickedAt: { $max: "$clickedUrls.lastClickedAt" },
        },
      },
      { $sort: { totalClicks: -1 } },
      { $limit: limit },
    ]);
    totalCount = agg.length;
    columns = ["URL", "Label", "Unique Recipients", "Total Clicks", "Last Clicked"];
    rows = agg.map((r) => [
      r._id?.url || "",
      r._id?.label || "Link",
      Array.isArray(r.uniqueRecipients) ? r.uniqueRecipients.filter(Boolean).length : 0,
      r.totalClicks || 0,
      r.lastClickedAt ? new Date(r.lastClickedAt).toISOString().slice(0, 10) : "",
    ]);
    summary = [
      { label: "Tracked Hyperlinks", value: rows.length },
      { label: "Total Click Volume", value: rows.reduce((s, r) => s + Number(r[3] || 0), 0) },
    ];
  } else if (reportKey === "deliverability") {
    const [domains, accounts, logStates] = await Promise.all([
      SenderDomain.find({ companyId }).sort({ createdAt: -1 }).lean(),
      SenderAccount.find({ companyId }).lean(),
      CampaignLog.aggregate([
        { $match: { companyId, channel: "email", ...(dateFilter ? { createdAt: dateFilter } : {}) } },
        { $group: { _id: "$deliveryState", count: { $sum: 1 } } },
      ]),
    ]);
    const stateMap = logStates.reduce((acc, s) => {
      acc[s._id || "QUEUED"] = s.count;
      return acc;
    }, {});
    totalCount = domains.length;
    columns = ["Domain", "Status", "Verified", "SPF", "DKIM", "DMARC", "Last Checked"];
    rows = domains.map((d) => [
      d.domain,
      d.status,
      d.verified ? "Yes" : "No",
      d.spfValid ? "Pass" : "Pending/Fail",
      d.dkimValid ? "Pass" : "Pending/Fail",
      d.dmarcValid ? "Pass" : "Pending/Fail",
      d.lastCheckedAt ? new Date(d.lastCheckedAt).toISOString().slice(0, 10) : "Never",
    ]);
    summary = [
      { label: "Sender Domains", value: domains.length },
      { label: "Sender Accounts", value: accounts.length },
      { label: "SMTP Accepted Emails", value: (stateMap.SMTP_ACCEPTED || 0) + (stateMap.CONFIRMED_DELIVERED || 0) },
      { label: "Bounced Emails", value: stateMap.BOUNCED || 0 },
    ];
  } else if (reportKey === "bounces") {
    const match = { companyId };
    if (dateFilter) match.occurredAt = dateFilter;

    const [docs, total] = await Promise.all([
      BounceEvent.find(match).sort({ occurredAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      BounceEvent.countDocuments(match),
    ]);
    totalCount = total;
    columns = ["Occurred", "Email", "Bounce Type", "Source", "Diagnostic Code"];
    rows = docs.map((b) => [
      b.occurredAt ? new Date(b.occurredAt).toISOString().slice(0, 19).replace("T", " ") : "",
      b.email || "",
      b.bounceType || "SOFT",
      b.source || "",
      b.diagnosticCode || "",
    ]);
    const hardCount = docs.filter((b) => b.bounceType === "HARD").length;
    summary = [
      { label: "Total Bounce Events", value: total },
      { label: "Hard Bounces (Page)", value: hardCount },
      { label: "Soft / Transient (Page)", value: docs.length - hardCount },
    ];
  } else if (reportKey === "automation") {
    const match = { companyId };
    if (dateFilter) match.createdAt = dateFilter;
    const wfs = await AutomationWorkflow.find(match).sort({ updatedAt: -1 }).limit(limit).lean();
    totalCount = wfs.length;
    columns = ["Workflow Name", "Trigger", "Status", "Version", "Enrolled", "Completed", "Nodes"];
    rows = wfs.map((w) => [
      w.name,
      w.trigger?.type || "MANUAL",
      w.status,
      `v${w.version || 1}`,
      w.enrolledCount || 0,
      w.completedCount || 0,
      Array.isArray(w.nodes) ? w.nodes.length : 0,
    ]);
    summary = [
      { label: "Total Workflows", value: wfs.length },
      { label: "Published Workflows", value: wfs.filter((w) => w.status === "PUBLISHED").length },
      { label: "Total Enrolled", value: wfs.reduce((s, w) => s + (w.enrolledCount || 0), 0) },
      { label: "Total Completed", value: wfs.reduce((s, w) => s + (w.completedCount || 0), 0) },
    ];
  } else if (reportKey === "ab-tests") {
    const match = { companyId };
    if (dateFilter) match.createdAt = dateFilter;
    const tests = await ABTest.find(match).sort({ createdAt: -1 }).limit(limit).lean();
    totalCount = tests.length;
    columns = ["Test Name", "Variable", "Metric", "Status", "Winner", "Confidence %", "A Clicks", "B Clicks"];
    rows = tests.map((t) => [
      t.name,
      t.testVariable,
      t.winnerMetric,
      t.status,
      t.winner || "PENDING",
      t.statisticalConfidencePct || 0,
      t.variantA?.uniqueClicks || 0,
      t.variantB?.uniqueClicks || 0,
    ]);
    summary = [
      { label: "Total A/B Tests", value: tests.length },
      { label: "Completed / Winner Selected", value: tests.filter((t) => ["COMPLETED", "WINNER_SELECTED"].includes(t.status)).length },
    ];
  } else if (reportKey === "lead-scoring") {
    const match = { companyId, deletedAt: null };
    const [docs, catAgg] = await Promise.all([
      Contact.find(match).select("name email leadScore leadCategory lifecycleStage lastEngagedAt").sort({ leadScore: -1 }).limit(limit).lean(),
      Contact.aggregate([
        { $match: match },
        { $group: { _id: "$leadCategory", count: { $sum: 1 } } },
      ]),
    ]);
    totalCount = docs.length;
    columns = ["Contact Name", "Email", "Lead Score", "Category", "Lifecycle Stage", "Last Engaged"];
    rows = docs.map((c) => [
      c.name,
      c.email || "",
      c.leadScore || 0,
      c.leadCategory || "UNENGAGED",
      c.lifecycleStage || "LEAD",
      c.lastEngagedAt ? new Date(c.lastEngagedAt).toISOString().slice(0, 10) : "Never",
    ]);
    const hotCount = catAgg.filter((x) => ["HOT", "HIGH_INTENT"].includes(x._id)).reduce((s, x) => s + x.count, 0);
    summary = [
      { label: "Contacts Scored", value: docs.length },
      { label: "Hot / High-Intent Leads", value: hotCount },
    ];
  } else if (reportKey === "conversions") {
    const evMatch = { companyId, eventType: "CONVERSION" };
    if (dateFilter) evMatch.occurredAt = dateFilter;
    const [events, totalLeads] = await Promise.all([
      CampaignEvent.find(evMatch).sort({ occurredAt: -1 }).limit(limit).lean(),
      Lead.countDocuments({ companyId, archivedAt: null, ...(dateFilter ? { createdAt: dateFilter } : {}) }),
    ]);
    totalCount = events.length;
    columns = ["Occurred", "Label", "Source", "UTM Campaign", "Conversion Value", "Device"];
    rows = events.map((ev) => [
      ev.occurredAt ? new Date(ev.occurredAt).toISOString().slice(0, 19).replace("T", " ") : "",
      ev.label || "Conversion",
      ev.source || "",
      ev.utmCampaign || "",
      ev.conversionValue || 0,
      ev.device || "Desktop",
    ]);
    summary = [
      { label: "Conversion Events", value: events.length },
      { label: "Total Revenue Value", value: events.reduce((s, e) => s + Number(e.conversionValue || 0), 0) },
      { label: "CRM Leads Captured", value: totalLeads },
    ];
  }

  return {
    reportKey,
    reportTitle: REPORT_CATALOG[reportKey],
    organizationName: orgName,
    dateRangeLabel,
    channelFilter: channel || "All Channels",
    generatedAt: new Date().toISOString(),
    totalCount,
    summary,
    columns,
    rows,
  };
}

function buildReportCsv(dataset) {
  const lines = [];
  lines.push([dataset.reportTitle, dataset.organizationName, `Range: ${dataset.dateRangeLabel}`, `Generated: ${dataset.generatedAt}`].map(sanitizeCsvCell).join(","));
  lines.push(dataset.columns.map(sanitizeCsvCell).join(","));
  for (const r of dataset.rows) {
    lines.push(r.map(sanitizeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

async function buildReportXlsxBuffer(dataset) {
  const wb = new ExcelJS.Workbook();
  wb.creator = dataset.organizationName;
  wb.created = new Date();

  const summarySheet = wb.addWorksheet("Summary");
  summarySheet.columns = [
    { header: "Metric / Metadata", key: "k", width: 32 },
    { header: "Value", key: "v", width: 42 },
  ];
  summarySheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  summarySheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
  summarySheet.addRow({ k: "Organization", v: dataset.organizationName });
  summarySheet.addRow({ k: "Report Title", v: dataset.reportTitle });
  summarySheet.addRow({ k: "Selected Date Range", v: dataset.dateRangeLabel });
  summarySheet.addRow({ k: "Channel Filter", v: dataset.channelFilter });
  summarySheet.addRow({ k: "Generated At (UTC)", v: dataset.generatedAt });
  summarySheet.addRow({ k: "", v: "" });
  for (const item of dataset.summary || []) {
    summarySheet.addRow({ k: item.label, v: item.value });
  }

  const dataSheet = wb.addWorksheet("Detailed Report", { views: [{ state: "frozen", ySplit: 4 }] });
  dataSheet.addRow([`${dataset.organizationName} — ${dataset.reportTitle}`]).font = { bold: true, size: 13 };
  dataSheet.addRow([`Date Range: ${dataset.dateRangeLabel} | Channel: ${dataset.channelFilter} | Generated: ${dataset.generatedAt}`]).font = { size: 10, color: { argb: "FF475569" } };
  dataSheet.addRow([]);

  const headerRow = dataSheet.addRow(dataset.columns);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D9F6E" } };

  for (const r of dataset.rows) {
    dataSheet.addRow(r);
  }

  dataset.columns.forEach((col, i) => {
    const colObj = dataSheet.getColumn(i + 1);
    colObj.width = Math.min(42, Math.max(14, String(col || "").length + 6));
  });

  return wb.xlsx.writeBuffer();
}

async function buildReportPdfBuffer(dataset) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: "A4", layout: dataset.columns.length > 6 ? "landscape" : "portrait" });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Header banner
    doc.fillColor("#0f172a").fontSize(16).font("Helvetica-Bold").text(dataset.reportTitle);
    doc.moveDown(0.25);
    doc.fillColor("#475569").fontSize(9.5).font("Helvetica")
      .text(`Organization: ${dataset.organizationName}  |  Date Range: ${dataset.dateRangeLabel}  |  Channel: ${dataset.channelFilter}`);
    doc.text(`Generated: ${dataset.generatedAt}  |  Total Matching Records: ${dataset.totalCount}`);
    doc.moveDown(0.8);

    // Summary metrics row
    if (Array.isArray(dataset.summary) && dataset.summary.length) {
      doc.fillColor("#0d9f6e").fontSize(10.5).font("Helvetica-Bold").text("Summary Metrics");
      doc.moveDown(0.25);
      doc.fillColor("#1e293b").fontSize(9.5).font("Helvetica");
      const summaryText = dataset.summary.map((s) => `${s.label}: ${s.value}`).join("   •   ");
      doc.text(summaryText);
      doc.moveDown(0.8);
    }

    // Table rendering with automatic pagination
    const cols = dataset.columns || [];
    const colCount = Math.max(1, cols.length);
    const colWidth = pageWidth / colCount;
    const startX = doc.page.margins.left;

    const drawTableHeader = () => {
      const y = doc.y;
      doc.save();
      doc.rect(startX, y, pageWidth, 20).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8.5);
      cols.forEach((col, i) => {
        doc.text(String(col || "").slice(0, 22), startX + i * colWidth + 4, y + 6, { width: colWidth - 8, ellipsis: true, lineBreak: false });
      });
      doc.restore();
      doc.y = y + 22;
    };

    drawTableHeader();
    doc.font("Helvetica").fontSize(8).fillColor("#1e293b");

    const maxPdfRows = Math.min(dataset.rows.length, 1500);
    for (let rIdx = 0; rIdx < maxPdfRows; rIdx++) {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 24) {
        doc.addPage();
        drawTableHeader();
        doc.font("Helvetica").fontSize(8).fillColor("#1e293b");
      }
      const rowY = doc.y;
      if (rIdx % 2 === 1) {
        doc.save();
        doc.rect(startX, rowY, pageWidth, 16).fill("#f8fafc");
        doc.restore();
      }
      const row = dataset.rows[rIdx];
      cols.forEach((_, cIdx) => {
        const cellText = row[cIdx] !== undefined && row[cIdx] !== null ? String(row[cIdx]) : "";
        doc.fillColor("#1e293b").text(cellText.slice(0, 32), startX + cIdx * colWidth + 4, rowY + 4, {
          width: colWidth - 8,
          ellipsis: true,
          lineBreak: false,
        });
      });
      doc.y = rowY + 16;
    }

    if (dataset.rows.length > maxPdfRows) {
      doc.moveDown(0.5);
      doc.fillColor("#64748b").fontSize(8.5).text(`Showing first ${maxPdfRows} rows in PDF. Export Excel (.xlsx) or CSV for full row set.`);
    }

    doc.end();
  });
}

module.exports = {
  REPORT_CATALOG,
  MAX_EXPORT_ROWS,
  generateReportDataset,
  buildReportCsv,
  buildReportXlsxBuffer,
  buildReportPdfBuffer,
};
