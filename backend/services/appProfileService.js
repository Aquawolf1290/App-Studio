import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');
const dataDir = path.join(projectRoot, 'backend', 'data');
const registryPath = path.join(dataDir, 'app-profiles.json');

export async function allocateAppProfile({ url, appName, suggestedPackage }) {
  const registry = await readRegistry();
  const appKey = buildAppKey(url);
  const existing = registry.apps?.[appKey];

  const packageName = existing?.androidPackage || suggestedPackage || buildAndroidPackage(url, appName);
  const nextVersionCode = Math.max(Number(existing?.versionCode || 0) + 1, 1);
  const versionName = buildVersionName(nextVersionCode);

  const profile = {
    appKey,
    canonicalUrl: canonicalizeUrl(url),
    sourceHost: safeHostname(url),
    appName,
    slug: slugify(`${safeHostname(url)}-${appName}`),
    androidPackage: packageName,
    versionCode: nextVersionCode,
    versionName,
    releaseName: `${appName} ${versionName}`,
    updatedAt: new Date().toISOString(),
    signing: existing?.signing || null
  };

  registry.apps[appKey] = profile;
  await writeRegistry(registry);
  return profile;
}

export async function saveAppProfile(profile) {
  if (!profile?.appKey) return profile;
  const registry = await readRegistry();
  registry.apps[profile.appKey] = {
    ...(registry.apps[profile.appKey] || {}),
    ...profile,
    updatedAt: new Date().toISOString()
  };
  await writeRegistry(registry);
  return registry.apps[profile.appKey];
}

export async function getAppProfileByKey(appKey) {
  const registry = await readRegistry();
  return registry.apps?.[appKey] || null;
}

export function sanitizeAppProfile(profile) {
  if (!profile) return null;
  const signing = profile.signing
    ? {
        generated: Boolean(profile.signing.generated),
        createdAt: profile.signing.createdAt || null,
        storeFile: profile.signing.storeFile || null
      }
    : null;

  return {
    ...profile,
    signing
  };
}

function buildAppKey(url) {
  return crypto.createHash('sha1').update(canonicalizeUrl(url)).digest('hex');
}

function canonicalizeUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}`;
  } catch {
    return String(url || '').trim().toLowerCase();
  }
}

function buildVersionName(versionCode) {
  const build = Math.max(Number(versionCode || 1), 1);
  return `1.0.${build}`;
}

async function readRegistry() {
  try {
    return JSON.parse(await fs.readFile(registryPath, 'utf8'));
  } catch {
    return { apps: {} };
  }
}

async function writeRegistry(registry) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(registryPath, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
}

function buildAndroidPackage(url, appName) {
  const host = safeHostname(url)
    .split('.')
    .filter(Boolean)
    .map((part) => part.replace(/[^a-z0-9]/gi, '').toLowerCase())
    .filter(Boolean);

  const reversedHost = host.reverse().map((part) => normalizePackageSegment(part));
  const appPart = normalizePackageSegment(slugify(appName).replace(/-/g, ''));
  const parts = [...reversedHost, appPart].filter(Boolean);
  return parts.join('.') || 'com.generated.app';
}

function normalizePackageSegment(value) {
  const cleaned = String(value || '').replace(/[^a-z0-9_]/g, '');
  if (!cleaned) return 'app';
  if (!/^[a-z]/.test(cleaned)) return `a${cleaned}`;
  return cleaned;
}

function slugify(value) {
  return String(value || 'generated-app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'generated-app';
}

function safeHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'generated.app';
  }
}
