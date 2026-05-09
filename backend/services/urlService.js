export function normalizeUrl(input) {
  const url = new URL(input);
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/$/, '');
}

export function assertHttpUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    const error = new Error('Invalid URL');
    error.status = 400;
    throw error;
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    const error = new Error('Only HTTP and HTTPS URLs are supported');
    error.status = 400;
    throw error;
  }

  return url;
}

export function toPascalCase(value) {
  return String(value || 'GeneratedApp')
    .replace(/https?:\/\//, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('')
    .slice(0, 40) || 'GeneratedApp';
}

export function deriveAppName({ url, title, brandingSiteName }) {
  const candidates = [
    brandingSiteName,
    extractTitleBrand(title),
    extractHostBrand(url)
  ]
    .map((value) => compactBrandName(value))
    .filter(Boolean);

  return candidates[0] || 'GeneratedApp';
}

function extractTitleBrand(title) {
  const raw = String(title || '').trim();
  if (!raw) return '';

  const primary = raw
    .split(/\s[-|:]\s|[|:]/)
    .map((part) => part.trim())
    .filter(Boolean)[0] || raw;

  return primary;
}

function extractHostBrand(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '');
    const label = host.split('.')[0] || host;
    return label.replace(/[-_]+/g, ' ');
  } catch {
    return '';
  }
}

function compactBrandName(value) {
  const cleaned = String(value || '')
    .replace(/^https?:\/\//i, '')
    .replace(/\.(com|in|net|org|co|io|app|ai|biz|info|me|us|uk)\b/gi, '')
    .replace(/[^a-zA-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const words = cleaned
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());

  const genericTailWords = new Set([
    'We',
    'App',
    'Apps',
    'Mobile',
    'Official',
    'Online',
    'Website',
    'Web',
    'Home',
    'Your',
    'The',
    'For',
    'And'
  ]);

  const trimmedWords = [];
  for (const word of words) {
    if (trimmedWords.length >= 1 && genericTailWords.has(word)) break;
    trimmedWords.push(word);
    if (trimmedWords.length >= 2) break;
  }

  const shortWords = trimmedWords.length ? trimmedWords : words.slice(0, 2);
  const shortName = shortWords.join('');

  if (shortName.length >= 3 && shortName.length <= 22) {
    return shortName;
  }

  const fallback = words.join('').slice(0, 22);
  return fallback || '';
}
