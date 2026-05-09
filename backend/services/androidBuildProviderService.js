import path from 'node:path';

const PROVIDER_LABELS = {
  'local-gradle': 'Dedicated Android Worker',
  'expo-eas': 'Expo Cloud Builder'
};

export function resolveAndroidBuildProvider(type = 'apk') {
  const preferred = String(process.env.ANDROID_BUILD_PROVIDER || 'auto').trim().toLowerCase();
  const local = getLocalAndroidCapability(type);
  const expo = getExpoCapability();

  if (preferred === 'local-gradle' || preferred === 'local') {
    return local.available
      ? buildProviderResult('local-gradle', true, null, local)
      : buildProviderResult('local-gradle', false, local.reason, local);
  }

  if (preferred === 'expo-eas' || preferred === 'expo') {
    return expo.available
      ? buildProviderResult('expo-eas', true, null, expo)
      : buildProviderResult('expo-eas', false, expo.reason, expo);
  }

  if (local.available) {
    return buildProviderResult('local-gradle', true, null, local);
  }

  if (expo.available) {
    return buildProviderResult('expo-eas', true, null, expo);
  }

  return buildProviderResult(
    'expo-eas',
    false,
    [local.reason, expo.reason].filter(Boolean).join(' '),
    { local, expo }
  );
}

export function getAndroidBuildSystemSummary() {
  const local = getLocalAndroidCapability('apk');
  const expo = getExpoCapability();
  const resolved = resolveAndroidBuildProvider('apk');
  return {
    preferred: String(process.env.ANDROID_BUILD_PROVIDER || 'auto').trim().toLowerCase(),
    activeProvider: resolved.name,
    activeLabel: resolved.label,
    available: resolved.available,
    reason: resolved.reason || null,
    providers: {
      localGradle: local,
      expoEas: expo
    }
  };
}

export function getProviderLabel(name) {
  return PROVIDER_LABELS[name] || name;
}

function buildProviderResult(name, available, reason, details) {
  return {
    name,
    label: getProviderLabel(name),
    available,
    reason,
    details
  };
}

function getLocalAndroidCapability(type) {
  const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || '';
  const javaHome = process.env.JAVA_HOME || '';
  const hasJava = Boolean(javaHome || process.env.Path?.toLowerCase().includes('java'));

  if (!sdkRoot) {
    return {
      available: false,
      reason: 'Set ANDROID_SDK_ROOT or ANDROID_HOME to enable the dedicated Android worker.',
      sdkRoot: null,
      javaHome: javaHome || null,
      supportsAab: false
    };
  }

  if (!hasJava) {
    return {
      available: false,
      reason: 'Java is required for the dedicated Android worker.',
      sdkRoot,
      javaHome: javaHome || null,
      supportsAab: false
    };
  }

  if (type === 'aab') {
    return {
      available: true,
      reason: null,
      sdkRoot,
      javaHome: javaHome || null,
      supportsAab: true
    };
  }

  return {
    available: true,
    reason: null,
    sdkRoot,
    javaHome: javaHome || null,
    supportsAab: true
  };
}

function getExpoCapability() {
  const token = process.env.EXPO_TOKEN;
  const owner = process.env.EXPO_OWNER;
  return {
    available: Boolean(token && owner),
    reason: token && owner ? null : 'Set EXPO_TOKEN and EXPO_OWNER to use the Expo fallback builder.',
    owner: owner || null
  };
}

export function buildLocalArtifactUrl({ publicBaseUrl, jobId, relativeArtifactPath }) {
  const normalized = String(relativeArtifactPath || '').replace(/\\/g, '/');
  return `${publicBaseUrl}/downloads/${jobId}/${normalized}`;
}

export function getLocalArtifactPath({ outputRoot, type }) {
  const fileName = type === 'aab' ? 'app-release.aab' : 'app-release.apk';
  return path.join(outputRoot, 'artifacts', type, fileName);
}
