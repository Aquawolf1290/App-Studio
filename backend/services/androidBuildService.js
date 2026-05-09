import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConversionJobRecord, getOutputRootForJob, saveJob } from './conversionService.js';
import { resolveAndroidBuildProvider, getAndroidBuildSystemSummary } from './androidBuildProviderService.js';
import { runLocalGradleBuild } from './androidProviders/localGradleProvider.js';
import { refreshExpoBuild, runExpoAndroidBuild } from './androidProviders/expoProvider.js';

const BUILD_CONFIG = {
  apk: {
    profile: 'preview',
    label: 'Android APK',
    routeSegment: 'apk',
    artifactName: 'APK'
  },
  aab: {
    profile: 'production',
    label: 'Play Store AAB',
    routeSegment: 'aab',
    artifactName: 'AAB'
  }
};

const ACTIVE_STATUSES = new Set(['queued', 'preparing', 'submitting', 'in-queue', 'in-progress', 'building']);
const pendingBuildTasks = [];
const enqueuedBuildKeys = new Set();
let queueWorkerRunning = false;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outputRootDir = path.resolve(__dirname, '..', '..', 'output');

export async function startAndroidBuild({ jobId, type, publicBaseUrl }) {
  const config = getBuildConfig(type);
  const job = await getConversionJobRecord(jobId);
  if (!job) {
    const error = new Error('Conversion job not found');
    error.status = 404;
    throw error;
  }

  const projectDir = path.join(getOutputRootForJob(jobId), 'mobile-app');
  await fs.access(projectDir);

  const provider = resolveAndroidBuildProvider(type);
  if (!provider.available) {
    const build = {
      provider: provider.name,
      providerLabel: provider.label,
      status: 'not_configured',
      message: provider.reason || `No Android build provider is configured for ${config.artifactName}.`,
      installUrl: buildInstallUrl(jobId, type, publicBaseUrl),
      buildDetailsUrl: null,
      artifactUrl: null,
      startedAt: new Date().toISOString()
    };
    await setBuild(jobId, type, build);
    return build;
  }

  const current = job.androidBuilds?.[type];
  if (current?.status && !isTerminalStatus(current.status)) {
    return withInstallUrl(current, jobId, type, publicBaseUrl);
  }

  const queuedAt = new Date().toISOString();
  const next = {
    provider: provider.name,
    providerLabel: provider.label,
    status: 'queued',
    message: `Queued ${config.label} on the ${provider.label}.`,
    buildId: null,
    buildDetailsUrl: null,
    artifactUrl: null,
    installUrl: buildInstallUrl(jobId, type, publicBaseUrl),
    queuedAt,
    startedAt: current?.startedAt || queuedAt
  };

  await setBuild(jobId, type, next);
  enqueueBuildTask({ jobId, type, publicBaseUrl, providerName: provider.name });
  return withInstallUrl(next, jobId, type, publicBaseUrl);
}

export async function startAllAndroidBuilds({ jobId, publicBaseUrl }) {
  const apk = await startAndroidBuild({ jobId, type: 'apk', publicBaseUrl });
  const aab = await startAndroidBuild({ jobId, type: 'aab', publicBaseUrl });
  return { apk, aab };
}

export async function getAndroidBuildStatus({ jobId, type, publicBaseUrl }) {
  const config = getBuildConfig(type);
  const job = await getConversionJobRecord(jobId);
  if (!job) {
    const error = new Error('Conversion job not found');
    error.status = 404;
    throw error;
  }

  const existing = job.androidBuilds?.[type];
  if (!existing) {
    return {
      status: 'idle',
      message: `${config.label} build has not started.`,
      installUrl: buildInstallUrl(jobId, type, publicBaseUrl)
    };
  }

  if (existing.status === 'not_configured' || isTerminalStatus(existing.status)) {
    return withInstallUrl(existing, jobId, type, publicBaseUrl);
  }

  if (existing.provider !== 'expo-eas') {
    return withInstallUrl(existing, jobId, type, publicBaseUrl);
  }

  const projectDir = path.join(getOutputRootForJob(jobId), 'mobile-app');
  const refreshed = await refreshExpoBuild({ existing, type, config, projectDir });
  const next = {
    ...existing,
    ...refreshed,
    installUrl: buildInstallUrl(jobId, type, publicBaseUrl)
  };

  await setBuild(jobId, type, next);
  return next;
}

export async function getAllAndroidBuildStatuses({ jobId, publicBaseUrl }) {
  const apk = await getAndroidBuildStatus({ jobId, type: 'apk', publicBaseUrl });
  const aab = await getAndroidBuildStatus({ jobId, type: 'aab', publicBaseUrl });
  return { apk, aab };
}

export async function getAndroidBuildRedirect({ jobId, type, publicBaseUrl }) {
  const config = getBuildConfig(type);
  const status = await getAndroidBuildStatus({ jobId, type, publicBaseUrl });
  if (!status.artifactUrl) {
    const error = new Error(`${config.artifactName} is not ready yet`);
    error.status = 409;
    error.details = status;
    throw error;
  }
  return status.artifactUrl;
}

export function getAndroidBuildSystemStatus() {
  return getAndroidBuildSystemSummary();
}

export async function resumePendingAndroidBuilds() {
  const entries = await fs.readdir(outputRootDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const job = await getConversionJobRecord(entry.name);
    if (!job?.androidBuilds) continue;

    for (const type of Object.keys(BUILD_CONFIG)) {
      const build = job.androidBuilds[type];
      if (!build) continue;

      const status = normalizeBuildStatus(build.status);
      const needsQueueResume =
        ACTIVE_STATUSES.has(status) &&
        (build.provider !== 'expo-eas' || !build.buildId);

      if (needsQueueResume) {
        enqueueBuildTask({
          jobId: job.jobId,
          type,
          publicBaseUrl: process.env.PUBLIC_BASE_URL,
          providerName: build.provider || resolveAndroidBuildProvider(type).name
        });
      }
    }
  }
}

