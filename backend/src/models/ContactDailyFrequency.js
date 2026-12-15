const mongoose = require("mongoose");

const contactDailyFrequencySchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    emailNormalized: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    dateKey: {
      type: String,
      required: true,
      trim: true,
    },
    sentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    ttlExpiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

contactDailyFrequencySchema.index(
  { companyId: 1, emailNormalized: 1, dateKey: 1 },
  { unique: true }
);
contactDailyFrequencySchema.index({ ttlExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("ContactDailyFrequency", contactDailyFrequencySchema);
