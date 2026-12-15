const Campaign = require("../models/Campaign");
const CampaignBatch = require("../models/CampaignBatch");
const CampaignLog = require("../models/CampaignLog");
const CampaignEvent = require("../models/CampaignEvent");
const Contact = require("../models/Contact");
const Company = require("../models/Company");
const ReplyThread = require("../models/ReplyThread");
const FormSubmission = require("../models/FormSubmission");
const { isRecipientSuppressed } = require("./suppressionService");
const { resolveEffectiveCampaignPolicy } = require("./sendingPolicyService");
const { createBatchesForCampaign, recordCampaignVersion } = require("./campaignBatchBuilder");

const VALID_COHORTS = new Set([
  "UNOPENED",
  "OPENED_NO_CLICK",
  "CLICKED_NO_REPLY",
  "BOUNCED_FALLBACK_WA",
  "ALL_NON_RESPONDERS",
]);

function buildDefault4LayerPreset(parentCampaign = {}) {
  const baseSubj = parentCampaign?.emailConfig?.subject || parentCampaign?.campaignName || "Quick Update";
  return [
    {
      stepIndex: 1,
      name: "Layer 1: Non-Openers Fresh Subject Resend",
      conditionCohort: "UNOPENED",
      evaluateAcrossAllPriorWaves: true,
      delayAnchor: "PARENT_COMPLETED",
      delayHours: 48,
      minGapHoursFromLastTouch: 24,
      channel: "email",
      subject: `Re: ${baseSubj}`.slice(0, 140),
      preheader: "Just making sure this didn't get buried in your inbox.",
      htmlMessage: parentCampaign?.emailConfig?.htmlMessage || "<p>Hi {{name}}, following up in case you missed our previous note.</p>",
      stopOnReply: true,
      stopOnConversion: true,
      status: "SCHEDULED",
    },
    {
      stepIndex: 2,
      name: "Layer 2: Opened (No Click) Case Study Nudge",
      conditionCohort: "OPENED_NO_CLICK",
      evaluateAcrossAllPriorWaves: true,
      delayAnchor: "PREVIOUS_STEP_COMPLETED",
      delayHours: 72,
      minGapHoursFromLastTouch: 24,
      channel: "email",
      subject: `Quick walkthrough for {{company}} — ${baseSubj}`.slice(0, 140),
      preheader: "See real customer benchmarks & ROI numbers.",
      htmlMessage: "<p>Hi {{name}}, noticed you checked our note earlier. Would a 15-minute live walkthrough help your team?</p>",
      stopOnReply: true,
      stopOnConversion: true,
      status: "SCHEDULED",
    },
    {
      stepIndex: 3,
      name: "Layer 3: High-Intent Clickers WhatsApp Outreach",
      conditionCohort: "CLICKED_NO_REPLY",
      evaluateAcrossAllPriorWaves: true,
      delayAnchor: "PREVIOUS_STEP_COMPLETED",
      delayHours: 96,
      minGapHoursFromLastTouch: 24,
      channel: "whatsapp",
      whatsappTemplateName: parentCampaign?.whatsappConfig?.templateName || "",
      htmlMessage: "Hi {{name}}, thanks for reviewing our solution details! Reply here if you'd like us to share pricing or book a quick call.",
      stopOnReply: true,
      stopOnConversion: true,
      status: "SCHEDULED",
    },
    {
      stepIndex: 4,
      name: "Layer 4: Bounced Email → WhatsApp Channel Recovery",
      conditionCohort: "BOUNCED_FALLBACK_WA",
      evaluateAcrossAllPriorWaves: true,
      delayAnchor: "PREVIOUS_STEP_COMPLETED",
      delayHours: 120,
      minGapHoursFromLastTouch: 24,
      channel: "whatsapp",
      whatsappTemplateName: parentCampaign?.whatsappConfig?.templateName || "",
      htmlMessage: "Hi {{name}}, we tried reaching your inbox with an important update. Let us know if you'd prefer details here on WhatsApp.",
      stopOnReply: true,
      stopOnConversion: true,
      status: "SCHEDULED",
    },
  ];
}

