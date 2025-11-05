import mongoose from 'mongoose';

const SectionSchema = new mongoose.Schema(
  {
    bio: { type: String, default: '' },
    education: { type: String, default: '' },
    experience: { type: String, default: '' },
  },
  { _id: false },
);

const docSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true, required: true },
    type: { type: String, enum: ['coverLetter', 'resume'], required: true },
    title: { type: String, default: '' },
    content: { type: String, default: '' },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    sections: { type: SectionSchema, default: () => ({}) },
    source: { type: String, default: 'user' },
  },
  { timestamps: true },
);

docSchema.index({ userId: 1, type: 1, updatedAt: -1 });

export const Document = mongoose.models.Document || mongoose.model('Document', docSchema);
