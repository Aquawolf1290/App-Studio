import mongoose from 'mongoose';

const SiteVerificationSchema = new mongoose.Schema(
  {
    normalizedUrl: { type: String, required: true, index: true },
    host: { type: String, required: true },
    token: { type: String, required: true, unique: true },
    verified: { type: Boolean, default: false },
    method: { type: String, enum: ['meta', 'file', null], default: null },
    verifiedAt: Date
  },
  { timestamps: true }
);

export const SiteVerification =
  mongoose.models.SiteVerification || mongoose.model('SiteVerification', SiteVerificationSchema);

