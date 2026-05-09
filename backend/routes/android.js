import express from 'express';
import { z } from 'zod';
import {
  getAllAndroidBuildStatuses,
  getAndroidBuildRedirect,
  getAndroidBuildSystemStatus,
  startAllAndroidBuilds,
  startAndroidBuild
} from '../services/androidBuildService.js';

const router = express.Router();

function getPublicBaseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

router.post('/android/build', async (req, res, next) => {
  try {
    const payload = z.object({
      jobId: z.string().uuid(),
      type: z.enum(['apk', 'aab']).optional()
    }).parse(req.body);

    const androidBuilds = payload.type
      ? { [payload.type]: await startAndroidBuild({ jobId: payload.jobId, type: payload.type, publicBaseUrl: getPublicBaseUrl(req) }) }
      : await startAllAndroidBuilds({ jobId: payload.jobId, publicBaseUrl: getPublicBaseUrl(req) });

    res.json({ jobId: payload.jobId, androidBuilds });
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

router.get('/android/status/:jobId', async (req, res, next) => {
  try {
    const { jobId } = z.object({ jobId: z.string().uuid() }).parse(req.params);
    const androidBuilds = await getAllAndroidBuildStatuses({ jobId, publicBaseUrl: getPublicBaseUrl(req) });
    res.json({ jobId, androidBuilds });
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

router.get('/android/system', (_req, res) => {
  res.json({ system: getAndroidBuildSystemStatus() });
});

router.get('/android/download/:type/:jobId', async (req, res, next) => {
  try {
    const payload = z.object({
      type: z.enum(['apk', 'aab']),
      jobId: z.string().uuid()
    }).parse(req.params);

    const target = await getAndroidBuildRedirect({
      jobId: payload.jobId,
      type: payload.type,
      publicBaseUrl: getPublicBaseUrl(req)
    });

    res.redirect(target);
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

export default router;
