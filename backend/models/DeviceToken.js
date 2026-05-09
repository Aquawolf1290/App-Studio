import mongoose from 'mongoose';

const DeviceTokenSchema = new mongoose.Schema(
  {
    siteUrl: { type: String, required: true, index: true },
    token: { type: String, required: true, unique: true },
    platform: { type: String, enum: ['ios', 'android', 'web', 'unknown'], default: 'unknown' }
  },
  { timestamps: true }
);

export const DeviceToken =
  mongoose.models.DeviceToken || mongoose.model('DeviceToken', DeviceTokenSchema);

