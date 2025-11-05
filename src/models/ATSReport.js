import mongoose from 'mongoose';

const learningSchema = new mongoose.Schema(
  {
    skill: String,
    resources: [{ title: String, url: String }],
  },
  { _id: false },
);

const matchSchema = new mongoose.Schema(
  {
    present: [String],
    missing: [String],
  },
  { _id: false },
);

const atsResultSchema = new mongoose.Schema(
  {
    score: Number,
    summary: String,
    keywordMatch: matchSchema,
    gaps: [String],
    improvements: [String],
    formatting: [String],
    learning: [learningSchema],
  },
  { _id: false },
);

const atsReportSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    result: { type: atsResultSchema, required: true },
    meta: {
      jobTitle: String,
      jdChars: Number,
      cvChars: Number,
    },
  },
  { timestamps: true },
);

export const ATSReport = mongoose.model('ATSReport', atsReportSchema);
