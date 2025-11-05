import mongoose from 'mongoose';

const answerSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    question: { type: String, required: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const resultSchema = new mongoose.Schema(
  {
    title: String,
    fitScore: Number,
    rationale: [String],
    topRoles: [String],
    topSkills: [String],
    learningPlan: [String],
  },
  { _id: false },
);

const jobMatchSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    answers: { type: [answerSchema], default: [] },
    result: { type: resultSchema, required: true },
  },
  { timestamps: true },
);

export const JobMatch = mongoose.model('JobMatch', jobMatchSchema);
