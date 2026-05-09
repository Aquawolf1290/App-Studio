import fs from 'node:fs/promises';
import path from 'node:path';
import axios from 'axios';
import sharp from 'sharp';

const USER_AGENT = 'AIWebsiteToAppBot/1.0 (+https://example.com/bot)';

export async function generateBrandAssets({ analysis, structure, appProfile, mobileDir, pwaDir, storeDir }) {
  const brandName = analysis.branding?.siteName || structure.appName || appProfile?.appName || 'Generated App';
  const primaryColor = normalizeColor(analysis.branding?.themeColor) || normalizeColor(structure.theme?.primary) || '#2563eb';
  const backgroundColor = normalizeColor(structure.theme?.background) || '#ffffff';
  const textColor = normalizeColor(structure.theme?.text) || '#172033';
  const source = await resolveBrandSource(analysis);

  const markBuffer = source?.buffer
    ? await createMarkFromSource(source.buffer)
    : await renderFallbackMark({ brandName, primaryColor, textColor });

  const iconBuffer = await composeAppIcon({ markBuffer, backgroundColor, primaryColor, size: 1024 });
  const adaptiveForegroundBuffer = await composeTransparentMark({ markBuffer, size: 1024 });
  const splashImageBuffer = await composeSplashImage({ markBuffer, size: 1024 });
  const pwa192Buffer = await sharp(iconBuffer).resize(192, 192).png().toBuffer();
  const pwa512Buffer = await sharp(iconBuffer).resize(512, 512).png().toBuffer();
  const featureGraphicBuffer = await composeFeatureGraphic({
    markBuffer,
    brandName,
    primaryColor,
    backgroundColor,
    textColor
  });

  await writeBinary(path.join(mobileDir, 'assets', 'icon.png'), iconBuffer);
  await writeBinary(path.join(mobileDir, 'assets', 'adaptive-foreground.png'), adaptiveForegroundBuffer);
  await writeBinary(path.join(mobileDir, 'assets', 'splash-icon.png'), splashImageBuffer);
  await writeBinary(path.join(pwaDir, 'icons', 'icon-192.png'), pwa192Buffer);
  await writeBinary(path.join(pwaDir, 'icons', 'icon-512.png'), pwa512Buffer);
  await writeBinary(path.join(storeDir, 'assets', 'icon-512.png'), pwa512Buffer);
  await writeBinary(path.join(storeDir, 'assets', 'feature-graphic.png'), featureGraphicBuffer);

  const metadata = {
    brandName,
    primaryColor,
    backgroundColor,
    textColor,
    sourceType: source?.type || 'generated-monogram',
    sourceUrl: source?.url || null,
    generatedAt: new Date().toISOString(),
    outputs: {
      mobileIcon: 'assets/icon.png',
      adaptiveForeground: 'assets/adaptive-foreground.png',
      splashImage: 'assets/splash-icon.png',
      pwa192: 'icons/icon-192.png',
      pwa512: 'icons/icon-512.png',
      storeIcon: 'assets/icon-512.png',
      featureGraphic: 'assets/feature-graphic.png'
    }
  };

  await fs.writeFile(
    path.join(storeDir, 'branding.json'),
    `${JSON.stringify(metadata, null, 2)}\n`,
    'utf8'
  );

  return metadata;
}

