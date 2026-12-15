const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Company = require("../src/models/Company");
const User = require("../src/models/User");
const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const CampaignBatch = require("../src/models/CampaignBatch");
const AudienceSegment = require("../src/models/AudienceSegment");
const { evaluateSegmentPreview } = require("../src/services/segmentationService");
const { resolveAudience, countAudience } = require("../src/services/audienceService");
const { createBatchesForCampaign } = require("../src/services/campaignBatchBuilder");
const { generateReportDataset } = require("../src/services/reportExportService");

async function runCohort(size, company, owner) {
  const tag = `gap_bench_${size}_${Date.now()}`;
  let seg = null;
  let camp = null;

  const rss0 = process.memoryUsage().rss;
  const cpu0 = process.cpuUsage();

  try {
    // 1. Bounded raw collection insert (2,000 docs/chunk) avoids 50k hydrated Mongoose Document spikes
    const tInsert0 = Date.now();
    const now = new Date();
    for (let offset = 0; offset < size; offset += 2000) {
      const chunk = [];
      const limit = Math.min(2000, size - offset);
      for (let i = 0; i < limit; i++) {
        const idx = offset + i;
        chunk.push({
          companyId: company._id,
          createdBy: owner._id,
          name: `Scale ${size}-${idx}`,
          email: `${tag}_${idx}@bench.invalid`,
          phone: "",
          consentStatus: "OPTED_IN",
          industry: idx % 2 === 0 ? "Manufacturing" : "Retail",
          leadScore: idx % 100,
          tags: [tag],
          timezone: idx % 3 === 0 ? "America/New_York" : "Asia/Kolkata",
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      await Contact.collection.insertMany(chunk, { ordered: false });
    }
    const insertMs = Date.now() - tInsert0;

    // 2. Segment evaluation
    const tSeg0 = Date.now();
    const segDef = {
      logic: "AND",
      groups: [
        {
          logic: "AND",
          conditions: [
            { field: "tags", operator: "equals", value: tag },
            { field: "industry", operator: "equals", value: "Manufacturing" },
          ],
        },
      ],
    };
    const preview = await evaluateSegmentPreview(company._id, segDef, 10);
    const segMs = Date.now() - tSeg0;

    // 3. Segment creation + countAudience + resolveAudience + CampaignBatch preparation
    seg = await AudienceSegment.create({
      companyId: company._id,
      name: `Bench Seg ${tag}`,
      createdBy: owner._id,
      ...segDef,
    });

    const tCount0 = Date.now();
    const fastCount = await countAudience(company._id, { source: "DYNAMIC_SEGMENT", segmentId: seg._id, consentRequired: true }, "email");
    const countMs = Date.now() - tCount0;

    const tResolve0 = Date.now();
    const resolved = await resolveAudience(company._id, { source: "DYNAMIC_SEGMENT", segmentId: seg._id, consentRequired: true }, "email");
    const resolveMs = Date.now() - tResolve0;

    camp = await Campaign.create({
      campaignName: `Bench Campaign ${tag}`,
      companyId: company._id,
      createdBy: owner._id,
      channel: "email",
      status: "DRAFT",
      metrics: { totalRecipients: resolved.length },
    });

    const tPrep0 = Date.now();
    const batchesCreated = await createBatchesForCampaign({
      campaign: camp,
      recipients: resolved,
      batchStatus: "SCHEDULED",
      company,
    });
    const prepMs = Date.now() - tPrep0;

    // 4. Report Aggregation
    const tRep0 = Date.now();
    const agg = await Contact.aggregate([
      { $match: { companyId: company._id, tags: tag } },
      { $group: { _id: "$industry", count: { $sum: 1 }, avgScore: { $avg: "$leadScore" } } },
    ]);
    await generateReportDataset(company._id, "campaigns", { limit: 25 });
    const reportMs = Date.now() - tRep0;

    const rss1 = process.memoryUsage().rss;
    const cpu1 = process.cpuUsage(cpu0);
    return {
      size,
      insertMs,
      segMs,
      segMatched: preview.count,
      countMs,
      fastCount,
      resolveMs,
      resolvedCount: resolved.length,
      prepMs,
      batchesCreated,
      reportMs,
      aggBuckets: agg.length,
      rssDeltaMb: Math.round(((rss1 - rss0) / (1024 * 1024)) * 10) / 10,
      cpuUserMs: Math.round(cpu1.user / 1000),
      cpuSystemMs: Math.round(cpu1.system / 1000),
    };
  } finally {
    await Promise.all([
      Contact.deleteMany({ companyId: company._id, tags: tag }).catch(() => {}),
      seg ? AudienceSegment.deleteOne({ _id: seg._id }).catch(() => {}) : null,
      camp ? CampaignBatch.deleteMany({ campaignId: camp._id }).catch(() => {}) : null,
      camp ? Campaign.deleteOne({ _id: camp._id }).catch(() => {}) : null,
    ]);
  }
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  const company = await Company.findOne().lean();
  const owner = await User.findOne({ companyId: company._id }).lean();

  const res50k = await runCohort(50000, company, owner);
  console.log("[BENCHMARK 50K OPTIMIZED]", JSON.stringify(res50k));

  if (res50k.rssDeltaMb < 600) {
    const res100k = await runCohort(100000, company, owner);
    console.log("[BENCHMARK 100K OPTIMIZED]", JSON.stringify(res100k));
  } else {
    console.log("[BENCHMARK 100K SKIPPED] RSS delta >= 600 MB at 50k");
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
