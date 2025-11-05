import mongoose from 'mongoose';

const skillSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: 'General', trim: true },
    level: { type: Number, min: 0, max: 100, default: 20 },
    notes: { type: String, default: '' },
    target: { type: Number, min: 0, max: 100, default: 80 },
    lastPracticedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export const Skill = mongoose.model('Skill', skillSchema);
