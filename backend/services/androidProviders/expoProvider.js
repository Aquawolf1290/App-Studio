import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureExpoProjectForJob } from '../expoProjectService.js';
import {
  extractUuid,
  getNpxArgs,
  getNpxCommand,
  normalizeExpoStatus,
  parseJsonFromText,
  runCommand,
  sanitizeLogs
} from '../androidBuildRuntime.js';

export async function runExpoAndroidBuild({
  jobId,
  type,
  projectDir,
  publicBaseUrl,
  config,
  maybeCopyGoogleServicesFile
}) {
  const expoProject = await ensureExpoProjectForJob(jobId);
  if (!expoProject?.projectId) {
    return {
      status: 'failed',
      message: 'Could not create or link an Expo project for this generated app.',
      artifactUrl: null,
      buildDetailsUrl: null
    };
  }

  await maybeCopyGoogleServicesFile(projectDir);
  await cancelStaleQueuedExpoBuilds({ projectDir, profile: config.profile });

  const args = [
    'eas-cli@latest',
    'build',
    '--platform',
    'android',
    '--profile',
    config.profile,
    '--json',
    '--no-wait'
  ];

  const env = {
    ...process.env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EXPO_OWNER: process.env.EXPO_OWNER,
    EXPO_PROJECT_ID: expoProject.projectId,
    EXPO_PUBLIC_PLATFORM_API_URL: process.env.PUBLIC_MOBILE_API_URL || publicBaseUrl || process.env.PUBLIC_BASE_URL || '',
    EAS_NO_VCS: '1'
  };

  const { stdout, stderr, code } = await runCommand(getNpxCommand(), getNpxArgs(args), projectDir, env);
  const parsed = parseJsonFromText(stdout) || parseJsonFromText(stderr);
  if (code !== 0 || !parsed) {
    return {
      status: 'failed',
      message: stderr.trim() || `Failed to start ${config.label} build`,
      artifactUrl: null,
      buildDetailsUrl: null,
      logs: sanitizeLogs(`${stdout}\n${stderr}`)
    };
  }

  return normalizeExpoBuildPayload(parsed, `${config.label} build started.`);
}

export async function refreshExpoBuild({ existing, type, config, projectDir }) {
  const trackedBuild = existing.buildId || extractUuidFromBuild(existing)
    ? {
        ...existing,
        buildId: existing.buildId || extractUuidFromBuild(existing)
      }
    : await enrichBuildFromList({ existing, config, projectDir });

  if (!trackedBuild?.buildId) {
    return {
      ...existing,
      status: existing.status || 'in-queue',
      message: existing.message || `${config.label} is queued on Expo.`
    };
  }

  const env = {
    ...process.env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EAS_NO_VCS: '1'
  };

  const { stdout, stderr, code } = await runCommand(
    getNpxCommand(),
    getNpxArgs(['eas-cli@latest', 'build:view', trackedBuild.buildId, '--json']),
    projectDir,
    env
  );
  if (code !== 0) {
    return {
      ...trackedBuild,
      message: stderr.trim() || trackedBuild.message
    };
  }

  const parsed = parseJsonFromText(stdout) || parseJsonFromText(stderr);
  if (!parsed) return trackedBuild;

  const refreshed = normalizeExpoBuildPayload(parsed, null);
  return {
    ...trackedBuild,
    ...refreshed,
    message: refreshed.message || humanizeExpoStatus(refreshed.status, config.label, refreshed.raw) || trackedBuild.message,
    updatedAt: new Date().toISOString()
  };
}

export async function cancelStaleQueuedExpoBuilds({ projectDir, profile }) {
  const env = {
    ...process.env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EAS_NO_VCS: '1'
  };

  const args = [
    'eas-cli@latest',
    'build:list',
    '--json',
    '--platform',
    'android',
    '--build-profile',
    profile,
    '--limit',
    '20'
  ];

  const { stdout, stderr, code } = await runCommand(getNpxCommand(), getNpxArgs(args), projectDir, env);
  if (code !== 0) return;

  const parsed = parseJsonFromText(stdout) || parseJsonFromText(stderr);
  const items = Array.isArray(parsed) ? parsed : [];
  const staleBuilds = items.filter((item) => {
    const status = normalizeExpoStatus(item?.status);
    return status === 'queued' || status === 'in-queue';
  });

  await Promise.all(staleBuilds.map((item) => cancelExpoBuildById({ projectDir, buildId: item.id, env })));
}

