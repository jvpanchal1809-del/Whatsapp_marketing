/**
 * Idempotent Enterprise Migration Script (Phase 16)
 * Usage:
 *   node scripts/migrateEnterprise.js --dry-run
 *   node scripts/migrateEnterprise.js
 */
const dotenv = require("dotenv");
const path = require("path");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const Contact = require("../src/models/Contact");
const Campaign = require("../src/models/Campaign");
const EmailTemplate = require("../src/models/EmailTemplate");
const SuppressionList = require("../src/models/SuppressionList");

async function runMigration({ dryRun = true } = {}) {
  await mongoose.connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/whatsapp_business");
  try {
    const [campaignsNeedingVer, templatesNeedingVer, optedOutContacts] = await Promise.all([
      Campaign.countDocuments({ currentVersion: { $exists: false } }),
      EmailTemplate.countDocuments({ currentVersion: { $exists: false } }),
      Contact.find({ consentStatus: "OPTED_OUT", deletedAt: null }).select("companyId email phone").lean(),
    ]);

    let suppressionMissing = 0;
    for (const c of optedOutContacts) {
      const q = c.email ? { companyId: c.companyId, email: c.email.toLowerCase() } : (c.phone ? { companyId: c.companyId, phone: c.phone } : null);
      if (!q) continue;
      const exists = await SuppressionList.findOne(q).select("_id").lean();
      if (!exists) {
        suppressionMissing += 1;
        if (!dryRun) {
          await SuppressionList.create({
            companyId: c.companyId,
            ...(c.email ? { email: c.email.toLowerCase() } : {}),
            ...(c.phone ? { phone: c.phone } : {}),
            reason: "CONSENT_REVOKED",
            source: "migration_backfill",
          }).catch(() => {});
        }
      }
    }

    if (!dryRun) {
      if (campaignsNeedingVer > 0) {
        await Campaign.updateMany({ currentVersion: { $exists: false } }, { $set: { currentVersion: 1, folder: "General" } });
      }
      if (templatesNeedingVer > 0) {
        await EmailTemplate.updateMany({ currentVersion: { $exists: false } }, { $set: { currentVersion: 1, folder: "General" } });
      }
    }

    return {
      dryRun,
      campaignsNeedingVersionBackfill: campaignsNeedingVer,
      templatesNeedingVersionBackfill: templatesNeedingVer,
      optedOutSuppressionBackfill: suppressionMissing,
    };
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run");
  runMigration({ dryRun })
    .then((summary) => {
      console.log("[ENTERPRISE MIGRATION SUMMARY]", JSON.stringify(summary, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error("[MIGRATION ERROR]", err.message);
      process.exit(1);
    });
}

module.exports = { runMigration };
