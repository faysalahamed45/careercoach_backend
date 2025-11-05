import mongoose from 'mongoose';

const salarySchema = new mongoose.Schema(
  {
    role: String,
    min: Number,
    median: Number,
    max: Number,
  },
  { _id: false },
);

const insightSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    source: { type: String, default: 'gemini' },
    updatedAt: { type: Date, default: Date.now },
    marketOutlook: String,
    growthPercent: Number,
    demandLevel: String,
    topSkills: [String],
    salaryRanges: [salarySchema],
    keyTrends: [String],
    recommendedSkills: [String],
  },
  { timestamps: true },
);

export const Insight = mongoose.model('Insight', insightSchema);
