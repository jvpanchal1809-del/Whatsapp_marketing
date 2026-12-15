const mongoose = require("mongoose");

const imapSyncStateSchema = new mongoose.Schema(
  {
    host: { type: String, required: true },
    user: { type: String, required: true },
    folder: { type: String, required: true },
    uidValidity: { type: Number, default: null },
    lastUid: { type: Number, default: 0 },
    lastMessageSeq: { type: Number, default: 0 },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

imapSyncStateSchema.index({ host: 1, user: 1, folder: 1 }, { unique: true });

module.exports = mongoose.models.ImapSyncState || mongoose.model("ImapSyncState", imapSyncStateSchema);
