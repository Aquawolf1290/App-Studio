import crypto from 'node:crypto';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { SiteVerification } from '../models/SiteVerification.js';
import { isDatabaseConnected } from './db.js';
import { assertHttpUrl, normalizeUrl } from './urlService.js';

const memoryChallenges = new Map();

export async function createVerificationChallenge(siteUrl) {
  const parsed = assertHttpUrl(siteUrl);
  const normalizedUrl = normalizeUrl(siteUrl);
  const token = crypto.randomBytes(24).toString('hex');
  const challenge = {
    normalizedUrl,
    host: parsed.host,
    token,
    metaTag: `<meta name="ai-app-platform-verification" content="${token}" />`,
    filePath: `/.well-known/ai-app-platform-${token}.txt`,
    fileContent: token
  };

  if (isDatabaseConnected()) {
    await SiteVerification.findOneAndUpdate(
      { normalizedUrl },
      { ...challenge, verified: false, method: null, verifiedAt: null },
      { upsert: true, new: true }
    );
  } else {
    memoryChallenges.set(token, { ...challenge, verified: false });
  }

  return challenge;
}

export async function verifyOwnership({ siteUrl, token, method }) {
  assertHttpUrl(siteUrl);
  const normalizedUrl = normalizeUrl(siteUrl);
  const challenge = isDatabaseConnected()
    ? await SiteVerification.findOne({ normalizedUrl, token })
    : memoryChallenges.get(token);

  if (!challenge) {
    const error = new Error('Verification challenge not found');
    error.status = 404;
    throw error;
  }

  const verified = method === 'file'
    ? await verifyFile(siteUrl, token)
    : await verifyMeta(siteUrl, token);

  if (!verified) {
    const error = new Error('Ownership verification failed');
    error.status = 400;
    throw error;
  }

  if (isDatabaseConnected()) {
    await SiteVerification.updateOne(
      { normalizedUrl, token },
      { verified: true, method, verifiedAt: new Date() }
    );
  } else {
    memoryChallenges.set(token, { ...challenge, verified: true, method, verifiedAt: new Date() });
  }

  return { verified: true, method, normalizedUrl };
}

export async function assertVerifiedIfRequired(siteUrl, token) {
  if (process.env.REQUIRE_SITE_VERIFICATION !== 'true') {
    return true;
  }

  const normalizedUrl = normalizeUrl(siteUrl);
  const challenge = isDatabaseConnected()
    ? await SiteVerification.findOne({ normalizedUrl, token, verified: true })
    : memoryChallenges.get(token);

  if (!challenge?.verified) {
    const error = new Error('Website ownership verification is required before conversion');
    error.status = 403;
    throw error;
  }

  return true;
}

async function verifyMeta(siteUrl, token) {
  const response = await axios.get(siteUrl, { timeout: 12000, maxRedirects: 5 });
  const $ = cheerio.load(response.data);
  return $(`meta[name="ai-app-platform-verification"][content="${token}"]`).length > 0;
}

async function verifyFile(siteUrl, token) {
  const base = new URL(siteUrl);
  const fileUrl = `${base.origin}/.well-known/ai-app-platform-${token}.txt`;
  const response = await axios.get(fileUrl, { timeout: 12000, maxRedirects: 5 });
  return String(response.data).trim() === token;
}

