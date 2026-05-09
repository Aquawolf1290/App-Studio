import { Router, raw, urlencoded } from 'express';
import axios from 'axios';
import * as cheerio from 'cheerio';
import dns from 'node:dns/promises';
import { randomUUID } from 'node:crypto';
import net from 'node:net';

const router = Router();
const previewSessions = new Map();
const PREVIEW_SESSION_COOKIE = '__preview_session';

router.get('/preview', async (req, res, next) => {
  try {
    const targetUrl = normalizePreviewUrl(req.query.url);
    await assertPublicTarget(targetUrl, req);
    const cookieHeader = getPreviewCookieHeader(targetUrl, req, res);

    const response = await axios.get(targetUrl.href, {
      responseType: 'text',
      timeout: 18000,
      maxRedirects: 5,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...(cookieHeader ? { cookie: cookieHeader } : {})
      },
      validateStatus: (status) => status >= 200 && status < 400
    });
    persistPreviewCookies(targetUrl, response.headers['set-cookie'], req, res);

    const contentType = String(response.headers['content-type'] || '');
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return res.type('html').send(renderPreviewMessage(targetUrl.href, 'This URL did not return an HTML page.'));
    }

    const blockedReason = detectPreviewBlockReason(response.data);
    if (blockedReason) {
      return res.type('html').send(renderPreviewMessage(targetUrl.href, blockedReason));
    }

    const previewOrigin = `${req.protocol}://${req.get('host')}`;
    const html = preparePreviewHtml(response.data, targetUrl.href, previewOrigin);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.removeHeader('x-frame-options');
    res.removeHeader('content-security-policy');
    return res.send(html);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).type('html').send(renderPreviewMessage(req.query.url, err.message || 'The preview could not load this site.'));
    }
    return res.status(502).type('html').send(renderPreviewMessage(req.query.url, 'The preview could not load this site.'));
  }
});

router.get('/preview-asset', async (req, res, next) => {
  try {
    const targetUrl = normalizePreviewUrl(req.query.url);
    const previewOrigin = `${req.protocol}://${req.get('host')}`;
    await assertPublicTarget(targetUrl, req);
    const cookieHeader = getPreviewCookieHeader(targetUrl, req, res);

    const response = await axios.get(targetUrl.href, {
      responseType: 'arraybuffer',
      timeout: 18000,
      maxRedirects: 5,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
        accept: '*/*',
        ...(cookieHeader ? { cookie: cookieHeader } : {})
      },
      validateStatus: (status) => status >= 200 && status < 400
    });
    persistPreviewCookies(targetUrl, response.headers['set-cookie'], req, res);

    const contentType = String(response.headers['content-type'] || 'application/octet-stream');
    res.setHeader('content-type', contentType);
    res.setHeader('cache-control', 'public, max-age=300');
    res.removeHeader('x-frame-options');
    res.removeHeader('content-security-policy');

    if (isTextAsset(contentType, targetUrl.pathname)) {
      const original = Buffer.from(response.data).toString('utf8');
      return res.send(rewriteTextAsset(original, targetUrl.href, contentType, previewOrigin));
    }

    return res.send(Buffer.from(response.data));
  } catch (err) {
    if (err.status) return next(err);
    return res.status(502).send('');
  }
});

