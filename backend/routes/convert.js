import express from 'express';
import { z } from 'zod';
import { convertWebsiteToApp } from '../services/conversionService.js';
import { assertVerifiedIfRequired } from '../services/verificationService.js';
import { startAllAndroidBuilds, startAndroidBuild } from '../services/androidBuildService.js';

const router = express.Router();

const convertSchema = z.object({
  url: z.string().url(),
  verificationToken: z.string().optional(),
  buildAndroid: z.boolean().optional(),
  buildAndroidType: z.enum(['apk', 'aab', 'all']).optional(),
  builderConfig: z.object({
    appName: z.string().min(1).max(40).optional(),
    theme: z.object({
      primary: z.string().optional(),
      background: z.string().optional(),
      text: z.string().optional(),
      accent: z.string().optional()
    }).optional(),
    shell: z.object({
      mode: z.enum(['webview', 'native-first', 'hybrid']).optional(),
      header: z.enum(['none', 'compact', 'branded']).optional(),
      bottomNav: z.boolean().optional(),
      launchScreen: z.enum(['website', 'native-home']).optional()
    }).optional(),
    navigation: z.array(z.object({
      id: z.string().optional(),
      label: z.string(),
      href: z.string().optional(),
      icon: z.string().optional()
    })).optional(),
    plugins: z.record(z.boolean()).optional()
  }).optional()
});

router.post('/convert', async (req, res, next) => {
  try {
    const payload = convertSchema.parse(req.body);
    await assertVerifiedIfRequired(payload.url, payload.verificationToken);
    const publicBaseUrl = `${req.protocol}://${req.get('host')}`;
    const result = await convertWebsiteToApp({
      url: payload.url,
      publicBaseUrl,
      builderConfig: payload.builderConfig
    });
    if (payload.buildAndroid) {
      const buildTarget = payload.buildAndroidType || 'apk';
      result.androidBuilds = buildTarget === 'all'
        ? await startAllAndroidBuilds({ jobId: result.jobId, publicBaseUrl })
        : { [buildTarget]: await startAndroidBuild({ jobId: result.jobId, type: buildTarget, publicBaseUrl }) };
    }
    res.json(result);
  } catch (error) {
    if (error.name === 'ZodError') {
      error.status = 400;
      error.message = 'Invalid conversion request';
      error.details = error.errors;
    }
    next(error);
  }
});

export default router;
