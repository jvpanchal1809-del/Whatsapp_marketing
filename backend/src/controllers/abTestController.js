const ABTest = require("../models/ABTest");
const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignLog = require("../models/CampaignLog");
const ReplyThread = require("../models/ReplyThread");
const Company = require("../models/Company");
const { resolveAudience } = require("../services/audienceService");
const { computeAbTestConfidence, splitAbAudience } = require("../services/abTestService");
const { resolveEffectiveCampaignPolicy } = require("../services/sendingPolicyService");
const { AppError, getPublicBaseUrl } = require("../utils/helpers");

async function launchAbTestExecution(testDoc, userId, baseUrl) {
  const allRecipients = await resolveAudience(testDoc.companyId, testDoc.audienceFilter || {}, "email");
  if (allRecipients.length < 2) {
    throw new AppError(400, "At least 2 eligible recipients are required to launch an A/B test.");
  }
  const { groupA, groupB, holdout } = splitAbAudience(
    allRecipients,
    testDoc.samplePct,
    testDoc.variantARatioPct || 50
  );

  const companyDoc = await Company.findById(testDoc.companyId).select("defaultTimezone sendingPolicies").lean();
  const policyRes = resolveEffectiveCampaignPolicy(companyDoc || {}, {});
  const eff = policyRes.effective;

  const createVariantCampaign = async (vKey, recipients, variantCfg) => {
    if (!recipients.length) return null;
    const camp = await Campaign.create({
      campaignName: `${testDoc.name} [${vKey}]`.slice(0, 140),
      companyId: testDoc.companyId,
      createdBy: userId,
      channel: "email",
      quietHours: eff.quietHours,
      frequencyCap: { maxPerDay: eff.maxEmailsPerContactPerDay },
      timezoneConfig: eff.timezoneConfig,
      publicBaseUrl: baseUrl || "",
      audienceFilter: { source: "MANUAL", manualList: recipients },
      emailConfig: {
        subject: variantCfg.subject,
        previewText: variantCfg.previewText || "",
        htmlMessage: variantCfg.htmlMessage || "<p>Hello {{name}}</p>",
        fromName: variantCfg.fromName || "",
      },
      metrics: { totalRecipients: recipients.length },
      status: "PENDING",
    });
    await CampaignBatch.create({
      campaignId: camp._id,
      companyId: testDoc.companyId,
      batchNumber: 1,
      runKey: "r1",
      recipients,
      status: "PENDING",
    });
    return camp._id;
  };

  testDoc.variantA.campaignId = await createVariantCampaign("A", groupA, testDoc.variantA);
  testDoc.variantB.campaignId = await createVariantCampaign("B", groupB, testDoc.variantB);
  testDoc.variantA.sentCount = groupA.length;
  testDoc.variantB.sentCount = groupB.length;
  testDoc.holdoutCount = holdout.length;
  testDoc.status = "RUNNING";
  testDoc.launchedAt = new Date();
  await testDoc.save();
  return testDoc;
}

async function listAbTests(req, res) {
  const tests = await ABTest.find({ companyId: req.companyId }).sort({ updatedAt: -1 }).lean();
  return res.json({ success: true, data: { tests } });
}

async function getAbTestById(req, res) {
  const test = await ABTest.findOne({ _id: req.params.id, companyId: req.companyId }).lean();
  if (!test) throw new AppError(404, "A/B Test not found.");
  const getWins = (v) => {
    if (test.winnerMetric === "CONVERSIONS") return v.conversions || 0;
    if (test.winnerMetric === "OPEN_RATE") return v.uniqueOpens || 0;
    if (test.winnerMetric === "REPLY_RATE") return v.replies || 0;
    return v.uniqueClicks || 0;
  };
  const evaluation = computeAbTestConfidence({
    sentA: test.variantA?.sentCount || 0,
    winsA: getWins(test.variantA || {}),
    sentB: test.variantB?.sentCount || 0,
    winsB: getWins(test.variantB || {}),
    thresholdPct: test.confidenceThresholdPct || 90,
  });
  return res.json({ success: true, data: { test, evaluation } });
}