function enqueueBuildTask(task) {
  const key = buildTaskKey(task.jobId, task.type);
  if (enqueuedBuildKeys.has(key)) return;
  enqueuedBuildKeys.add(key);
  pendingBuildTasks.push({ ...task, key });
  void processBuildQueue();
}

async function processBuildQueue() {
  if (queueWorkerRunning) return;
  queueWorkerRunning = true;

  while (pendingBuildTasks.length) {
    const task = pendingBuildTasks.shift();
    try {
      await executeBuildTask(task);
    } catch (error) {
      await markBuildFailure(task, error);
    } finally {
      enqueuedBuildKeys.delete(task.key);
    }
  }

  queueWorkerRunning = false;
}

async function executeBuildTask(task) {
  const { jobId, type, publicBaseUrl, providerName } = task;
  const config = getBuildConfig(type);
  const outputRoot = getOutputRootForJob(jobId);
  const projectDir = path.join(outputRoot, 'mobile-app');
  const latestJob = await getConversionJobRecord(jobId);
  const existing = latestJob?.androidBuilds?.[type];
  const appProfile = latestJob?.appProfile || null;

  if (!existing || isTerminalStatus(existing.status)) {
    return;
  }

  const preparingStatus = providerName === 'local-gradle' ? 'preparing' : 'submitting';
  await setBuild(jobId, type, {
    ...existing,
    provider: providerName,
    providerLabel: resolveAndroidBuildProvider(type).label,
    status: preparingStatus,
    message: providerName === 'local-gradle'
      ? `Dedicated Android worker is preparing ${config.artifactName}.`
      : `Submitting ${config.label} to the Expo fallback builder.`,
    queuedAt: existing.queuedAt || new Date().toISOString(),
    startedAt: existing.startedAt || new Date().toISOString(),
    installUrl: buildInstallUrl(jobId, type, publicBaseUrl)
  });

  const result = providerName === 'local-gradle'
    ? await runLocalGradleBuild({ jobId, type, projectDir, outputRoot, publicBaseUrl, appProfile })
    : await runExpoAndroidBuild({ jobId, type, projectDir, publicBaseUrl, config, maybeCopyGoogleServicesFile });

  const merged = {
    ...existing,
    ...result,
    provider: providerName,
    providerLabel: resolveAndroidBuildProvider(type).label,
    installUrl: buildInstallUrl(jobId, type, publicBaseUrl),
    startedAt: existing.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: isTerminalStatus(result.status) ? new Date().toISOString() : undefined
  };

  await setBuild(jobId, type, merged);
}

async function markBuildFailure(task, error) {
  const current = await getConversionJobRecord(task.jobId);
  const existing = current?.androidBuilds?.[task.type];
  if (!existing) return;

  await setBuild(task.jobId, task.type, {
    ...existing,
    status: 'failed',
    message: error.message || 'Android build failed unexpectedly.',
    installUrl: buildInstallUrl(task.jobId, task.type, task.publicBaseUrl),
    updatedAt: new Date().toISOString(),
    completedAt: new Date().toISOString()
  });
}

function getBuildConfig(type) {
  const config = BUILD_CONFIG[type];
  if (!config) {
    const error = new Error('Unsupported Android build type');
    error.status = 400;
    throw error;
  }
  return config;
}

async function setBuild(jobId, type, build) {
  const job = await getConversionJobRecord(jobId);
  const androidBuilds = { ...(job?.androidBuilds || {}) };
  androidBuilds[type] = build;
  await saveJob({ jobId, androidBuilds });
}

function isTerminalStatus(status) {
  return ['finished', 'completed', 'failed', 'errored', 'canceled'].includes(normalizeBuildStatus(status));
}

function normalizeBuildStatus(status) {
  return String(status || '').trim().toLowerCase().replace(/_/g, '-');
}

function buildInstallUrl(jobId, type, publicBaseUrl) {
  const baseUrl = publicBaseUrl || process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 4000}`;
  const segment = BUILD_CONFIG[type].routeSegment;
  return `${baseUrl}/api/android/download/${segment}/${jobId}`;
}

function withInstallUrl(build, jobId, type, publicBaseUrl) {
  const artifactUrl = resolveArtifactUrl(build, publicBaseUrl);
  return {
    ...build,
    artifactUrl,
    installUrl: buildInstallUrl(jobId, type, publicBaseUrl)
  };
}

function resolveArtifactUrl(build, publicBaseUrl) {
  if (!build?.artifactUrl || build.provider !== 'local-gradle' || !publicBaseUrl) {
    return build?.artifactUrl || null;
  }

  try {
    const current = new URL(build.artifactUrl);
    const base = new URL(publicBaseUrl);
    return `${base.origin}${current.pathname}`;
  } catch {
    return build.artifactUrl;
  }
}

async function maybeCopyGoogleServicesFile(projectDir) {
  const source = process.env.ANDROID_GOOGLE_SERVICES_JSON_PATH;
  if (!source) return;
  const target = path.join(projectDir, 'google-services.json');
  await fs.copyFile(source, target);
}

function buildTaskKey(jobId, type) {
  return `${jobId}:${type}`;
}

export function hasActiveBuild(androidBuilds) {
  if (!androidBuilds) return false;
  return Object.values(androidBuilds).some((build) => ACTIVE_STATUSES.has(normalizeBuildStatus(build?.status)));
}
