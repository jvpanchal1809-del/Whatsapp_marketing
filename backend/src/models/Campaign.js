const mongoose = require("mongoose");

const campaignSchema = new mongoose.Schema(
  {
    campaignName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Channel: 'email', 'whatsapp', or 'both'
    channel: {
      type: String,
      enum: ["email", "whatsapp", "both"],
      required: true,
    },

    // Audience selection & filter definition
    audienceFilter: {
      source: {
        type: String,
        enum: ["ALL_CONTACTS", "LEADS", "CONTACT_GROUP", "DYNAMIC_SEGMENT", "SELECTED_CONTACTS", "MANUAL"],
        default: "ALL_CONTACTS",
      },
      segmentId: { type: mongoose.Schema.Types.ObjectId, ref: "AudienceSegment", default: null },
      groupId: { type: String, default: null },
      contactIds: { type: [mongoose.Schema.Types.ObjectId], ref: "Contact", default: [] },
      leadStage: { type: String, default: null }, // e.g. New, Contacted, Qualified, Won, Lost
      consentRequired: { type: Boolean, default: true },
      exclusions: {
        groupIds: { type: [String], default: [] },
        segmentIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
        emails: { type: [String], default: [] },
      },
      manualList: [
        {
          name: { type: String, default: "" },
          email: { type: String, default: "" },
          phone: { type: String, default: "" },
        },
      ],
    },

    // Email channel configuration
    emailConfig: {
      templateId: { type: mongoose.Schema.Types.ObjectId, ref: "EmailTemplate", default: null },
      templateName: { type: String, default: "" },
      subject: { type: String, default: "" },
      previewText: { type: String, default: "" },
      htmlMessage: { type: String, default: "" },
      plainText: { type: String, default: "" },
      designJson: { type: mongoose.Schema.Types.Mixed, default: null },
      fromName: { type: String, default: "" },
      fromEmail: { type: String, default: "" },
      replyTo: { type: String, default: "" },
    },

    // WhatsApp channel configuration
    whatsappConfig: {
      dispatchMode: {
        type: String,
        enum: ["TEMPLATE", "DIRECT_MESSAGE"],
        default: "TEMPLATE",
      },
      templateId: { type: String, default: "" },
      templateName: { type: String, default: "" },
      customMessage: { type: String, default: "" },
      language: { type: String, default: "en" },
      variableMapping: { type: Map, of: String, default: {} },
    },

    // Counters & Performance Metrics
    publicBaseUrl: { type: String, default: "" },
    metrics: {
      totalRecipients: { type: Number, default: 0 },
      processedCount: { type: Number, default: 0 },
      successCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      skippedCount: { type: Number, default: 0 },
      verifiedCount: { type: Number, default: 0 },
      bouncedCount: { type: Number, default: 0 },
      openCount: { type: Number, default: 0 },
      clickCount: { type: Number, default: 0 },
      deletedCount: { type: Number, default: 0 },
      suppressedCount: { type: Number, default: 0 },
      progress: { type: Number, default: 0 }, // 0 to 100 percentage
    },

    runVersion: { type: Number, default: 1 },
    currentVersion: { type: Number, default: 1 },
    dispatchLockAt: { type: Date, default: null },
    scheduleHistory: [
      {
        runNumber: { type: Number, required: true },
        runKey: { type: String, required: true },
        triggerType: {
          type: String,
          enum: [
            "INITIAL_LAUNCH",
            "RESCHEDULE_ALL",
            "RESCHEDULE_NEW_ONLY",
            "NEW_CONTACT_SCHEDULE",
            "NEW_CONTACT_SEND_NOW",
            "NEW_CONTACT_JOIN_SCHEDULE",
            "FOLLOW_UP",
            "RECURRING",
          ],
          default: "INITIAL_LAUNCH",
        },
        runLabel: { type: String, default: "" },
        recipientMode: { type: String, default: "ALL" },
        templateName: { type: String, default: "" },
        subject: { type: String, default: "" },
        recipientCount: { type: Number, default: 0 },
        scheduledFor: { type: Date, default: null },
        executedAt: { type: Date, default: null },
        triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        triggeredByName: { type: String, default: "" },
        notes: { type: String, default: "" },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    objective: { type: String, trim: true, default: "LEAD_GENERATION" },
    folder: { type: String, trim: true, default: "General" },
    tags: { type: [String], default: [] },
    quietHours: {
      enabled: { type: Boolean, default: false },
      startHour: { type: Number, default: 21 },
      endHour: { type: Number, default: 8 },
    },
    frequencyCap: {
      maxPerDay: { type: Number, default: 0 }, // 0 = unlimited
    },
    recurrence: {
      frequency: { type: String, enum: ["NONE", "DAILY", "WEEKLY", "MONTHLY", "CUSTOM"], default: "NONE" },
      intervalDays: { type: Number, default: 1 },
      startDate: { type: Date, default: null },
      endDate: { type: Date, default: null },
      maxOccurrences: { type: Number, default: 0 },
      occurrenceCount: { type: Number, default: 0 },
      nextRunAt: { type: Date, default: null },
      paused: { type: Boolean, default: false },
      cancelledAt: { type: Date, default: null },
      parentCampaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
      occurrenceIndex: { type: Number, default: 1 },
      occurrenceKey: { type: String, default: "" },
      missedPolicy: { type: String, enum: ["SKIP_MISSED"], default: "SKIP_MISSED" },
    },
    timezoneConfig: {
      mode: { type: String, enum: ["CAMPAIGN_TZ", "RECIPIENT_LOCAL"], default: "CAMPAIGN_TZ" },
      campaignTimezone: { type: String, trim: true, default: "Asia/Kolkata" },
      fallbackTimezone: { type: String, trim: true, default: "Asia/Kolkata" },
      sendAtLocalTime: { type: String, trim: true, default: "" },
    },
    approval: {
      required: { type: Boolean, default: false },
      status: { type: String, enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"], default: "NOT_REQUIRED" },
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      approvedAt: { type: Date, default: null },
      notes: { type: String, default: "" },
    },

    // Behavioral Multi-Layer Follow-Up System
    parentCampaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null, index: true },
    followUpStepIndex: { type: Number, default: 0 },
    followUpCohort: { type: String, default: "" },
    followUpSequence: [
      {
        stepIndex: { type: Number, required: true },
        name: { type: String, default: "Follow-Up Wave", maxlength: 140 },
        conditionCohort: {
          type: String,
          enum: ["UNOPENED", "OPENED_NO_CLICK", "CLICKED_NO_REPLY", "BOUNCED_FALLBACK_WA", "ALL_NON_RESPONDERS"],
          default: "UNOPENED",
        },
        evaluateAcrossAllPriorWaves: { type: Boolean, default: true },
        delayAnchor: {
          type: String,
          enum: ["PARENT_COMPLETED", "PREVIOUS_STEP_COMPLETED"],
          default: "PREVIOUS_STEP_COMPLETED",
        },
        delayHours: { type: Number, default: 48, min: 0, max: 720 },
        minGapHoursFromLastTouch: { type: Number, default: 24, min: 0, max: 720 },
        channel: { type: String, enum: ["email", "whatsapp"], default: "email" },
        subject: { type: String, default: "" },
        preheader: { type: String, default: "" },
        htmlMessage: { type: String, default: "" },
        whatsappTemplateName: { type: String, default: "" },
        whatsappTemplateParams: { type: Map, of: String, default: {} },
        stopOnReply: { type: Boolean, default: true },
        stopOnConversion: { type: Boolean, default: true },
        status: {
          type: String,
          enum: ["SCHEDULED", "PROCESSING", "TRIGGERED", "CANCELLED", "SKIPPED_EMPTY"],
          default: "SCHEDULED",
        },
        scheduledTriggerAt: { type: Date, default: null },
        childCampaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null },
        skippedBreakdown: {
          replied: { type: Number, default: 0 },
          converted: { type: Number, default: 0 },
          suppressed: { type: Number, default: 0 },
          cooldownOrCap: { type: Number, default: 0 },
        },
      },
    ],

    // Lifecycle status & timestamps
    status: {
      type: String,
      enum: [
        "DRAFT",
        "PENDING_APPROVAL",
        "APPROVED",
        "PENDING",
        "SCHEDULED",
        "QUEUED",
        "PROCESSING",
        "PAUSED",
        "COMPLETED",
        "PARTIALLY_COMPLETED",
        "FAILED",
        "CANCELLED",
      ],
      default: "PENDING",
      index: true,
    },

    scheduledAt: { type: Date, default: null, index: true },
    startedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    errorMessage: { type: String, default: null },
  },
  { timestamps: true }
);

campaignSchema.index({ companyId: 1, status: 1 });
campaignSchema.index({ status: 1, scheduledAt: 1 });
campaignSchema.index({ "recurrence.frequency": 1, "recurrence.paused": 1, "recurrence.nextRunAt": 1 });
campaignSchema.index({ "recurrence.parentCampaignId": 1, "recurrence.occurrenceIndex": -1 });
campaignSchema.index(
  { "recurrence.occurrenceKey": 1 },
  { unique: true, partialFilterExpression: { "recurrence.occurrenceKey": { $gt: "" } } }
);
campaignSchema.index(
  { parentCampaignId: 1, followUpStepIndex: 1 },
  { unique: true, partialFilterExpression: { parentCampaignId: { $type: "objectId" }, followUpStepIndex: { $gt: 0 } } }
);
campaignSchema.index({ "followUpSequence.status": 1, "followUpSequence.scheduledTriggerAt": 1 });

module.exports = mongoose.model("Campaign", campaignSchema);
