import express from 'express';
import { z } from 'zod';
import { registerDeviceToken, sendNotification } from '../services/notificationService.js';

const router = express.Router();

router.post('/notifications/register-token', async (req, res, next) => {
  try {
    const payload = z.object({
      siteUrl: z.string().url(),
      token: z.string().min(10),
      platform: z.enum(['ios', 'android', 'web', 'unknown']).default('unknown')
    }).parse(req.body);
    res.json(await registerDeviceToken(payload));
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

router.post('/send-notification', async (req, res, next) => {
  try {
    const payload = z.object({
      siteUrl: z.string().url(),
      title: z.string().min(1),
      body: z.string().min(1),
      data: z.record(z.string()).optional()
    }).parse(req.body);
    res.json(await sendNotification(payload));
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

export default router;