async function createAbTest(req, res) {
  const {
    name,
    description = "",
    objective = "",
    sourceCampaignId = null,
    testVariable = "SUBJECT",
    samplePct = 20,
    variantARatioPct = 50,
    winnerMetric = "UNIQUE_CLICKS",
    testDurationHours = 24,
    confidenceThresholdPct = 90,
    autoRollout = true,
    fallbackPolicy = "MANUAL_REVIEW",
    audienceFilter = {},
    variantA = {},
    variantB = {},
    launchNow = false,
  } = req.body || {};
  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new AppError(400, "A/B Test name is required.");
  }
  if (!variantA.subject || !variantB.subject) {
    throw new AppError(400, "Both Variant A and Variant B require a subject line.");
  }
  const ratioA = Math.max(10, Math.min(90, Number(variantARatioPct || 50)));
  const testDoc = await ABTest.create({
    companyId: req.companyId,
    createdBy: req.user._id,
    name: name.trim().slice(0, 140),
    description: String(description || "").slice(0, 600),
    objective: String(objective || "").slice(0, 200),
    sourceCampaignId: sourceCampaignId || null,
    testVariable,
    samplePct: Math.max(10, Math.min(100, Number(samplePct || 20))),
    variantARatioPct: ratioA,
    variantBRatioPct: 100 - ratioA,
    winnerMetric,
    testDurationHours: Math.max(1, Math.min(336, Number(testDurationHours || 24))),
    confidenceThresholdPct: Math.max(80, Math.min(99, Number(confidenceThresholdPct || 90))),
    autoRollout: Boolean(autoRollout),
    fallbackPolicy: fallbackPolicy === "KEEP_PAUSED" ? "KEEP_PAUSED" : "MANUAL_REVIEW",
    audienceFilter,
    variantA: { label: "Variant A", ...variantA },
    variantB: { label: "Variant B", ...variantB },
    status: "DRAFT",
  });

  if (launchNow) {
    await launchAbTestExecution(testDoc, req.user._id, getPublicBaseUrl(req));
  }

  return res.status(201).json({ success: true, data: { test: testDoc } });
}

async function launchAbTest(req, res) {
  const testDoc = await ABTest.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!testDoc) throw new AppError(404, "A/B Test not found.");
  if (testDoc.status !== "DRAFT" || testDoc.variantA?.campaignId || testDoc.variantB?.campaignId) {
    throw new AppError(400, "Only DRAFT experiments that have not yet dispatched can be launched.");
  }
  await launchAbTestExecution(testDoc, req.user._id, getPublicBaseUrl(req));
  return res.json({ success: true, data: { test: testDoc } });
}

async function evaluateAbTest(req, res) {
  const testDoc = await ABTest.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!testDoc) throw new AppError(404, "A/B Test not found.");

  const refreshStats = async (variant) => {
    if (!variant?.campaignId) return variant;
    const [logs, replyCount] = await Promise.all([
      CampaignLog.find({ campaignId: variant.campaignId }).select("status openCount clickCount").lean(),
      ReplyThread.countDocuments({ companyId: testDoc.companyId, campaignId: variant.campaignId }),
    ]);
    variant.sentCount = Math.max(variant.sentCount || 0, logs.filter((l) => ["SENT", "OPENED", "CLICKED"].includes(l.status)).length);
    variant.uniqueOpens = logs.filter((l) => (l.openCount || 0) > 0).length;
    variant.uniqueClicks = logs.filter((l) => (l.clickCount || 0) > 0).length;
    variant.replies = replyCount;
    return variant;
  };

  await refreshStats(testDoc.variantA);
  await refreshStats(testDoc.variantB);

  const metricWins = (v) => {
    if (testDoc.winnerMetric === "CONVERSIONS") return v.conversions || 0;
    if (testDoc.winnerMetric === "OPEN_RATE") return v.uniqueOpens || 0;
    if (testDoc.winnerMetric === "REPLY_RATE") return v.replies || 0;
    return v.uniqueClicks || 0;
  };

  const evalRes = computeAbTestConfidence({
    sentA: testDoc.variantA.sentCount,
    winsA: metricWins(testDoc.variantA),
    sentB: testDoc.variantB.sentCount,
    winsB: metricWins(testDoc.variantB),
    thresholdPct: testDoc.confidenceThresholdPct || 90,
  });

  testDoc.statisticalConfidencePct = evalRes.confidencePct;
  testDoc.evaluatedAt = new Date();
  if (evalRes.winnerSuggestion === "A" || evalRes.winnerSuggestion === "B") {
    testDoc.winner = evalRes.winnerSuggestion;
    testDoc.status = "WINNER_SELECTED";
    if (testDoc.autoRollout && !testDoc.winnerCampaignId && testDoc.holdoutCount > 0) {
      await launchWinnerRolloutInternal(testDoc, req.user?._id || testDoc.createdBy, getPublicBaseUrl(req)).catch(() => {});
    }
  } else {
    testDoc.winner = "INCONCLUSIVE";
    testDoc.status = "INCONCLUSIVE";
  }
  await testDoc.save();

  return res.json({ success: true, data: { test: testDoc, evaluation: evalRes } });
}