function normalizeFollowUpSequence(rawSteps = [], parentCampaign = {}) {
  if (!Array.isArray(rawSteps) || !rawSteps.length) return [];
  const out = [];
  rawSteps.slice(0, 8).forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") return;
    const cohort = VALID_COHORTS.has(String(raw.conditionCohort || "").toUpperCase())
      ? String(raw.conditionCohort).toUpperCase()
      : "UNOPENED";
    const channel = raw.channel === "whatsapp" || cohort === "BOUNCED_FALLBACK_WA" ? "whatsapp" : "email";
    const delayHours = Math.max(0, Math.min(720, Number(raw.delayHours ?? 48) || 0));
    const minGap = Math.max(0, Math.min(720, Number(raw.minGapHoursFromLastTouch ?? 24)));
    const delayAnchor = raw.delayAnchor === "PARENT_COMPLETED" ? "PARENT_COMPLETED" : "PREVIOUS_STEP_COMPLETED";
    const stepIndex = Number(raw.stepIndex) > 0 ? Math.trunc(Number(raw.stepIndex)) : idx + 1;

    out.push({
      stepIndex,
      name: String(raw.name || `Follow-Up Wave ${stepIndex}`).trim().slice(0, 140),
      conditionCohort: cohort,
      evaluateAcrossAllPriorWaves: raw.evaluateAcrossAllPriorWaves !== false,
      delayAnchor: idx === 0 && !raw.delayAnchor ? "PARENT_COMPLETED" : delayAnchor,
      delayHours,
      minGapHoursFromLastTouch: minGap,
      channel,
      subject: String(raw.subject || `Follow-up: ${parentCampaign?.emailConfig?.subject || parentCampaign?.campaignName || ""}`).trim().slice(0, 160),
      preheader: String(raw.preheader || "").trim().slice(0, 200),
      htmlMessage: String(raw.htmlMessage || parentCampaign?.emailConfig?.htmlMessage || "<p>Hi {{name}}, quick follow-up on our previous message.</p>"),
      whatsappTemplateName: String(raw.whatsappTemplateName || "").trim(),
      whatsappTemplateParams: raw.whatsappTemplateParams || {},
      stopOnReply: raw.stopOnReply !== false,
      stopOnConversion: raw.stopOnConversion !== false,
      status: ["SCHEDULED", "PROCESSING", "TRIGGERED", "CANCELLED", "SKIPPED_EMPTY"].includes(raw.status) ? raw.status : "SCHEDULED",
      scheduledTriggerAt: raw.scheduledTriggerAt ? new Date(raw.scheduledTriggerAt) : null,
      childCampaignId: raw.childCampaignId || null,
      skippedBreakdown: raw.skippedBreakdown || { replied: 0, converted: 0, suppressed: 0, cooldownOrCap: 0 },
    });
  });
  return out;
}

/**
 * Collects root campaign plus any already-triggered child wave campaigns for cumulative engagement evaluation.
 */
async function collectCampaignTreeIds(parentCampaign) {
  const ids = [parentCampaign._id];
  for (const s of parentCampaign.followUpSequence || []) {
    if (s.childCampaignId) ids.push(s.childCampaignId);
  }
  const extraChildren = await Campaign.find({
    companyId: parentCampaign.companyId,
    parentCampaignId: parentCampaign._id,
  }).select("_id").lean();
  for (const c of extraChildren) {
    if (!ids.some((id) => String(id) === String(c._id))) ids.push(c._id);
  }
  return ids;
}

/**
 * Evaluates cumulative cohort membership across parent + prior follow-up waves
 * with strict Reply, Conversion, Suppression, Channel Opt-In, and Cooldown guards.
 */
