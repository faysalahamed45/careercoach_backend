import mongoose from 'mongoose';

const roleCatalogSchema = new mongoose.Schema(
  {
    role: { type: String, required: true, index: true },
    domainIds: [{ type: String, index: true }],
    aliases: [{ type: String, default: [] }],
    keywords: [{ type: String, default: [] }],
    skills: [{ type: String, default: [] }],
    description: { type: String, default: '' },
  },
  { timestamps: true },
);

roleCatalogSchema.index({ role: 1, domainIds: 1 });

export const RoleCatalog = mongoose.model('RoleCatalog', roleCatalogSchema);