router.all('/preview-request', raw({ type: '*/*', limit: '6mb' }), async (req, res) => {
  try {
    const targetUrl = normalizePreviewSubmitUrl(req);
    await assertPublicTarget(targetUrl, req);

    const method = String(req.method || 'GET').toUpperCase();
    const cookieHeader = getPreviewCookieHeader(targetUrl, req, res);
    const body = buildProxyRequestBody(req);
    const response = await axios({
      url: targetUrl.href,
      method,
      timeout: 18000,
      maxRedirects: 5,
      responseType: 'arraybuffer',
      headers: {
        'user-agent':
          'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
        accept: req.get('accept') || '*/*',
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...forwardRequestHeaders(req)
      },
      data: method === 'GET' || method === 'HEAD' ? undefined : body,
      validateStatus: (status) => status >= 200 && status < 400
    });

    persistPreviewCookies(targetUrl, response.headers['set-cookie'], req, res);

    const contentType = String(response.headers['content-type'] || 'application/octet-stream');
    res.setHeader('content-type', contentType);
    res.setHeader('cache-control', 'no-store');
    res.removeHeader('x-frame-options');
    res.removeHeader('content-security-policy');
    return res.send(Buffer.from(response.data));
  } catch (err) {
    if (err.response?.data) {
      const contentType = String(err.response.headers?.['content-type'] || 'application/octet-stream');
      res.status(err.response.status || 502);
      res.setHeader('content-type', contentType);
      return res.send(Buffer.from(err.response.data));
    }
    return res.status(err.status || 502).json({ error: err.message || 'Preview request failed.' });
  }
});

router.all('/preview-submit', urlencoded({ extended: true }), async (req, res) => {
  try {
    const targetUrl = normalizePreviewSubmitUrl(req);
    await assertPublicTarget(targetUrl, req);

    const method = String(req.method || 'POST').toUpperCase();
    const cookieHeader = getPreviewCookieHeader(targetUrl, req, res);
    const payload = flattenFormBody(req.body || {});
    const response = await axios({
      url: targetUrl.href,
      method,
      timeout: 18000,
      maxRedirects: 5,
      responseType: 'text',
      headers: {
        'user-agent':
          'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...(method !== 'GET' ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
      },
      data: method === 'GET' ? undefined : new URLSearchParams(payload).toString(),
      validateStatus: (status) => status >= 200 && status < 400
    });

    persistPreviewCookies(targetUrl, response.headers['set-cookie'], req, res);

    const finalUrl = response.request?.res?.responseUrl || targetUrl.href;
    const contentType = String(response.headers['content-type'] || '');
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      const previewOrigin = `${req.protocol}://${req.get('host')}`;
      const fallbackUrl = inferPostSubmitReturnUrl(finalUrl, req, targetUrl);
      return res.type('html').send(renderPreviewRedirectMessage(toPreviewDocumentUrl(previewOrigin, fallbackUrl), 'Completing action in preview...'));
    }

    const previewOrigin = `${req.protocol}://${req.get('host')}`;
    const blockedReason = detectPreviewBlockReason(response.data);
    if (blockedReason) {
      return res.type('html').send(renderPreviewMessage(finalUrl, blockedReason));
    }

    const html = preparePreviewHtml(response.data, finalUrl, previewOrigin);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.removeHeader('x-frame-options');
    res.removeHeader('content-security-policy');
    return res.send(html);
  } catch (err) {
    return res.status(err.status || 502).type('html').send(renderPreviewMessage(req.query.url, err.message || 'The form action could not be completed in preview.'));
  }
});

function normalizePreviewUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (!['http:', 'https:'].includes(url.protocol)) {
      const err = new Error('Preview supports only http and https URLs.');
      err.status = 400;
      throw err;
    }
    return url;
  } catch (err) {
    if (err.status) throw err;
    const invalid = new Error('Invalid preview URL.');
    invalid.status = 400;
    throw invalid;
  }
}

async function assertPublicTarget(url, req) {
  const addresses = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length) return;

  if (addresses.some((entry) => isPrivateAddress(entry.address))) {
    if (allowPrivatePreview(url, req)) return;
    const err = new Error('Preview cannot load private network addresses.');
    err.status = 400;
    throw err;
  }
}

function allowPrivatePreview(url, req) {
  if (process.env.ALLOW_PRIVATE_PREVIEW === 'false') return false;
  if (isPrivateHostname(url.hostname)) return true;
  const requester = String(req?.ip || req?.socket?.remoteAddress || '').trim();
  return isPrivateAddress(requester.replace(/^::ffff:/, ''));
}

function isPrivateAddress(address) {
  if (address === 'localhost') return true;
  if (net.isIP(address) === 6) {
    return address === '::1' || address.startsWith('fc') || address.startsWith('fd') || address.startsWith('fe80:');
  }

  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return false;
  const [a, b] = parts;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    a === 0
  );
}