async function evaluateFollowUpCohort(parentCampaign, stepConfig, refDate = new Date()) {
  const companyId = parentCampaign.companyId;
  const evaluateAllWaves = stepConfig.evaluateAcrossAllPriorWaves !== false;
  const treeIds = evaluateAllWaves
    ? await collectCampaignTreeIds(parentCampaign)
    : [parentCampaign._id];

  const logs = await CampaignLog.find({
    campaignId: { $in: treeIds },
    companyId,
    status: { $ne: "DELETED" },
  })
    .select("recipientId recipientEmail recipientPhone recipientName channel status deliveryState openCount clickCount dispatchedAt createdAt")
    .lean();

  if (!logs.length) {
    return {
      eligibleRecipients: [],
      matchedCount: 0,
      skippedBreakdown: { replied: 0, converted: 0, suppressed: 0, cooldownOrCap: 0 },
    };
  }

  // Build cumulative state per contact / email / phone across campaign tree
  const personMap = new Map();
  for (const l of logs) {
    const emailClean = String(l.recipientEmail || "").trim().toLowerCase();
    const phoneClean = String(l.recipientPhone || "").trim();
    const key = l.recipientId
      ? `id:${String(l.recipientId)}`
      : emailClean
        ? `e:${emailClean}`
        : phoneClean
          ? `p:${phoneClean}`
          : null;
    if (!key) continue;

    let entry = personMap.get(key);
    if (!entry) {
      entry = {
        recipientId: l.recipientId || null,
        name: l.recipientName || "",
        email: emailClean,
        phone: phoneClean,
        deliveredAny: false,
        cumulativeOpens: 0,
        cumulativeClicks: 0,
        hasBouncedOrFailedEmail: false,
        lastTouchedAt: null,
        logIds: [],
      };
      personMap.set(key, entry);
    }

    entry.logIds.push(l._id);
    if (!entry.name && l.recipientName) entry.name = l.recipientName;
    if (!entry.email && emailClean) entry.email = emailClean;
    if (!entry.phone && phoneClean) entry.phone = phoneClean;

    if (["SENT", "OPENED", "CLICKED"].includes(l.status)) {
      entry.deliveredAny = true;
    }
    const opens = Math.max(l.openCount || 0, ["OPENED", "CLICKED"].includes(l.status) ? 1 : 0);
    const clicks = Math.max(l.clickCount || 0, l.status === "CLICKED" ? 1 : 0);
    entry.cumulativeOpens += opens;
    entry.cumulativeClicks += clicks;

    if (l.channel === "email" && (l.status === "FAILED" || ["BOUNCED", "FAILED"].includes(l.deliveryState))) {
      entry.hasBouncedOrFailedEmail = true;
    }

    const touchDt = l.dispatchedAt || l.createdAt;
    if (touchDt && (!entry.lastTouchedAt || new Date(touchDt) > new Date(entry.lastTouchedAt))) {
      entry.lastTouchedAt = new Date(touchDt);
    }
  }

  // Gather Replies & Conversions across campaign tree
  const parentSince = parentCampaign.startedAt || parentCampaign.createdAt || new Date(0);
  const contactIds = [...personMap.values()].map((p) => p.recipientId).filter(Boolean);
  const emailsList = [...personMap.values()].map((p) => p.email).filter(Boolean);

  const [replyThreads, formSubs, convEvents, contactDocs] = await Promise.all([
    ReplyThread.find({
      companyId,
      lastMessageAt: { $gte: parentSince },
      $or: [
        { campaignId: { $in: treeIds } },
        ...(contactIds.length ? [{ contactId: { $in: contactIds } }] : []),
        ...(emailsList.length ? [{ fromEmail: { $in: emailsList } }] : []),
      ],
    }).select("contactId fromEmail isAutoReply").lean(),
    FormSubmission.find({
      companyId,
      $or: [
        { campaignId: { $in: treeIds } },
        ...(contactIds.length ? [{ contactId: { $in: contactIds } }] : []),
      ],
      submittedAt: { $gte: parentSince },
    }).select("contactId").lean(),
    CampaignEvent.find({
      companyId,
      campaignId: { $in: treeIds },
      eventType: "CONVERSION",
    }).select("contactId logId").lean(),
    contactIds.length
      ? Contact.find({ _id: { $in: contactIds }, companyId }).select("name email phone deletedAt consentStatus whatsappValid whatsappCheckStatus groups customFields").lean()
      : [],
  ]);

  const repliedContactIds = new Set(replyThreads.filter((r) => !r.isAutoReply && r.contactId).map((r) => String(r.contactId)));
  const repliedEmails = new Set(replyThreads.filter((r) => !r.isAutoReply && r.fromEmail).map((r) => r.fromEmail.toLowerCase()));
  const convertedContactIds = new Set([
    ...formSubs.map((s) => s.contactId).filter(Boolean).map(String),
    ...convEvents.map((e) => e.contactId).filter(Boolean).map(String),
  ]);
  const contactDocMap = new Map(contactDocs.map((c) => [String(c._id), c]));

  const cohort = stepConfig.conditionCohort || "UNOPENED";
  const targetChannel = stepConfig.channel || (cohort === "BOUNCED_FALLBACK_WA" ? "whatsapp" : "email");
  const minGapMs = Math.max(0, Number(stepConfig.minGapHoursFromLastTouch ?? 24)) * 60 * 60 * 1000;

  const eligibleRecipients = [];
  let matchedCount = 0;
  const skippedBreakdown = { replied: 0, converted: 0, suppressed: 0, cooldownOrCap: 0 };

  for (const person of personMap.values()) {
    const contactDoc = person.recipientId ? contactDocMap.get(String(person.recipientId)) : null;
    if (contactDoc) {
      if (contactDoc.name) person.name = contactDoc.name;
      if (contactDoc.email) person.email = contactDoc.email.toLowerCase();
      if (contactDoc.phone) person.phone = contactDoc.phone;
    }

    // 1. Check Behavioral Cohort Fit
    let cohortMatch = false;
    if (cohort === "UNOPENED") {
      cohortMatch = person.deliveredAny && person.cumulativeOpens === 0 && person.cumulativeClicks === 0;
    } else if (cohort === "OPENED_NO_CLICK") {
      cohortMatch = person.deliveredAny && person.cumulativeOpens > 0 && person.cumulativeClicks === 0;
    } else if (cohort === "CLICKED_NO_REPLY") {
      cohortMatch = person.cumulativeClicks > 0;
    } else if (cohort === "BOUNCED_FALLBACK_WA") {
      cohortMatch = !person.deliveredAny && person.hasBouncedOrFailedEmail;
    } else if (cohort === "ALL_NON_RESPONDERS") {
      cohortMatch = person.deliveredAny;
    }
    if (!cohortMatch) continue;
    matchedCount++;

    // 2. Stop on Reply
    const didReply =
      (person.recipientId && repliedContactIds.has(String(person.recipientId))) ||
      (person.email && repliedEmails.has(person.email));
    if (stepConfig.stopOnReply !== false && didReply) {
      skippedBreakdown.replied++;
      continue;
    }

    // 3. Stop on Conversion / Form Submit
    const didConvert = person.recipientId && convertedContactIds.has(String(person.recipientId));
    if (stepConfig.stopOnConversion !== false && didConvert) {
      skippedBreakdown.converted++;
      continue;
    }

    // 4. Live Contact/Suppression/Channel destination verification
    if (contactDoc && (contactDoc.deletedAt || contactDoc.consentStatus === "OPTED_OUT")) {
      skippedBreakdown.suppressed++;
      continue;
    }
    const supp = await isRecipientSuppressed(companyId, { email: person.email, phone: person.phone });
    if (supp.suppressed) {
      skippedBreakdown.suppressed++;
      continue;
    }
    if (targetChannel === "email" && !person.email) {
      skippedBreakdown.suppressed++;
      continue;
    }
    if (targetChannel === "whatsapp" && (!person.phone || person.phone.replace(/\D/g, "").length < 7)) {
      skippedBreakdown.suppressed++;
      continue;
    }

    // 5. Cooldown guard (minimum gap since last touch in tree)
    if (minGapMs > 0 && person.lastTouchedAt && refDate.getTime() - person.lastTouchedAt.getTime() < minGapMs) {
      skippedBreakdown.cooldownOrCap++;
      continue;
    }

    eligibleRecipients.push({
      recipientId: person.recipientId || null,
      name: person.name || "Customer",
      email: person.email || "",
      phone: person.phone || "",
      groups: contactDoc?.groups || [],
      customFields: contactDoc?.customFields || {},
    });
  }

  return { eligibleRecipients, matchedCount, skippedBreakdown };
}

