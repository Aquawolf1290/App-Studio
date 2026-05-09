const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || getDefaultApiBaseUrl();

function getDefaultApiBaseUrl() {
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:4000`;
  }

  return 'http://localhost:4000';
}

async function request(path, body) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Request failed');
  }
  return payload;
}

export function createChallenge(url) {
  return request('/api/verification/challenge', { url });
}

export function verifySite({ url, token, method }) {
  return request('/api/verification/verify', { url, token, method });
}

export function convertSite({ url, verificationToken, buildAndroid, buildAndroidType, builderConfig }) {
  return request('/api/convert', { url: normalizePublicUrl(url), verificationToken, buildAndroid, buildAndroidType, builderConfig });
}

export function getPreviewUrl(url) {
  const normalizedUrl = normalizePublicUrl(url);
  if (shouldUseDirectPreview(normalizedUrl)) return normalizedUrl;
  return `${API_BASE_URL}/api/preview?url=${encodeURIComponent(normalizedUrl)}`;
}

export function normalizePublicUrl(url) {
  return String(url || '').trim().replace(/;jsessionid=[^/?#]+/i, '');
}

export function shouldUseDirectPreview(url) {
  try {
    const parsed = new URL(normalizePublicUrl(url));
    return parsed.hostname.includes('nietcloud.niet.co.in') || /login|signin|portal|erp/i.test(parsed.pathname);
  } catch {
    return false;
  }
}



export function startAndroidBuild(jobId, type) {
  return request('/api/android/build', { jobId, type });
}

export async function getAndroidStatus(jobId) {
  const response = await fetch(`${API_BASE_URL}/api/android/status/${jobId}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not load Android build status');
  }
  return payload;
}

export async function getAndroidSystem() {
  const response = await fetch(`${API_BASE_URL}/api/android/system`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'Could not load Android build system');
  }
  return payload;
}