function preparePreviewHtml(html, sourceUrl, previewOrigin) {
  const $ = cheerio.load(html, { decodeEntities: false });
  const head = $('head');
  const baseHref = new URL(sourceUrl).href;

  $('meta[http-equiv="content-security-policy"], meta[http-equiv="Content-Security-Policy"]').remove();
  $('script[src$=".css"], script[src*=".css?"]').remove();
  if (!$('base').length) {
    head.prepend(`<base href="${escapeHtml(baseHref)}">`);
  }

  rewriteHtmlAssetAttributes($, sourceUrl, previewOrigin);
  rewriteHtmlNavigationAttributes($, sourceUrl, previewOrigin);
  rewriteInlineModuleScripts($, sourceUrl, previewOrigin);
  injectPreviewRuntime($, sourceUrl, previewOrigin);
  moveModuleScriptsAfterClassicScripts($);

  let viewport = $('meta[name="viewport"]');
  if (!viewport.length) {
    head.append('<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes">');
  } else {
    viewport.attr('content', 'width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes');
  }

  head.append(`<style>
    html, body {
      width: 100% !important;
      min-width: 0 !important;
      max-width: 100% !important;
      overflow-x: hidden !important;
      -webkit-text-size-adjust: 100%;
    }
    body * { max-width: 100vw; }
    img, video, canvas, svg, table, iframe { max-width: 100% !important; height: auto; }
    .container, .container-fluid, .row, [class*="col-"] { max-width: 100% !important; }
  </style>`);

  return $.html();
}

function detectPreviewBlockReason(html) {
  const source = String(html || '');
  if (!source) return '';
  const normalized = source.toLowerCase();

  const wafChallenge =
    source.includes('AwsWafIntegration') ||
    source.includes('challenge-container') ||
    source.includes('token.awswaf.com');
  if (wafChallenge) {
    return 'This site is protected by an anti-bot challenge, so fallback preview cannot render it inside the builder.';
  }

  const captchaChallenge =
    /verify that you'?re not a robot/i.test(source) ||
    /enable javascript and then reload the page/i.test(source) ||
    normalized.includes('<noscript><h1>javascript is disabled</h1>') ||
    normalized.includes('cf-challenge') ||
    normalized.includes('g-recaptcha') && normalized.includes('blocked');
  if (captchaChallenge) {
    return 'This site requires a robot or JavaScript verification step before it can be previewed here.';
  }

  const accessDenied =
    /access denied/i.test(source) ||
    /request blocked/i.test(source) ||
    /forbidden/i.test(source);
  if (accessDenied) {
    return 'This site is blocking automated preview requests from the builder.';
  }

  return '';
}