/**
 * Spawns a child Campaign & batches for a specific Follow-Up Wave atomically.
 */
async function spawnFollowUpWave({ parentCampaign, stepConfig, companyDoc = null, actorUserId = null, now = new Date() }) {
  const company = companyDoc || (await Company.findById(parentCampaign.companyId).select("defaultTimezone sendingPolicies").lean()) || {};
  const { eligibleRecipients, skippedBreakdown } = await evaluateFollowUpCohort(parentCampaign, stepConfig, now);

  if (!eligibleRecipients.length) {
    return { spawned: false, skippedEmpty: true, skippedBreakdown, childCampaign: null };
  }

  const targetChannel = stepConfig.channel === "whatsapp" || stepConfig.conditionCohort === "BOUNCED_FALLBACK_WA"
    ? "whatsapp"
    : "email";

  const policyRes = resolveEffectiveCampaignPolicy(company, {
    frequencyCap: parentCampaign.frequencyCap,
    quietHours: parentCampaign.quietHours,
    timezoneConfig: parentCampaign.timezoneConfig,
    requireApproval: parentCampaign.approval?.required,
  });
  const eff = policyRes.effective;

  const isWaDirect = targetChannel === "whatsapp" && !stepConfig.whatsappTemplateName;
  const child = await Campaign.create({
    campaignName: `${parentCampaign.campaignName} • ${stepConfig.name || `Wave ${stepConfig.stepIndex}`}`.slice(0, 140),
    companyId: parentCampaign.companyId,
    createdBy: actorUserId || parentCampaign.createdBy,
    channel: targetChannel,
    objective: parentCampaign.objective || "LEAD_GENERATION",
    folder: parentCampaign.folder || "General",
    tags: [...new Set([...(parentCampaign.tags || []), "follow-up"])],
    parentCampaignId: parentCampaign._id,
    followUpStepIndex: stepConfig.stepIndex,
    followUpCohort: stepConfig.conditionCohort,
    quietHours: eff.quietHours,
    frequencyCap: { maxPerDay: eff.maxEmailsPerContactPerDay },
    timezoneConfig: eff.timezoneConfig,
    approval: {
      required: eff.requireManagerApproval,
      status: eff.requireManagerApproval ? "PENDING" : "NOT_REQUIRED",
    },
    publicBaseUrl: parentCampaign.publicBaseUrl || "",
    audienceFilter: { source: "MANUAL", manualList: eligibleRecipients },
    emailConfig: targetChannel === "email"
      ? {
          subject: stepConfig.subject || `Re: ${parentCampaign.emailConfig?.subject || parentCampaign.campaignName}`,
          previewText: stepConfig.preheader || "",
          htmlMessage: stepConfig.htmlMessage || parentCampaign.emailConfig?.htmlMessage || "",
          plainText: String(stepConfig.htmlMessage || "").replace(/<[^>]+>/g, ""),
          fromName: parentCampaign.emailConfig?.fromName || "",
          fromEmail: parentCampaign.emailConfig?.fromEmail || "",
          replyTo: parentCampaign.emailConfig?.replyTo || "",
        }
      : {},
    whatsappConfig: targetChannel === "whatsapp"
      ? {
          dispatchMode: isWaDirect ? "DIRECT_MESSAGE" : "TEMPLATE",
          templateName: stepConfig.whatsappTemplateName || "",
          customMessage: isWaDirect
            ? String(stepConfig.htmlMessage || parentCampaign.whatsappConfig?.customMessage || "Hi {{name}}, following up on our recent message.").replace(/<[^>]+>/g, "").trim()
            : "",
          language: parentCampaign.whatsappConfig?.language || "en",
          variableMapping: stepConfig.whatsappTemplateParams || {},
        }
      : {},
    metrics: {
      totalRecipients: eligibleRecipients.length,
      processedCount: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 0,
      openCount: 0,
      clickCount: 0,
      progress: 0,
    },
    currentVersion: 1,
    status: eff.requireManagerApproval ? "PENDING_APPROVAL" : "PENDING",
    scheduledAt: now,
  });

  await recordCampaignVersion(child, actorUserId || parentCampaign.createdBy, `Follow-up Wave #${stepConfig.stepIndex} (${stepConfig.conditionCohort})`);
  await createBatchesForCampaign({
    campaign: child,
    recipients: eligibleRecipients,
    batchStatus: eff.requireManagerApproval ? "SCHEDULED" : "PENDING",
    runKey: "r1",
    company,
  });

  return { spawned: true, skippedEmpty: false, skippedBreakdown, childCampaign: child };
}

