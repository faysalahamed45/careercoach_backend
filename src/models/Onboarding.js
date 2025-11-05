import mongoose from 'mongoose';

const onboardingSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      required: true,
      unique: true,
    },
    industry: { type: String, trim: true },
    jobRole: { type: String, trim: true },
    experience: { type: Number, default: 0 },
    skills: { type: [String], default: [] },
    bio: { type: String, trim: true },
  },
  { timestamps: true },
);

export const Onboarding = mongoose.model('Onboarding', onboardingSchema);