function injectPreviewRuntime($, sourceUrl, previewOrigin) {
  const body = $('body');
  const target = body.length ? body : $('head');
  const privateHostnameCheck = isPrivateHostname.toString();
  const allowPrivatePreview = process.env.ALLOW_PRIVATE_PREVIEW !== 'false';
  const runtime = `
<script>
(function() {
  var previewBase = ${JSON.stringify(sourceUrl)};
  var previewOrigin = ${JSON.stringify(previewOrigin)};
  var allowPrivatePreview = ${JSON.stringify(allowPrivatePreview)};
  var isPrivateHostname = ${privateHostnameCheck};
  function shouldBypassPreviewProxy(value) {
    if (allowPrivatePreview) return false;
    try {
      var parsed = typeof value === 'string' ? new URL(value) : value;
      return isPrivateHostname(parsed.hostname);
    } catch (error) {
      return false;
    }
  }
  function shouldProxy(value) {
    return value && typeof value === 'string' && !/^(data:|blob:|mailto:|tel:|#)/i.test(value);
  }
  function toPreviewUrl(value) {
    try {
      if (!shouldProxy(value)) return value;
      var absolute = new URL(value, previewBase);
      if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return value;
      if (shouldBypassPreviewProxy(absolute.href)) return absolute.href;
      return previewOrigin + '/api/preview-asset?url=' + encodeURIComponent(absolute.href);
    } catch (error) {
      return value;
    }
  }
  function toPreviewRequestUrl(value) {
    try {
      if (!shouldProxy(value)) return value;
      var absolute = new URL(value, previewBase);
      if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return value;
      if (shouldBypassPreviewProxy(absolute.href)) return absolute.href;
      return previewOrigin + '/api/preview-request?url=' + encodeURIComponent(absolute.href);
    } catch (error) {
      return value;
    }
  }
  function toPreviewDocumentUrl(value) {
    try {
      if (!shouldProxy(value)) return value;
      var absolute = new URL(value, previewBase);
      if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return value;
      if (shouldBypassPreviewProxy(absolute.href)) return absolute.href;
      return previewOrigin + '/api/preview?url=' + encodeURIComponent(absolute.href);
    } catch (error) {
      return value;
    }
  }
  function toPreviewSubmitUrl(value) {
    try {
      if (!value) value = previewBase;
      if (!shouldProxy(value)) return value;
      var absolute = new URL(value, previewBase);
      if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') return value;
      if (shouldBypassPreviewProxy(absolute.href)) return absolute.href;
      return previewOrigin + '/api/preview-submit?url=' + encodeURIComponent(absolute.href);
    } catch (error) {
      return value;
    }
  }
  document.addEventListener('click', function(event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link) return;
    var href = link.getAttribute('href');
    if (!shouldProxy(href)) return;
    if (link.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    var destination = toPreviewDocumentUrl(href);
    if (shouldBypassPreviewProxy(destination)) {
      window.top.location.href = destination;
      return;
    }
    window.location.href = destination;
  }, true);
  document.addEventListener('submit', function(event) {
    var form = event.target;
    if (!form || !form.getAttribute) return;
    var action = form.getAttribute('action') || previewBase;
    var method = String(form.getAttribute('method') || 'get').trim().toLowerCase();
    if (!shouldProxy(action)) return;
    var destination = toPreviewSubmitUrl(action);
    if (shouldBypassPreviewProxy(destination)) {
      form.setAttribute('action', destination);
      form.setAttribute('target', '_top');
      return;
    }
    form.setAttribute('action', destination);
    form.removeAttribute('target');
    form.setAttribute('method', method === 'get' ? 'get' : 'post');
  }, true);
  function patchJQueryAjax() {
    if (!window.jQuery || !window.jQuery.ajax) return false;
    var nativeAjax = window.jQuery.ajax;
    window.jQuery.ajax = function(urlOrOptions, options) {
      if (typeof urlOrOptions === 'string') {
        arguments[0] = toPreviewRequestUrl(urlOrOptions);
        return nativeAjax.apply(this, arguments);
      }
      if (urlOrOptions && typeof urlOrOptions === 'object' && urlOrOptions.url) {
        urlOrOptions = Object.assign({}, urlOrOptions, { url: toPreviewRequestUrl(urlOrOptions.url) });
        return nativeAjax.call(this, urlOrOptions, options);
      }
      return nativeAjax.apply(this, arguments);
    };
    return true;
  }
  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function(input, init) {
      if (typeof input === 'string') {
        return nativeFetch.call(this, toPreviewRequestUrl(input), init);
      }
      if (input && input.url) {
        var nextUrl = toPreviewRequestUrl(input.url);
        if (typeof Request !== 'undefined' && input instanceof Request) {
          return nativeFetch.call(this, new Request(nextUrl, input), init);
        }
        return nativeFetch.call(this, nextUrl, init);
      }
      return nativeFetch.call(this, input, init);
    };
  }
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    arguments[1] = toPreviewRequestUrl(url);
    return nativeOpen.apply(this, arguments);
  };
  if (!patchJQueryAjax()) {
    var tries = 0;
    var timer = setInterval(function() {
      tries += 1;
      if (patchJQueryAjax() || tries > 40) clearInterval(timer);
    }, 50);
  }
})();
</script>`;
  target.append(runtime);
}