async function resolveBrandSource(analysis) {
  const candidates = [
    { url: analysis.branding?.iconUrl, type: 'icon' },
    { url: analysis.branding?.logoUrl, type: 'logo' },
    { url: analysis.branding?.ogImageUrl, type: 'og-image' }
  ].filter((entry) => entry.url);

  const expanded = [];
  const seen = new Set();
  for (const candidate of candidates) {
    for (const url of expandCandidateUrls(candidate.url)) {
      const key = `${candidate.type}:${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      expanded.push({ ...candidate, url });
    }
  }

  let best = null;
  for (const candidate of expanded) {
    try {
      const response = await axios.get(candidate.url, {
        timeout: 15000,
        responseType: 'arraybuffer',
        headers: { 'User-Agent': USER_AGENT }
      });
      const buffer = Buffer.from(response.data);
      const metadata = await sharp(buffer).metadata();
      const scored = {
        ...candidate,
        buffer,
        metadata,
        score: scoreCandidate(candidate.type, metadata)
      };
      if (!best || scored.score > best.score) {
        best = scored;
      }
    } catch {
      // Try the next candidate.
    }
  }

  return best;
}

async function createMarkFromSource(sourceBuffer) {
  return sharp(sourceBuffer)
    .resize(700, 700, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

async function composeAppIcon({ markBuffer, backgroundColor, primaryColor, size }) {
  const background = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: hexToRgba(backgroundColor)
    }
  })
    .png()
    .toBuffer();

  const ring = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    }
  })
    .composite([{
      input: Buffer.from(
        `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
          <rect x="${Math.round(size * 0.11)}" y="${Math.round(size * 0.11)}" width="${Math.round(size * 0.78)}" height="${Math.round(size * 0.78)}" rx="${Math.round(size * 0.22)}" fill="${primaryColor}" opacity="0.08" />
        </svg>`
      )
    }])
    .png()
    .toBuffer();

  return sharp(background)
    .composite([
      { input: ring },
      {
        input: await sharp(markBuffer)
          .resize(Math.round(size * 0.62), Math.round(size * 0.62), {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 }
          })
          .png()
          .toBuffer(),
        gravity: 'center'
      }
    ])
    .png()
    .toBuffer();
}

async function composeTransparentMark({ markBuffer, size }) {
  return sharp(markBuffer)
    .resize(Math.round(size * 0.7), Math.round(size * 0.7), {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .extend({
      top: Math.round(size * 0.15),
      bottom: Math.round(size * 0.15),
      left: Math.round(size * 0.15),
      right: Math.round(size * 0.15),
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .resize(size, size, { fit: 'fill' })
    .png()
    .toBuffer();
}

async function composeSplashImage({ markBuffer, size }) {
  return sharp(markBuffer)
    .resize(Math.round(size * 0.58), Math.round(size * 0.58), {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png()
    .toBuffer();
}

async function composeFeatureGraphic({ markBuffer, brandName, primaryColor, backgroundColor, textColor }) {
  const width = 1024;
  const height = 500;
  const textSvg = Buffer.from(
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${width}" height="${height}" rx="0" fill="${backgroundColor}" />
      <rect x="56" y="56" width="${width - 112}" height="${height - 112}" rx="36" fill="${primaryColor}" opacity="0.08" />
      <text x="360" y="214" font-size="58" font-family="Arial, sans-serif" font-weight="700" fill="${textColor}">${escapeXml(brandName)}</text>
      <text x="360" y="278" font-size="24" font-family="Arial, sans-serif" fill="${textColor}" opacity="0.75">Official Android app</text>
    </svg>`
  );

  const mark = await sharp(markBuffer)
    .resize(220, 220, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  return sharp(textSvg)
    .composite([{ input: mark, left: 92, top: 140 }])
    .png()
    .toBuffer();
}

async function renderFallbackMark({ brandName, primaryColor, textColor }) {
  const initials = getInitials(brandName);
  const svg = Buffer.from(
    `<svg width="700" height="700" viewBox="0 0 700 700" xmlns="http://www.w3.org/2000/svg">
      <rect width="700" height="700" rx="180" fill="${primaryColor}" />
      <text x="350" y="405" text-anchor="middle" font-size="248" font-family="Arial, sans-serif" font-weight="700" fill="#ffffff">${escapeXml(initials)}</text>
      <rect x="88" y="542" width="524" height="16" rx="8" fill="#ffffff" opacity="0.28" />
      <rect x="160" y="582" width="380" height="12" rx="6" fill="#ffffff" opacity="0.18" />
    </svg>`
  );

  return sharp(svg)
    .png()
    .toBuffer();
}

function getInitials(name) {
  const parts = String(name || '')
    .replace(/[^a-z0-9 ]/gi, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (!parts.length) return 'A';
  return parts.map((part) => part[0].toUpperCase()).join('');
}

async function writeBinary(target, buffer) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
}

function normalizeColor(value) {
  const color = String(value || '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : null;
}

function hexToRgba(value) {
  const hex = String(value || '#ffffff').replace('#', '');
  const normalized = hex.length === 3
    ? hex.split('').map((part) => part + part).join('')
    : hex.padEnd(6, 'f').slice(0, 6);
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
    alpha: 1
  };
}

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function expandCandidateUrls(url) {
  const original = String(url || '').trim();
  if (!original) return [];

  const values = [original];
  try {
    const parsed = new URL(original);
    if (parsed.searchParams.has('width') || parsed.searchParams.has('height')) {
      parsed.searchParams.delete('width');
      parsed.searchParams.delete('height');
      parsed.searchParams.delete('crop');
      values.unshift(parsed.toString());
    }
  } catch {
    return values;
  }

  return [...new Set(values)];
}

function scoreCandidate(type, metadata) {
  const width = Number(metadata?.width || 0);
  const height = Number(metadata?.height || 0);
  const area = width * height;
  if (!area) return 0;

  const aspect = width / Math.max(height, 1);
  let score = area;
  if (type === 'logo') score += 2_500_000;
  if (type === 'icon') score += 1_800_000;
  if (type === 'og-image') score += 600_000;
  if (Math.min(width, height) < 128) score -= 2_000_000;
  if (metadata?.pages && metadata.pages > 1) score -= 2_200_000;
  if (aspect > 4 || aspect < 0.25) score -= 800_000;
  if (Math.abs(1 - aspect) < 0.2) score += 650_000;
  if (metadata?.format === 'svg') score += 1_500_000;
  return score;
}