async function launchWinnerRolloutInternal(testDoc, userId, baseUrl) {
  if (!["A", "B"].includes(testDoc.winner) || testDoc.winnerCampaignId) return null;
  const allRecipients = await resolveAudience(testDoc.companyId, testDoc.audienceFilter || {}, "email");
  const testedEmails = new Set();
  const prevLogs = await CampaignLog.find({
    campaignId: { $in: [testDoc.variantA?.campaignId, testDoc.variantB?.campaignId].filter(Boolean) },
  }).select("recipientEmail").lean();
  for (const l of prevLogs) {
    if (l.recipientEmail) testedEmails.add(String(l.recipientEmail).toLowerCase());
  }
  const remaining = allRecipients.filter((r) => r.email && !testedEmails.has(String(r.email).toLowerCase()));
  if (!remaining.length) return null;

  const winningVariant = testDoc.winner === "A" ? testDoc.variantA : testDoc.variantB;
  const winnerCamp = await Campaign.create({
    campaignName: `${testDoc.name} [Winner ${testDoc.winner} Rollout]`.slice(0, 140),
    companyId: testDoc.companyId,
    createdBy: userId,
    channel: "email",
    publicBaseUrl: baseUrl || "",
    audienceFilter: { source: "MANUAL", manualList: remaining },
    emailConfig: {
      subject: winningVariant.subject,
      previewText: winningVariant.previewText || "",
      htmlMessage: winningVariant.htmlMessage || "<p>Hello {{name}}</p>",
      fromName: winningVariant.fromName || "",
    },
    metrics: { totalRecipients: remaining.length },
    status: "PENDING",
  });
  await CampaignBatch.create({
    campaignId: winnerCamp._id,
    companyId: testDoc.companyId,
    batchNumber: 1,
    runKey: "r1",
    recipients: remaining,
    status: "PENDING",
  });

  testDoc.winnerCampaignId = winnerCamp._id;
  testDoc.status = "COMPLETED";
  return winnerCamp;
}

async function rolloutAbWinner(req, res) {
  const testDoc = await ABTest.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!testDoc) throw new AppError(404, "A/B Test not found.");
  if (!["A", "B"].includes(testDoc.winner)) throw new AppError(400, "Select or evaluate a winner first.");
  const camp = await launchWinnerRolloutInternal(testDoc, req.user._id, getPublicBaseUrl(req));
  await testDoc.save();
  return res.json({ success: true, data: { test: testDoc, winnerCampaign: camp } });
}

async function selectAbWinnerManually(req, res) {
  const testDoc = await ABTest.findOne({ _id: req.params.id, companyId: req.companyId });
  if (!testDoc) throw new AppError(404, "A/B Test not found.");
  const winner = String(req.body?.winner || "").toUpperCase();
  if (!["A", "B"].includes(winner)) throw new AppError(400, "Winner must be 'A' or 'B'.");

  testDoc.winner = winner;
  testDoc.status = "WINNER_SELECTED";
  testDoc.evaluatedAt = new Date();
  await testDoc.save();
  return res.json({ success: true, data: { test: testDoc } });
}

async function deleteAbTest(req, res) {
  await ABTest.deleteOne({ _id: req.params.id, companyId: req.companyId });
  return res.json({ success: true, data: { deleted: true } });
}

module.exports = {
  listAbTests,
  getAbTestById,
  createAbTest,
  launchAbTest,
  evaluateAbTest,
  selectAbWinnerManually,
  rolloutAbWinner,
  deleteAbTest,
};