function rewriteHtmlAssetAttributes($, sourceUrl, previewOrigin) {
  const assetSelectors = [
    ['script[src]', 'src'],
    ['link[href]', 'href'],
    ['img[src]', 'src'],
    ['source[src]', 'src'],
    ['video[src]', 'src'],
    ['audio[src]', 'src']
  ];

  for (const [selector, attr] of assetSelectors) {
    $(selector).each((_, element) => {
      const current = $(element).attr(attr);
      const absolute = resolvePreviewUrl(current, sourceUrl);
      if (!absolute) return;
      if (shouldBypassPreviewProxy(absolute)) {
        $(element).attr(attr, absolute);
        return;
      }
      $(element).attr(attr, toPreviewAssetUrl(previewOrigin, absolute));
    });
  }
}

function rewriteHtmlNavigationAttributes($, sourceUrl, previewOrigin) {
  $('a[href]').each((_, element) => {
    const current = $(element).attr('href');
    const absolute = resolvePreviewUrl(current, sourceUrl);
    if (!absolute) return;
    if (shouldBypassPreviewProxy(absolute)) {
      $(element).attr('href', absolute);
      $(element).attr('target', '_top');
      return;
    }
    $(element).attr('href', toPreviewDocumentUrl(previewOrigin, absolute));
  });

  $('form').each((_, element) => {
    const current = $(element).attr('action') || sourceUrl;
    const absolute = resolvePreviewUrl(current, sourceUrl);
    if (!absolute) return;
    if (shouldBypassPreviewProxy(absolute)) {
      $(element).attr('action', absolute);
      $(element).attr('target', '_top');
      return;
    }

    const method = String($(element).attr('method') || 'get').trim().toLowerCase();
    $(element).attr('action', toPreviewSubmitUrl(previewOrigin, absolute));
    $(element).attr('method', method === 'get' ? 'get' : 'post');
    $(element).removeAttr('target');
  });
}

function rewriteInlineModuleScripts($, sourceUrl, previewOrigin) {
  $('script[type="module"]:not([src])').each((_, element) => {
    const script = $(element);
    script.text(rewriteTextAsset(script.html() || '', sourceUrl, 'text/javascript', previewOrigin));
  });
}

function moveModuleScriptsAfterClassicScripts($) {
  const body = $('body');
  if (!body.length) return;

  $('head script[type="module"]').each((_, element) => {
    const script = $(element);
    script.remove();
    body.append(script);
  });
}