/**
 * Unlocks SCHEDULED follow-up steps whenever root campaign or previous step campaign finishes.
 */
async function syncFollowUpAnchorsOnCompletion(completedCampaign, now = new Date()) {
  if (!completedCampaign) return;
  const finishTime = completedCampaign.completedAt ? new Date(completedCampaign.completedAt) : now;

  // Case 1: Root campaign completed -> set trigger times for steps anchored on PARENT_COMPLETED or stepIndex 1
  const rootSteps = completedCampaign.followUpSequence || [];
  if (rootSteps.length) {
    let changed = false;
    for (const st of rootSteps) {
      if (st.status !== "SCHEDULED") continue;
      if (st.delayAnchor === "PARENT_COMPLETED" || st.stepIndex === 1) {
        if (!st.scheduledTriggerAt) {
          st.scheduledTriggerAt = new Date(finishTime.getTime() + (Number(st.delayHours || 0) * 3600 * 1000));
          changed = true;
        }
      }
    }
    if (changed) {
      await Campaign.updateOne({ _id: completedCampaign._id }, { $set: { followUpSequence: rootSteps } }).catch(() => {});
    }
  }

  // Case 2: Child follow-up campaign completed -> set trigger time for next step anchored on PREVIOUS_STEP_COMPLETED
  if (completedCampaign.parentCampaignId && completedCampaign.followUpStepIndex > 0) {
    const parent = await Campaign.findById(completedCampaign.parentCampaignId);
    if (!parent || !Array.isArray(parent.followUpSequence)) return;
    let changed = false;
    for (const st of parent.followUpSequence) {
      if (
        st.status === "SCHEDULED" &&
        st.stepIndex > completedCampaign.followUpStepIndex &&
        st.delayAnchor === "PREVIOUS_STEP_COMPLETED" &&
        !st.scheduledTriggerAt
      ) {
        // Schedule the immediate next pending step
        st.scheduledTriggerAt = new Date(finishTime.getTime() + (Number(st.delayHours || 0) * 3600 * 1000));
        changed = true;
        break;
      }
    }
    if (changed) await parent.save().catch(() => {});
  }
}

