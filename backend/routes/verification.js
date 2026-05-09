import express from 'express';
import { z } from 'zod';
import { createVerificationChallenge, verifyOwnership } from '../services/verificationService.js';

const router = express.Router();

router.post('/challenge', async (req, res, next) => {
  try {
    const { url } = z.object({ url: z.string().url() }).parse(req.body);
    res.json(await createVerificationChallenge(url));
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

router.post('/verify', async (req, res, next) => {
  try {
    const payload = z.object({
      url: z.string().url(),
      token: z.string().min(16),
      method: z.enum(['meta', 'file'])
    }).parse(req.body);
    res.json(await verifyOwnership({
      siteUrl: payload.url,
      token: payload.token,
      method: payload.method
    }));
  } catch (error) {
    if (error.name === 'ZodError') error.status = 400;
    next(error);
  }
});

export default router;