function normalizeExpoBuildPayload(payload, fallbackMessage) {
  const value = Array.isArray(payload) ? payload[0] : payload;
  if (typeof value === 'string') {
    return {
      buildId: extractUuid(value),
      status: 'in-queue',
      message: fallbackMessage,
      buildDetailsUrl: null,
      artifactUrl: null,
      raw: value
    };
  }

  const artifacts = value?.artifacts || {};
  const buildDetailsUrl = value?.webUrl || value?.buildDetailsUrl || value?.url || null;
  const artifactUrl =
    artifacts?.buildUrl ||
    artifacts?.applicationArchiveUrl ||
    value?.artifacts?.url ||
    value?.buildArtifactUrl ||
    null;

  return {
    buildId: value?.id || extractUuid(value?.logFiles?.[0]) || null,
    status: normalizeExpoStatus(value?.status),
    message: value?.message || fallbackMessage || null,
    buildDetailsUrl,
    artifactUrl,
    raw: value
  };
}

async function enrichBuildFromList({ existing, config, projectDir }) {
  const env = {
    ...process.env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EAS_NO_VCS: '1'
  };

  const args = [
    'eas-cli@latest',
    'build:list',
    '--json',
    '--platform',
    'android',
    '--build-profile',
    config.profile,
    '--limit',
    '10'
  ];

  const { stdout, stderr, code } = await runCommand(getNpxCommand(), getNpxArgs(args), projectDir, env);
  if (code !== 0) {
    return {
      ...existing,
      message: stderr.trim() || existing.message
    };
  }

  const parsed = parseJsonFromText(stdout) || parseJsonFromText(stderr);
  const items = Array.isArray(parsed) ? parsed : [];
  const match = findBestBuildMatch(items, existing.startedAt);
  if (!match) return existing;

  const normalized = normalizeExpoBuildPayload(match, null);
  return {
    ...existing,
    ...normalized,
    message: normalized.message || humanizeExpoStatus(normalized.status, config.label, normalized.raw),
    updatedAt: new Date().toISOString()
  };
}

async function cancelExpoBuildById({ projectDir, buildId, env }) {
  if (!buildId) return;
  const args = ['eas-cli@latest', 'build:cancel', buildId, '--non-interactive'];
  await runCommand(getNpxCommand(), getNpxArgs(args), projectDir, env);
}

function findBestBuildMatch(items, startedAt) {
  const started = startedAt ? new Date(startedAt).getTime() : 0;
  const sorted = [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return sorted.find((item) => new Date(item.createdAt).getTime() >= started - 60000) || sorted[0] || null;
}

function humanizeExpoStatus(status, label, raw) {
  const value = normalizeExpoStatus(status);
  if (value === 'new' || value === 'queued' || value === 'in-queue') {
    const queuePosition = raw?.queuePosition;
    const waitSeconds = raw?.estimatedWaitTimeLeftSeconds;
    if (Number.isFinite(queuePosition) && Number.isFinite(waitSeconds)) {
      return `${label} is queued on Expo. Queue position ${queuePosition}, about ${formatWaitTime(waitSeconds)} left.`;
    }
    if (Number.isFinite(queuePosition)) {
      return `${label} is queued on Expo. Queue position ${queuePosition}.`;
    }
    return `${label} is queued on Expo. This usually takes a few minutes.`;
  }
  if (value === 'in-progress') {
    return `${label} is building on Expo now.`;
  }
  if (value === 'finished') {
    return `${label} is ready to download.`;
  }
  if (value === 'errored' || value === 'failed') {
    return `${label} failed on Expo.`;
  }
  return null;
}

function formatWaitTime(seconds) {
  const totalMinutes = Math.max(1, Math.round(Number(seconds) / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

async function maybeCopyGoogleServicesFile(projectDir) {
  const source = process.env.ANDROID_GOOGLE_SERVICES_JSON_PATH;
  if (!source) return;
  const target = path.join(projectDir, 'google-services.json');
  await fs.copyFile(source, target);
}

function extractUuidFromBuild(build) {
  return extractUuid(build?.raw) || extractUuid(build?.buildDetailsUrl) || extractUuid(build?.logs);
}
