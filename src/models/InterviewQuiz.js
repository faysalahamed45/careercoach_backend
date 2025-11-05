import mongoose from 'mongoose';

const qSchema = new mongoose.Schema(
  {
    question: String,
    options: [String],
    correctIndex: Number,
    explanation: String,
    tips: [String],
  },
  { _id: false },
);

const quizSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    questions: { type: [qSchema], required: true },
    answers: { type: [Number], default: [] },
    score: { type: Number, default: 0 },
    percent: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export const InterviewQuiz = mongoose.model('InterviewQuiz', quizSchema);
