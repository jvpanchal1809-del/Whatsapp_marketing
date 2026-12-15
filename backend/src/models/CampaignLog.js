const mongoose = require("mongoose");

const campaignLogSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      required: false,
      default: null,
      index: true,
    },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CampaignBatch",
      required: false,
      default: null,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: false,
      default: null,
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    channel: {
      type: String,
      enum: ["email", "whatsapp"],
      required: true,
    },
    recipientEmail: { type: String, default: "" },
    recipientPhone: { type: String, default: "" },
    recipientName: { type: String, default: "" },

    status: {
      type: String,
      enum: ["PENDING", "SENT", "OPENED", "CLICKED", "FAILED", "DELETED", "SKIPPED"],
      default: "PENDING",
      index: true,
    },
    deliveryState: {
      type: String,
      enum: ["QUEUED", "PROCESSING", "SMTP_ACCEPTED", "CONFIRMED_DELIVERED", "DEFERRED", "BOUNCED", "FAILED", "SUPPRESSED", "FREQUENCY_CAPPED", "CANCELLED"],
      default: "QUEUED",
      index: true,
    },
    idempotencyKey: { type: String, default: null },
    runKey: { type: String, default: "r1" },
    campaignVersion: { type: Number, default: 1 },
    humanConfidence: {
      type: String,
      enum: ["HIGH", "MEDIUM", "LOW_PROXY", "BOT_SUSPECTED"],
      default: "HIGH",
    },

    // Engagement tracking metrics
    trackingToken: {
      type: String,
      default: null,
      index: true,
    },
    openCount: { type: Number, default: 0 },
    firstOpenedAt: { type: Date, default: null },
    lastOpenedAt: { type: Date, default: null },
    openUserAgent: { type: String, default: "" },
    openDevice: {
      type: String,
      enum: ["", "Mobile", "Desktop", "Tablet", "Webmail Proxy"],
      default: "",
    },
    openIp: { type: String, default: "" },
    verificationStatus: {
      type: String,
      enum: ["valid", "invalid", "unverified"],
      default: "unverified",
    },
    renderedHtml: { type: String, default: "" },
    clickCount: { type: Number, default: 0 },
    clickedLinks: [
      {
        url: { type: String, required: true },
        label: { type: String, default: "" },
        position: { type: Number, default: null },
        source: {
          type: String,
          enum: ["", "email_cta", "chatbot_open", "chatbot_button", "website_nav", "website_click", "whatsapp_cta"],
          default: "",
        },
        buttonValue: { type: String, default: "" },
        pageUrl: { type: String, default: "" },
        pageTitle: { type: String, default: "" },
        elementSelector: { type: String, default: "" },
        clickX: { type: Number, default: null },
        clickY: { type: Number, default: null },
        viewportWidth: { type: Number, default: null },
        viewportHeight: { type: Number, default: null },
        snapshotImage: { type: String, default: "" },
        device: { type: String, default: "" },
        scannerSuspected: { type: Boolean, default: false },
        clickedAt: { type: Date, default: Date.now },
      },
    ],
    hyperlinkStats: [
      {
        url: { type: String, required: true },
        label: { type: String, default: "" },
        source: { type: String, default: "email_cta" },
        position: { type: Number, default: null },
        clickCount: { type: Number, default: 1 },
        scannerSuspected: { type: Boolean, default: false },
        firstClickedAt: { type: Date, default: Date.now },
        lastClickedAt: { type: Date, default: Date.now },
        lastDevice: { type: String, default: "" },
      },
    ],
    journeyEvents: [
      {
        eventType: {
          type: String,
          enum: ["EMAIL_OPEN", "EMAIL_CLICK", "CHATBOT_OPEN", "BUTTON_CLICK", "PAGE_VIEW", "SCROLL_MILESTONE", "WEBSITE_CLICK", "CHAT_SUBMIT", "FORM_SUBMIT", "CONVERSION"],
          required: true,
        },
        source: { type: String, default: "" },
        pageUrl: { type: String, default: "" },
        pageTitle: { type: String, default: "" },
        label: { type: String, default: "" },
        buttonValue: { type: String, default: "" },
        detail: { type: String, default: "" },
        elementSelector: { type: String, default: "" },
        coordinates: {
          x: { type: Number, default: null },
          y: { type: Number, default: null },
          w: { type: Number, default: null },
          h: { type: Number, default: null },
        },
        scrollDepthPct: { type: Number, default: null },
        durationSec: { type: Number, default: null },
        device: { type: String, default: "" },
        scannerSuspected: { type: Boolean, default: false },
        snapshotImage: { type: String, default: "" },
        timestamp: { type: Date, default: Date.now },
      },
    ],

    // Diagnostic and provider fields
    messageId: { type: String, default: null },
    errorMessage: { type: String, default: null },
    dispatchedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    unsubscribedAt: { type: Date, default: null },
    imapSyncMeta: {
      source: { type: String, default: "" },
      lastUid: { type: Number, default: null },
      replyDetectedAt: { type: Date, default: null },
      replyMessageId: { type: String, default: "" },
      replySubject: { type: String, default: "" },
      replySnippet: { type: String, default: "" },
      bounceDetectedAt: { type: Date, default: null },
      bounceReason: { type: String, default: "" },
      isAutoReply: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

campaignLogSchema.index({ campaignId: 1, status: 1 });
campaignLogSchema.index(
  { campaignId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string", $gt: "" } } }
);
campaignLogSchema.index({ companyId: 1, recipientId: 1, createdAt: -1 });
campaignLogSchema.index({ companyId: 1, recipientEmail: 1, createdAt: -1 });
campaignLogSchema.index({ companyId: 1, recipientPhone: 1, createdAt: -1 });
campaignLogSchema.index({ recipientEmail: 1 });
campaignLogSchema.index({ recipientPhone: 1 });

module.exports = mongoose.model("CampaignLog", campaignLogSchema);
