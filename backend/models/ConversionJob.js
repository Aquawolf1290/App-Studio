import mongoose from 'mongoose';

const ConversionJobSchema = new mongoose.Schema(
  {
    jobId: { type: String, required: true, unique: true },
    url: { type: String, required: true },
    status: {
      type: String,
      enum: ['queued', 'processing', 'completed', 'failed'],
      default: 'queued'
    },
    downloadUrl: String,
    appName: String,
    preview: mongoose.Schema.Types.Mixed,
    pipeline: mongoose.Schema.Types.Mixed,
    expoProject: mongoose.Schema.Types.Mixed,
    androidBuilds: mongoose.Schema.Types.Mixed,
    error: String
  },
  { timestamps: true }
);

export const ConversionJob =
  mongoose.models.ConversionJob || mongoose.model('ConversionJob', ConversionJobSchema);
