import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import { runSupervisorPipeline } from '../agents/supervisorAgent.js';
import { fileWriterTool } from '../tools/fileWriterTool.js';
import { zipTool } from '../tools/zipTool.js';
import { ConversionJob } from '../models/ConversionJob.js';
import { isDatabaseConnected } from './db.js';
import { assertHttpUrl, deriveAppName } from './urlService.js';
import { allocateAppProfile, saveAppProfile, sanitizeAppProfile } from './appProfileService.js';
import { generateBrandAssets } from './brandAssetService.js';
import { buildPlatformAdapter } from './platformAdapterService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');
const memoryJobs = new Map();

export async function convertWebsiteToApp({ url, publicBaseUrl, builderConfig }) {
  url = normalizePublicUrl(url);
  assertHttpUrl(url);
  const jobId = uuidv4();
  const jobDir = path.join(projectRoot, 'output', jobId);
  const mobileDir = path.join(jobDir, 'mobile-app');
  const pwaDir = path.join(jobDir, 'pwa');
  const storeDir = path.join(jobDir, 'play-store');

  await saveJob({ jobId, url, status: 'processing' });

  try {
    const resolvedBaseUrl = publicBaseUrl || process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`;
    const initialAppName = builderConfig?.appName || deriveAppName({ url });
    const appProfile = await allocateAppProfile({ url, appName: initialAppName });
    const pipeline = await runSupervisorPipeline({
      url,
      publicBaseUrl: resolvedBaseUrl,
      appProfile,
      builderConfig
    });
    const finalizedAppProfile = await saveAppProfile({
      ...appProfile,
      appName: pipeline.structure.appName,
      releaseName: `${pipeline.structure.appName} ${appProfile.versionName}`
    });
    const platformAdapter = buildPlatformAdapter({
      analysis: pipeline.analysis,
      structure: pipeline.structure,
      ui: pipeline.ui
    });
    const publicAppProfile = sanitizeAppProfile(finalizedAppProfile);
    await fileWriterTool.invoke({ baseDir: mobileDir, files: pipeline.mobileApp.files });
    await fileWriterTool.invoke({ baseDir: pwaDir, files: pipeline.pwa.files });
    const branding = await generateBrandAssets({
      analysis: pipeline.analysis,
      structure: pipeline.structure,
      appProfile: finalizedAppProfile,
      mobileDir,
      pwaDir,
      storeDir
    });
    await fileWriterTool.invoke({ baseDir: storeDir, files: buildStoreFiles({ url, pipeline, appProfile: finalizedAppProfile, branding }) });

    const zipPath = path.join(jobDir, `${pipeline.structure.appName.replace(/[^a-z0-9]/gi, '-')}-source.zip`);
    await zipTool.invoke({ sourceDir: jobDir, zipPath });

    const downloadUrl = `${resolvedBaseUrl}/downloads/${jobId}/${path.basename(zipPath)}`;
    const preview = {
      appName: pipeline.structure.appName,
      tabs: pipeline.structure.tabs,
      theme: pipeline.structure.theme,
      nativeApp: {
        category: pipeline.structure.appType,
        navigation: pipeline.structure.navigation,
        screens: pipeline.ui.screens,
        reusableComponents: pipeline.ui.reusableComponents,
        unsupportedPages: pipeline.ui.unsupportedPages,
        dataStrategy: pipeline.structure.dataStrategy,
        nativeFeatures: pipeline.structure.nativeFeatures,
        fallback: pipeline.structure.fallback,
        platformAdapter
      },
      platformAdapter,
      conversionProfile: pipeline.conversionProfile,
      builderConfig: pipeline.builderConfig,
      screens: pipeline.ui.screens.map((screen) => ({
        title: screen.title,
        kind: screen.kind,
        supportLevel: screen.supportLevel
      })),
      optimizations: pipeline.optimization.suggestions,
      performancePlan: pipeline.optimization.performancePlan,
      branding,
      distribution: {
        apk: `${resolvedBaseUrl}/api/android/download/apk/${jobId}`,
        aab: `${resolvedBaseUrl}/api/android/download/aab/${jobId}`
      }
    };

    await saveJob({
      jobId,
      url,
      status: 'completed',
      downloadUrl,
      appName: pipeline.structure.appName,
      appProfile: publicAppProfile,
      branding,
      preview,
      builderConfig: pipeline.builderConfig,
      pipeline
    });

    return {
      jobId,
      downloadUrl,
      preview,
      outputPath: jobDir,
      appProfile: publicAppProfile,
      branding,
      builderConfig: pipeline.builderConfig,
      conversionProfile: pipeline.conversionProfile
    };
  } catch (error) {
    await saveJob({ jobId, url, status: 'failed', error: error.message });
    throw error;
  }
}

function normalizePublicUrl(url) {
  return String(url || '').trim().replace(/;jsessionid=[^/?#]+/i, '');
}

export function getOutputRootForJob(jobId) {
  return path.join(projectRoot, 'output', jobId);
}

export async function getConversionJobRecord(jobId) {
  if (isDatabaseConnected()) {
    return ConversionJob.findOne({ jobId }).lean();
  }
  const memoryRecord = memoryJobs.get(jobId);
  if (memoryRecord) return memoryRecord;

  try {
    const file = path.join(getOutputRootForJob(jobId), 'job.json');
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    memoryJobs.set(jobId, record);
    return record;
  } catch {
    return null;
  }
}

export async function saveJob(record) {
  const existing = memoryJobs.get(record.jobId) || {};
  const merged = { ...existing, ...record };
  memoryJobs.set(record.jobId, merged);

  try {
    const outputRoot = getOutputRootForJob(record.jobId);
    await fs.mkdir(outputRoot, { recursive: true });
    await fs.writeFile(path.join(outputRoot, 'job.json'), JSON.stringify(merged, null, 2));
  } catch {
    // File persistence is best-effort when local output is unavailable.
  }

  if (!isDatabaseConnected()) return merged;

  return ConversionJob.findOneAndUpdate(
    { jobId: record.jobId },
    merged,
    { upsert: true, new: true, lean: true }
  );
}

function buildStoreFiles({ url, pipeline, appProfile, branding }) {
  const structure = pipeline.structure;
  const analysis = pipeline.analysis;
  const packageName = appProfile?.androidPackage || buildAndroidPackage(url, structure.appName);
  const listing = {
    appName: structure.appName,
    packageName,
    versionCode: appProfile?.versionCode || 1,
    versionName: appProfile?.versionName || '1.0.0',
    websiteUrl: url,
    shortDescription: truncate(analysis.metaDescription || `${structure.appName} mobile app`, 80),
    fullDescription: [
      `${structure.appName} is a native mobile app generated from ${url}.`,
      'The platform reconstructs website content into native screens, navigation, forms, and lists.',
      'Only unsupported edge pages use a selective fallback page, while the main journeys stay native.'
    ].join('\n\n'),
    categorySuggestion: inferCategory(analysis),
    primaryColor: structure.theme.primary,
    iconPath: branding?.outputs?.storeIcon || null,
    featureGraphicPath: branding?.outputs?.featureGraphic || null
  };

  return [
    {
      path: 'store-listing.json',
      content: `${JSON.stringify(listing, null, 2)}\n`
    },
    {
      path: 'submission-checklist.md',
      content: [
        '# Play Store Submission Checklist',
        '',
        `- App name: ${structure.appName}`,
        `- Package name: ${packageName}`,
        `- Version name: ${appProfile?.versionName || '1.0.0'}`,
        `- Version code: ${appProfile?.versionCode || 1}`,
        '- Upload the AAB build from this job',
        '- Enroll the app in Play App Signing for first-time release',
        `- Review generated app icon: ${branding?.outputs?.storeIcon || 'assets/icon-512.png'}`,
        `- Review generated feature graphic: ${branding?.outputs?.featureGraphic || 'assets/feature-graphic.png'}`,
        '- Capture real device screenshots',
        '- Complete privacy policy and data safety form',
        '- Review website ownership and brand permissions',
        '- Test the APK on a real Android device before submission'
      ].join('\n')
    },
    {
      path: 'release-notes.txt',
      content: [
        `${structure.appName} ${appProfile?.versionName || '1.0.0'}`,
        '',
        '- First Android release generated from the verified website.',
        '- Includes reconstructed native screens, notifications, and selective fallback support.'
      ].join('\n')
    },
    {
      path: 'privacy-policy-template.md',
      content: [
        `# ${structure.appName} Privacy Policy`,
        '',
        `Website: ${url}`,
        '',
        'Replace this draft with your legal/privacy team copy before publishing.',
        '',
        '## Data the app may process',
        '- Structured content and metadata extracted from the website',
        '- Selective fallback pages for unsupported routes when required',
        '- Device push token when notifications are enabled',
        '- Standard diagnostic and crash information from Android/Play services',
        '',
        '## Contact',
        '- Add business email',
        '- Add business address if required'
      ].join('\n')
    },
    {
      path: 'data-safety-checklist.md',
      content: [
        '# Data Safety Checklist',
        '',
        '- Confirm whether the wrapped website collects account, payment, location, or analytics data',
        '- Confirm which routes remain selective fallback pages in the generated app',
        '- Confirm whether Firebase Cloud Messaging is enabled in production',
        '- Confirm whether data is encrypted in transit on the website',
        '- Confirm account deletion/contact path if user accounts exist',
        '- Mirror the website privacy policy and terms inside the Play listing'
      ].join('\n')
    }
  ];
}

function inferCategory(analysis) {
  const types = new Set(analysis.contentTypes || []);
  if (types.has('product')) return 'Shopping';
  if (types.has('blog')) return 'News & Magazines';
  if (types.has('media')) return 'Lifestyle';
  return 'Business';
}

function truncate(text, limit) {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}...`;
}

function buildAndroidPackage(url, appName) {
  const slug = String(appName || 'generatedapp').toLowerCase().replace(/[^a-z0-9]+/g, '');
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const parts = host
      .split('.')
      .filter(Boolean)
      .reverse()
      .map((part) => normalizePackageSegment(part));
    return [...parts, normalizePackageSegment(slug)].join('.');
  } catch {
    return 'com.generated.app';
  }
}

function normalizePackageSegment(value) {
  const cleaned = String(value || '').replace(/[^a-z0-9_]/g, '').toLowerCase();
  if (!cleaned) return 'app';
  return /^[a-z]/.test(cleaned) ? cleaned : `a${cleaned}`;
}