function rewriteTextAsset(text, sourceUrl, contentType, previewOrigin) {
  if (contentType.includes('javascript') || sourceUrl.endsWith('.js')) {
    return text
      .replace(/(from\s*['"])([^'"]+)(['"])/g, (_match, start, specifier, end) => {
        const absolute = resolvePreviewUrl(specifier, sourceUrl);
        return shouldProxyImport(specifier, absolute) ? `${start}${toPreviewAssetUrl(previewOrigin, absolute)}${end}` : `${start}${specifier}${end}`;
      })
      .replace(/(import\s*['"])([^'"]+)(['"])/g, (_match, start, specifier, end) => {
        const absolute = resolvePreviewUrl(specifier, sourceUrl);
        return shouldProxyImport(specifier, absolute) ? `${start}${toPreviewAssetUrl(previewOrigin, absolute)}${end}` : `${start}${specifier}${end}`;
      });
  }

  if (contentType.includes('css') || sourceUrl.endsWith('.css')) {
    return text.replace(/url\((['"]?)([^'")]+)\1\)/g, (_match, quote, specifier) => {
      const absolute = resolvePreviewUrl(specifier, sourceUrl);
      return absolute ? `url(${quote}${toPreviewAssetUrl(previewOrigin, absolute)}${quote})` : `url(${quote}${specifier}${quote})`;
    });
  }

  return text;
}

function shouldProxyImport(specifier, absolute) {
  if (!absolute) return false;
  return specifier.startsWith('/') || specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('http://') || specifier.startsWith('https://');
}

function isTextAsset(contentType, pathname) {
  return (
    contentType.includes('text/') ||
    contentType.includes('javascript') ||
    contentType.includes('json') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.svg')
  );
}

function resolvePreviewUrl(value, sourceUrl) {
  if (!value || value.startsWith('data:') || value.startsWith('blob:') || value.startsWith('mailto:') || value.startsWith('tel:')) {
    return null;
  }

  try {
    const url = new URL(value.trim(), sourceUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function toPreviewAssetUrl(previewOrigin, url) {
  if (shouldBypassPreviewProxy(url)) return url;
  return `${previewOrigin}/api/preview-asset?url=${encodeURIComponent(url)}`;
}

function toPreviewRequestUrl(previewOrigin, url) {
  if (shouldBypassPreviewProxy(url)) return url;
  return `${previewOrigin}/api/preview-request?url=${encodeURIComponent(url)}`;
}

function toPreviewDocumentUrl(previewOrigin, url) {
  if (shouldBypassPreviewProxy(url)) return url;
  return `${previewOrigin}/api/preview?url=${encodeURIComponent(url)}`;
}

function toPreviewSubmitUrl(previewOrigin, url) {
  if (shouldBypassPreviewProxy(url)) return url;
  return `${previewOrigin}/api/preview-submit?url=${encodeURIComponent(url)}`;
}

function shouldBypassPreviewProxy(value) {
  if (process.env.ALLOW_PRIVATE_PREVIEW !== 'false') return false;
  try {
    const parsed = typeof value === 'string' ? new URL(value) : value;
    return isPrivateHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function isPrivateHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1') return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return host.endsWith('.local');
}

function normalizePreviewSubmitUrl(req) {
  const targetUrl = normalizePreviewUrl(req.query.url);
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET') return targetUrl;

  const forwarded = new URL(targetUrl.href);
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key === 'url') continue;
    appendUrlSearchValue(forwarded, key, value);
  }
  return forwarded;
}

function getPreviewCookieHeader(targetUrl, req, res) {
  const session = getPreviewSession(req, res);
  const hostCookies = session.cookies.get(targetUrl.hostname) || new Map();
  const cookiePairs = [];
  for (const [name, value] of hostCookies.entries()) {
    cookiePairs.push(`${name}=${value}`);
  }

  const sessionId = findSessionId(targetUrl.href) || findSessionIdFromPreviewReferer(req.get('referer'), targetUrl);
  if (sessionId && !hostCookies.has('JSESSIONID')) {
    cookiePairs.push(`JSESSIONID=${sessionId}`);
  }

  return cookiePairs.join('; ');
}

function persistPreviewCookies(targetUrl, setCookieHeaders, req, res) {
  const entries = Array.isArray(setCookieHeaders) ? setCookieHeaders : [];
  if (!entries.length) return;

  const session = getPreviewSession(req, res);
  let hostCookies = session.cookies.get(targetUrl.hostname);
  if (!hostCookies) {
    hostCookies = new Map();
    session.cookies.set(targetUrl.hostname, hostCookies);
  }

  for (const entry of entries) {
    const [pair] = String(entry || '').split(';');
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex <= 0) continue;
    const name = pair.slice(0, separatorIndex).trim();
    const value = pair.slice(separatorIndex + 1).trim();
    if (!name) continue;
    hostCookies.set(name, value);
  }
}

function getPreviewSession(req, res) {
  const cookies = parseRequestCookies(req.get('cookie'));
  const existing = cookies[PREVIEW_SESSION_COOKIE];
  if (existing && previewSessions.has(existing)) {
    return previewSessions.get(existing);
  }

  const id = existing || randomUUID();
  const session = { id, cookies: new Map() };
  previewSessions.set(id, session);
  res.append('set-cookie', `${PREVIEW_SESSION_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax`);
  return session;
}

function parseRequestCookies(headerValue) {
  return String(headerValue || '')
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce((accumulator, entry) => {
      const separatorIndex = entry.indexOf('=');
      if (separatorIndex <= 0) return accumulator;
      const key = entry.slice(0, separatorIndex).trim();
      const value = entry.slice(separatorIndex + 1).trim();
      accumulator[key] = value;
      return accumulator;
    }, {});
}

function flattenFormBody(input, prefix = '', output = {}) {
  if (Array.isArray(input)) {
    input.forEach((value) => appendFlattenedValue(output, prefix, value));
    return output;
  }

  if (input && typeof input === 'object') {
    for (const [key, value] of Object.entries(input)) {
      const nextPrefix = prefix ? `${prefix}[${key}]` : key;
      flattenFormBody(value, nextPrefix, output);
    }
    return output;
  }

  if (prefix) appendFlattenedValue(output, prefix, input);
  return output;
}

function buildProxyRequestBody(req) {
  if (req.body == null) return undefined;
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return req.body;

  const contentType = String(req.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    return JSON.stringify(req.body);
  }
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return new URLSearchParams(flattenFormBody(req.body)).toString();
  }
  return JSON.stringify(req.body);
}

function forwardRequestHeaders(req) {
  const headers = {};
  const contentType = req.get('content-type');
  const xRequestedWith = req.get('x-requested-with');
  const xCsrfToken = req.get('x-csrf-token');

  if (contentType) headers['content-type'] = contentType;
  if (xRequestedWith) headers['x-requested-with'] = xRequestedWith;
  if (xCsrfToken) headers['x-csrf-token'] = xCsrfToken;

  return headers;
}

function appendFlattenedValue(output, key, value) {
  if (!key) return;
  const normalized = value == null ? '' : String(value);
  if (!(key in output)) {
    output[key] = normalized;
    return;
  }

  if (Array.isArray(output[key])) {
    output[key].push(normalized);
    return;
  }

  output[key] = [output[key], normalized];
}

function appendUrlSearchValue(url, key, value) {
  if (Array.isArray(value)) {
    value.forEach((entry) => url.searchParams.append(key, String(entry)));
    return;
  }
  url.searchParams.append(key, String(value ?? ''));
}

function findSessionId(value) {
  const match = String(value || '').match(/;jsessionid=([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : '';
}

function findSessionIdFromPreviewReferer(referer, targetUrl) {
  try {
    const parsed = new URL(referer || '');
    const source = parsed.searchParams.get('url');
    if (!source) return '';

    const sourceUrl = new URL(source);
    if (sourceUrl.hostname !== targetUrl.hostname) return '';
    return findSessionId(sourceUrl.href);
  } catch {
    return '';
  }
}

function inferPostSubmitReturnUrl(finalUrl, req, targetUrl) {
  const refererUrl = findSourceUrlFromPreviewReferer(req.get('referer'));
  if (refererUrl && refererUrl.hostname === targetUrl.hostname) {
    return refererUrl.href;
  }
  return finalUrl || targetUrl.href;
}

function findSourceUrlFromPreviewReferer(referer) {
  try {
    const parsed = new URL(referer || '');
    const source = parsed.searchParams.get('url');
    return source ? new URL(source) : null;
  } catch {
    return null;
  }
}

function renderPreviewMessage(url, message) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172033; background: #ffffff; text-align: center; }
      strong { display: block; margin-bottom: 8px; }
      p { margin: 0; color: #64748b; line-height: 1.45; }
    </style>
  </head>
  <body>
    <main>
      <strong>Preview unavailable</strong>
      <p>${escapeHtml(message)}</p>
      <p>${escapeHtml(String(url || ''))}</p>
    </main>
  </body>
</html>`;
}

function renderPreviewRedirectMessage(destination, message) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta http-equiv="refresh" content="0;url=${escapeHtml(destination)}">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172033; background: #ffffff; text-align: center; }
      strong { display: block; margin-bottom: 8px; }
      p { margin: 0; color: #64748b; line-height: 1.45; }
    </style>
  </head>
  <body>
    <main>
      <strong>Working inside preview</strong>
      <p>${escapeHtml(message)}</p>
    </main>
    <script>window.location.replace(${JSON.stringify(destination)});</script>
  </body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default router;