/**
 * Worker Cron Helper: Atomically claims due follow-up waves & spawns child campaigns.
 */
async function processDueFollowUps(now = new Date()) {
  const parentsWithDueSteps = await Campaign.find({
    status: { $in: ["COMPLETED", "PARTIALLY_COMPLETED"] },
    followUpSequence: {
      $elemMatch: {
        status: "SCHEDULED",
        scheduledTriggerAt: { $ne: null, $lte: now },
      },
    },
  }).lean();

  if (!parentsWithDueSteps.length) return 0;

  const companyIds = [...new Set(parentsWithDueSteps.map((p) => String(p.companyId)).filter(Boolean))];
  const companyDocs = companyIds.length
    ? await Company.find({ _id: { $in: companyIds } }).select("defaultTimezone sendingPolicies").lean()
    : [];
  const companyMap = new Map(companyDocs.map((c) => [String(c._id), c]));

  let triggeredCount = 0;

  for (const parent of parentsWithDueSteps) {
    const dueSteps = (parent.followUpSequence || [])
      .filter((s) => s.status === "SCHEDULED" && s.scheduledTriggerAt && new Date(s.scheduledTriggerAt) <= now)
      .sort((a, b) => a.stepIndex - b.stepIndex);

    for (const step of dueSteps) {
      const claimed = await Campaign.findOneAndUpdate(
        {
          _id: parent._id,
          followUpSequence: {
            $elemMatch: {
              stepIndex: step.stepIndex,
              status: "SCHEDULED",
              scheduledTriggerAt: { $lte: now },
            },
          },
        },
        { $set: { "followUpSequence.$.status": "PROCESSING" } },
        { returnDocument: "after" }
      );
      if (!claimed) continue;

      try {
        const result = await spawnFollowUpWave({
          parentCampaign: claimed,
          stepConfig: step,
          companyDoc: companyMap.get(String(parent.companyId)) || {},
          now,
        });

        await Campaign.updateOne(
          { _id: parent._id, "followUpSequence.stepIndex": step.stepIndex },
          {
            $set: {
              "followUpSequence.$.status": result.skippedEmpty ? "SKIPPED_EMPTY" : "TRIGGERED",
              "followUpSequence.$.childCampaignId": result.childCampaign?._id || null,
              "followUpSequence.$.skippedBreakdown": result.skippedBreakdown,
            },
          }
        );

        // If empty, immediately unlock next step anchored on PREVIOUS_STEP_COMPLETED
        if (result.skippedEmpty) {
          await syncFollowUpAnchorsOnCompletion(
            { parentCampaignId: parent._id, followUpStepIndex: step.stepIndex, completedAt: now },
            now
          );
        } else {
          triggeredCount++;
        }
      } catch (err) {
        if (err?.code === 11000) {
          await Campaign.updateOne(
            { _id: parent._id, "followUpSequence.stepIndex": step.stepIndex },
            { $set: { "followUpSequence.$.status": "TRIGGERED" } }
          ).catch(() => {});
        } else {
          console.error(`[FOLLOW-UP WORKER ERROR] Campaign ${parent._id} Step ${step.stepIndex}:`, err.message);
          await Campaign.updateOne(
            { _id: parent._id, "followUpSequence.stepIndex": step.stepIndex },
            { $set: { "followUpSequence.$.status": "SCHEDULED" } }
          ).catch(() => {});
        }
      }
    }
  }

  return triggeredCount;
}

module.exports = {
  buildDefault4LayerPreset,
  normalizeFollowUpSequence,
  collectCampaignTreeIds,
  evaluateFollowUpCohort,
  spawnFollowUpWave,
  syncFollowUpAnchorsOnCompletion,
  processDueFollowUps,
};
