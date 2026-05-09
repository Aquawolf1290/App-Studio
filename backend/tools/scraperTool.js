import axios from 'axios';
import * as cheerio from 'cheerio';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';

const USER_AGENT = 'AIWebsiteToAppBot/2.0 (+https://example.com/bot)';
const MAX_CRAWLED_PAGES = 4;

export const scraperTool = new DynamicStructuredTool({
  name: 'website_scraper',
  description: 'Crawls a website, extracts DOM structure, and produces a native-app oriented schema.',
  schema: z.object({ url: z.string().url() }),
  func: async ({ url }) => JSON.stringify(await scrapeWebsite(url))
});

export async function scrapeWebsite(url) {
  const warnings = [];
  const homeResponse = await fetchPage(url);
  if (!homeResponse.html) {
    warnings.push(`Scrape failed: ${homeResponse.error || 'Unknown error'}`);
    return fallbackAnalysis(url, warnings);
  }

  const home$ = cheerio.load(homeResponse.html);
  const title = clean(home$('title').first().text()) || hostname(url);
  const metaDescription =
    clean(home$('meta[name="description"]').attr('content')) ||
    clean(home$('meta[property="og:description"]').attr('content')) ||
    `Generated native app for ${hostname(url)}.`;
  const branding = extractBranding(home$, homeResponse.finalUrl);
  const mobileSignals = extractMobileSignals(home$, homeResponse.html);
  const navigationLinks = extractNavigation(home$, homeResponse.finalUrl);
  const seedSections = extractSections(home$);
  const siteCategory = inferSiteCategory({
    title,
    navigationLinks,
    sections: seedSections,
    html: homeResponse.html,
    mobileSignals
  });

  const pages = [];
  const forms = [];
  const dataEndpoints = [];
  const candidateLinks = [
    { label: 'Home', href: homeResponse.finalUrl },
    ...navigationLinks.filter((link) => isSameOrigin(link.href, homeResponse.finalUrl))
  ];

  for (const link of dedupeLinks(candidateLinks).slice(0, MAX_CRAWLED_PAGES)) {
    const pageResponse = link.href === homeResponse.finalUrl ? homeResponse : await fetchPage(link.href);
    if (!pageResponse.html) {
      warnings.push(`Could not crawl ${link.href}: ${pageResponse.error || 'Unknown error'}`);
      continue;
    }

    const page = parsePage({
      url: pageResponse.finalUrl,
      html: pageResponse.html,
      fallbackTitle: link.label,
      homeUrl: homeResponse.finalUrl,
      siteCategory
    });

    pages.push(page);
    for (const form of page.forms) forms.push(form);
    for (const endpoint of page.dataEndpoints) dataEndpoints.push(endpoint);
  }

  const contentTypes = inferContentTypes(siteCategory, navigationLinks, seedSections);
  if (!pages.length) warnings.push('No structured pages could be reconstructed from the source website.');

  return {
    url,
    title,
    metaDescription,
    branding,
    mobileSignals,
    navigationLinks,
    contentTypes,
    siteCategory,
    sections: seedSections,
    forms: dedupeForms(forms),
    dataEndpoints: dedupeEndpoints(dataEndpoints),
    pages,
    scrapeWarnings: warnings
  };
}

async function fetchPage(url) {
  try {
    const response = await axios.get(url, {
      timeout: 18000,
      maxRedirects: 5,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });

    return {
      html: String(response.data || ''),
      finalUrl: response.request?.res?.responseUrl || url,
      error: null
    };
  } catch (error) {
    return {
      html: '',
      finalUrl: url,
      error: error.message
    };
  }
}

function parsePage({ url, html, fallbackTitle, homeUrl, siteCategory }) {
  const $ = cheerio.load(html);
  const documentTitle = clean($('title').first().text());
  const headingTitle = clean($('h1').first().text());
  const summary =
    clean($('main p').first().text()) ||
    clean($('meta[name="description"]').attr('content')) ||
    `${fallbackTitle || documentTitle || hostname(url)} screen`;
  const kind = inferPageKind(url, `${documentTitle} ${headingTitle} ${summary}`, siteCategory);
  const pageTitle = kind === 'home'
    ? shortPageTitle(documentTitle || fallbackTitle || hostname(url))
    : shortPageTitle(headingTitle || documentTitle || fallbackTitle || hostname(url));
  const components = buildComponents($, url, homeUrl, kind);
  const supportLevel = inferSupportLevel({ $, html, components, kind });
  const styleTokens = extractPageStyleTokens($, components);

  return {
    id: pageIdFromUrl(url),
    url,
    path: safePath(url),
    title: pageTitle,
    kind,
    summary: summary.slice(0, 220),
    supportLevel,
    styleTokens,
    components: components.map((component) => ({
      ...component,
      supportLevel: component.supportLevel || supportLevel
    })),
    forms: extractForms($, url),
    dataEndpoints: extractDataEndpoints(html, url)
  };
}

function buildComponents($, pageUrl, homeUrl, kind) {
  const components = [];
  const brandHeader = extractBrandHeader($, pageUrl);
  if (brandHeader) components.push(brandHeader);
  const navItems = extractNavigation($, pageUrl).slice(0, 5);
  if (navItems.length >= 2 && !brandHeader) {
    components.push({
      id: `${pageIdFromUrl(pageUrl)}-nav`,
      sourceTag: 'nav',
      nativeType: 'nav-bar',
      role: 'primary-navigation',
      label: 'Navigation',
      items: navItems.map((item) => ({
        title: item.label,
        href: item.href
      })),
      style: { emphasis: 'primary', columns: Math.min(navItems.length, 4), align: 'spread' },
      styleTokens: extractElementStyleTokens($, $('nav, header').first(), { role: 'navigation', columns: Math.min(navItems.length, 4), align: 'spread' })
    });
  }

  const hero = extractHero($, pageUrl);
  if (hero) components.push(hero);

  const forms = extractForms($, pageUrl);
  if (forms.length) {
    for (const form of forms.slice(0, 2)) {
      components.push({
        id: `${pageIdFromUrl(pageUrl)}-form-${components.length + 1}`,
        sourceTag: 'form',
        nativeType: 'form',
        role: 'input-form',
        label: form.fields[0]?.label ? `${form.fields[0].label} form` : 'Form',
        text: `Method: ${form.method}`,
        href: form.action,
        action: form.action,
        fields: form.fields,
        style: { emphasis: 'primary', columns: 1, align: 'left' },
        supportLevel: 'native'
      });
    }
  }

  const cardGrid = extractCardGrid($, pageUrl, kind);
  if (cardGrid) components.push(cardGrid);

  const list = extractListBlock($, pageUrl, kind);
  if (list) components.push(list);

  const media = extractMediaStrip($, pageUrl);
  if (media) components.push(media);

  const info = extractInfoBlock($, pageUrl, homeUrl);
  if (info) components.push(info);

  const buttons = extractButtonGroup($, pageUrl);
  if (buttons) components.push(buttons);

  if (!components.length) {
    components.push({
      id: `${pageIdFromUrl(pageUrl)}-fallback`,
      sourceTag: 'body',
      nativeType: 'fallback',
      role: 'unsupported-layout',
      label: 'Fallback content',
      text: 'This page needs a hybrid fallback because the DOM could not be mapped safely.',
      href: pageUrl,
      action: pageUrl,
      items: [],
      fields: [],
      style: { emphasis: 'secondary', columns: 1, align: 'left' },
      supportLevel: 'fallback'
    });
  }

  return components.slice(0, 8);
}

function extractHero($, pageUrl) {
  const heading = $('main h1, h1').first();
  const title = clean(heading.text());
  if (!title) return null;

  const container = heading.closest('section, header, div, article');
  const subtitle = clean(
    container.find('p').first().text() ||
    $('main p').first().text()
  );
  const image = absolutize(
    container.find('img').first().attr('src') ||
    container.find('img').first().attr('data-src') ||
    container.find('img').first().attr('srcset')?.split(',')[0]?.trim()?.split(/\s+/)[0],
    pageUrl
  );
  const ctas = $('a, button')
    .slice(0, 10)
    .map((_index, element) => {
      const label = clean($(element).text());
      const href = absolutize($(element).attr('href'), pageUrl);
      if (!label || label.length > 40) return null;
      return { title: label, href, badge: $(element).is('button') ? 'Action' : null };
    })
    .get()
    .filter(Boolean)
    .slice(0, 3);

  return {
    id: `${pageIdFromUrl(pageUrl)}-hero`,
    sourceTag: 'h1',
    nativeType: 'hero-banner',
    role: 'hero-banner',
    label: title,
    text: subtitle || null,
    items: ctas,
    image,
    style: { emphasis: 'hero', columns: 1, align: inferTextAlign(container) },
    styleTokens: extractElementStyleTokens($, container, {
      role: 'hero',
      columns: 1,
      align: inferTextAlign(container),
      imageRatio: extractImageAspectRatio(container.find('img').first()),
      fullBleed: true
    })
  };
}

function extractBrandHeader($, pageUrl) {
  const header = $('header, [class*="header" i], [class*="navbar" i]').first();
  if (!header.length) return null;
  const logo = absolutize(
    header.find('img').first().attr('src') ||
    header.find('img').first().attr('data-src') ||
    header.find('img').first().attr('srcset')?.split(',')[0]?.trim()?.split(/\s+/)[0],
    pageUrl
  );
  const title = clean(header.find('img').first().attr('alt')) || clean(header.find('h1,h2,strong').first().text());
  const navItems = header.find('a')
    .slice(0, 5)
    .map((_index, element) => {
      const itemTitle = clean($(element).text());
      const href = absolutize($(element).attr('href'), pageUrl);
      if (!itemTitle || !href) return null;
      return { title: itemTitle, href };
    })
    .get()
    .filter(Boolean);
  if (!logo && !title && navItems.length < 2) return null;
  return {
    id: `${pageIdFromUrl(pageUrl)}-brand-header`,
    sourceTag: 'header',
    nativeType: 'brand-header',
    role: 'brand-header',
    label: title || 'Brand',
    image: logo,
    items: navItems,
    style: { emphasis: 'primary', columns: Math.min(Math.max(navItems.length, 1), 4), align: 'spread' },
    styleTokens: extractElementStyleTokens($, header, { role: 'navigation', columns: Math.min(Math.max(navItems.length, 1), 4), align: 'spread' })
  };
}

function extractButtonGroup($, pageUrl) {
  const items = $('button, a[role="button"], .button, .btn')
    .slice(0, 12)
    .map((_index, element) => {
      const label = clean($(element).text());
      const href = absolutize($(element).attr('href'), pageUrl);
      if (!label || label.length > 40) return null;
      return { title: label, href };
    })
    .get()
    .filter(Boolean);

  if (items.length < 2) return null;
  return {
    id: `${pageIdFromUrl(pageUrl)}-actions`,
    sourceTag: 'button',
    nativeType: 'promo-section',
    role: 'promotional-actions',
    label: 'Primary actions',
    items: items.slice(0, 4),
    style: { emphasis: 'primary', columns: Math.min(items.length, 2), align: 'spread' },
    styleTokens: extractElementStyleTokens($, $('button, a[role="button"], .button, .btn').first().closest('section, div, article'), { role: 'promo', columns: Math.min(items.length, 2), align: 'spread' })
  };
}

function extractCardGrid($, pageUrl, kind) {
  const candidates = [
    '[class*="product" i]',
    '[class*="card" i]',
    'article',
    '[class*="collection" i] [class*="item" i]',
    'li'
  ];

  for (const selector of candidates) {
    const elements = $(selector).slice(0, 12).toArray();
    const items = elements
      .map((element) => toCardItem($, element, pageUrl))
      .filter((item) => item && item.title);

    if (items.length >= 2) {
      const productLike = items.some((item) => /product|price|shop|buy/i.test(`${item.href || ''} ${item.subtitle || ''} ${item.badge || ''}`));
      const categoryLike = items.some((item) => /collection|category|catalog/i.test(`${item.href || ''} ${item.title || ''}`));
      const nativeType = productLike ? 'product-carousel' : categoryLike ? 'category-strip' : 'feature-grid';
      return {
        id: `${pageIdFromUrl(pageUrl)}-cards`,
        sourceTag: selector,
        nativeType,
        role: kind === 'catalog' ? 'product-grid' : nativeType,
        label: kind === 'catalog' ? 'Products' : nativeType === 'category-strip' ? 'Categories' : 'Highlights',
        items: items.slice(0, 6),
        style: { emphasis: 'secondary', columns: nativeType === 'category-strip' ? Math.min(items.length, 4) : 2, align: 'left' },
        styleTokens: extractElementStyleTokens($, $(elements[0]).parent(), {
          role: nativeType,
          columns: nativeType === 'category-strip' ? Math.min(items.length, 4) : 2,
          align: 'left',
          imageRatio: extractImageAspectRatio($(elements[0]).find('img').first())
        })
      };
    }
  }

  return null;
}

function extractListBlock($, pageUrl, kind) {
  const items = $('main ul li, main ol li, ul li, ol li')
    .slice(0, 8)
    .map((_index, element) => {
      const text = clean($(element).text());
      if (!text || text.length < 4) return null;
      const href = absolutize($(element).find('a').first().attr('href'), pageUrl);
      return { title: text.slice(0, 72), href };
    })
    .get()
    .filter(Boolean);

  if (items.length < 3) return null;
  return {
    id: `${pageIdFromUrl(pageUrl)}-list`,
    sourceTag: 'ul',
    nativeType: kind === 'catalog' ? 'feature-grid' : 'list',
    role: kind === 'blog' ? 'article-list' : 'content-list',
    label: kind === 'blog' ? 'Latest updates' : 'Key items',
    items: items.slice(0, 6),
    style: { emphasis: 'neutral', columns: kind === 'catalog' ? 2 : 1, align: 'left' },
    styleTokens: extractElementStyleTokens($, $('main ul, main ol, ul, ol').first(), { role: kind === 'catalog' ? 'feature-grid' : 'list', columns: kind === 'catalog' ? 2 : 1 })
  };
}

function extractMediaStrip($, pageUrl) {
  const items = $('img')
    .slice(0, 8)
    .map((_index, element) => {
      const src = absolutize($(element).attr('src') || $(element).attr('data-src'), pageUrl);
      if (!src) return null;
      return {
        title: clean($(element).attr('alt')) || 'Media',
        image: src
      };
    })
    .get()
    .filter(Boolean);

  if (items.length < 2) return null;
  return {
    id: `${pageIdFromUrl(pageUrl)}-media`,
    sourceTag: 'img',
    nativeType: 'full-width-image-section',
    role: 'image-led-section',
    label: 'Media',
    items: items.slice(0, 6),
    style: { emphasis: 'secondary', columns: 1, align: 'left' },
    styleTokens: extractElementStyleTokens($, $('img').first().closest('section, div, article'), { role: 'media', imageRatio: extractImageAspectRatio($('img').first()), fullBleed: true })
  };
}

function extractInfoBlock($, pageUrl, homeUrl) {
  const section = $('main section, main article, section, article').filter((_index, element) => {
    const text = clean($(element).text());
    return text.length > 80;
  }).first();

  const heading = clean(section.find('h2, h3').first().text()) || clean($('h2, h3').first().text());
  const body = clean(section.find('p').slice(0, 3).text()) || clean($('main p').slice(0, 3).text());
  if (!heading && !body) return null;

  return {
    id: `${pageIdFromUrl(pageUrl)}-info`,
    sourceTag: 'section',
    nativeType: 'promo-section',
    role: pageUrl === homeUrl ? 'overview' : 'details',
    label: heading || 'Overview',
    text: body.slice(0, 280),
    style: { emphasis: 'neutral', columns: 1, align: 'left' },
    styleTokens: extractElementStyleTokens($, section, { role: 'promo', columns: 1 })
  };
}

function extractForms($, pageUrl) {
  return $('form')
    .slice(0, 4)
    .map((_index, element) => {
      const action = absolutize($(element).attr('action'), pageUrl);
      const method = clean($(element).attr('method')).toUpperCase() || 'GET';
      const fields = $(element)
        .find('input, textarea, select')
        .slice(0, 8)
        .map((fieldIndex, field) => {
          const name = clean($(field).attr('name')) || `field_${fieldIndex + 1}`;
          const type = clean($(field).attr('type')) || (field.tagName === 'textarea' ? 'textarea' : 'text');
          const label = clean($(field).attr('aria-label')) || clean($(field).prev('label').text()) || titleCase(name);
          return {
            name,
            label,
            type,
            required: $(field).is('[required]'),
            placeholder: clean($(field).attr('placeholder')) || null
          };
        })
        .get()
        .filter((field) => field.name);

      if (!fields.length) return null;
      return {
        pageId: pageIdFromUrl(pageUrl),
        action,
        method,
        fields
      };
    })
    .get()
    .filter(Boolean);
}

function extractDataEndpoints(html, pageUrl) {
  const matches = new Set();
  const patterns = [
    /https?:\/\/[^"'`\s]+/g,
    /\/api\/[a-z0-9/_-]+/gi,
    /\/graphql(?:\/[a-z0-9/_-]+)?/gi
  ];

  for (const pattern of patterns) {
    const found = html.match(pattern) || [];
    for (const raw of found) {
      const normalized = absolutize(raw, pageUrl);
      if (!normalized) continue;
      if (!/\/api\/|graphql|json/i.test(normalized)) continue;
      matches.add(normalized);
    }
  }

  return [...matches].slice(0, 12).map((endpoint) => ({
    url: endpoint,
    kind: /graphql/i.test(endpoint) ? 'graphql' : /\/api\/|\.json/i.test(endpoint) ? 'json' : 'unknown'
  }));
}

function extractNavigation($, baseUrl) {
  const links = [];
  $('nav a, header a, a').each((_index, element) => {
    const label = clean($(element).text());
    const href = absolutize($(element).attr('href'), baseUrl);
    if (!label || !href) return;
    if (label.length > 40) return;
    if (/^(javascript:|mailto:|tel:|#)/i.test($(element).attr('href') || '')) return;
    if (!links.some((link) => link.href === href)) {
      links.push({ label, href });
    }
  });
  return links.slice(0, 12);
}

function extractSections($) {
  const sections = $('main section, article, section, h1, h2')
    .slice(0, 10)
    .map((_index, element) => {
      const heading = clean($(element).find('h1, h2, h3').first().text()) || clean($(element).text()).slice(0, 72);
      const summary = clean($(element).text()).slice(0, 220);
      if (!heading || !summary) return null;
      return {
        heading,
        type: inferSectionType(`${heading} ${summary}`),
        summary
      };
    })
    .get()
    .filter(Boolean);

  return uniqueBy(sections, (section) => section.heading.toLowerCase());
}

function inferContentTypes(siteCategory, links, sections) {
  const types = new Set(['homepage']);
  if (siteCategory === 'ecommerce') types.add('product');
  if (siteCategory === 'blog') types.add('blog');
  if (siteCategory === 'dashboard' || siteCategory === 'portal') types.add('dashboard');
  if (links.some((link) => /contact|support/i.test(link.label))) types.add('contact');
  if (sections.some((section) => /about|team|mission/i.test(section.heading))) types.add('about');
  return [...types];
}

function inferSiteCategory({ title, navigationLinks, sections, html, mobileSignals }) {
  const haystack = `${title} ${navigationLinks.map((link) => link.label).join(' ')} ${sections.map((section) => section.heading).join(' ')} ${html.slice(0, 4000)}`.toLowerCase();
  if (/(cart|checkout|shop|collection|product|size guide|buy now)/.test(haystack)) return 'ecommerce';
  if (/(blog|article|author|newsletter|read more)/.test(haystack)) return 'blog';
  if (mobileSignals.likelyDesktopPortal || /(student|faculty|dashboard|analytics|erp|portal|attendance|assignment)/.test(haystack)) {
    return /login|password|otp|signin/.test(haystack) ? 'portal' : 'dashboard';
  }
  if (/(pricing|services|case study|contact us|about us)/.test(haystack)) return 'marketing';
  return 'generic';
}

function inferPageKind(url, text, siteCategory) {
  const haystack = `${safePath(url)} ${text}`.toLowerCase();
  if (haystack === '/' || haystack.includes('home')) return 'home';
  if (/(product|shop|collection|catalog|cart)/.test(haystack) || siteCategory === 'ecommerce') return 'catalog';
  if (/(blog|article|post|news)/.test(haystack) || siteCategory === 'blog') return 'blog';
  if (/(login|signup|register|contact|form|checkout)/.test(haystack)) return 'form';
  if (/(dashboard|analytics|reports|attendance|assignment|account|profile|portal)/.test(haystack) || siteCategory === 'dashboard' || siteCategory === 'portal') {
    return /(account|profile|login)/.test(haystack) ? 'account' : 'dashboard';
  }
  return 'content';
}

function inferSupportLevel({ $, html, components, kind }) {
  if (components.some((component) => component.nativeType === 'fallback')) return 'fallback';
  if (kind === 'dashboard' || kind === 'account') return $('table').length > 0 ? 'hybrid' : 'native';
  if ($('iframe').length > 0 || /canvas|chart|amcharts|plotly/i.test(html)) return 'hybrid';
  if ($('table').length > 1) return 'hybrid';
  return 'native';
}

function inferSectionType(text) {
  const value = text.toLowerCase();
  if (/(product|shop|collection|catalog)/.test(value)) return 'catalog';
  if (/(blog|article|news|post)/.test(value)) return 'blog';
  if (/(form|contact|sign up|login)/.test(value)) return 'form';
  if (/(dashboard|portal|analytics|attendance|assignment)/.test(value)) return 'dashboard';
  return 'content';
}

function fallbackAnalysis(url, warnings) {
  return {
    url,
    title: hostname(url),
    metaDescription: `Generated native app scaffold for ${hostname(url)} with selective fallback for unsupported pages.`,
    branding: {
      logoUrl: null,
      iconUrl: null,
      ogImageUrl: null,
      themeColor: null,
      siteName: hostname(url)
    },
    mobileSignals: {
      hasViewportMeta: false,
      viewportContent: null,
      viewportMentionsDeviceWidth: false,
      viewportMentionsNoScaling: false,
      mediaQueryCount: 0,
      hasResponsiveClasses: false,
      hasDesktopWidthHints: false,
      tableCount: 0,
      likelyDesktopPortal: false,
      usesBootstrap: false,
      usesReactShell: false,
      hasAppMountRoot: false,
      loginShellDetected: false,
      bodyTextLength: 0
    },
    navigationLinks: [{ label: 'Home', href: url }],
    contentTypes: ['homepage'],
    siteCategory: 'generic',
    sections: [{
      heading: 'Home',
      type: 'content',
      summary: 'Fallback native screen generated because the website could not be parsed.'
    }],
    forms: [],
    dataEndpoints: [],
    pages: [{
      id: pageIdFromUrl(url),
      url,
      path: safePath(url),
      title: hostname(url),
      kind: 'home',
      summary: 'Fallback native page',
      supportLevel: 'fallback',
      styleTokens: createFallbackStyleTokens(),
      components: [{
        id: `${pageIdFromUrl(url)}-fallback`,
        sourceTag: 'body',
        nativeType: 'fallback',
        role: 'unsupported-layout',
        label: 'Fallback page',
        text: 'The parser could not reconstruct this page safely. Use the hybrid fallback only for this route.',
        href: url,
        action: url,
        items: [],
        fields: [],
        style: { emphasis: 'secondary', columns: 1, align: 'left' },
        styleTokens: createFallbackStyleTokens(),
        supportLevel: 'fallback'
      }]
    }],
    scrapeWarnings: warnings
  };
}

function extractMobileSignals($, html) {
  const viewportContent = clean($('meta[name="viewport"]').attr('content')) || null;
  const stylesheetText = $('style').map((_index, element) => $(element).html() || '').get().join('\n');
  const responsiveClassCount = $('[class*="mobile" i], [class*="tablet" i], [class*="responsive" i], [class*="drawer" i], [class*="hamburger" i]').length;
  const tableCount = $('table').length;
  const bodyText = clean($('body').text());
  const widthHintCount = (html.match(/min-width\s*:\s*(?:9\d{2}|[1-9]\d{3,})px/gi) || []).length
    + (html.match(/width\s*:\s*(?:9\d{2}|[1-9]\d{3,})px/gi) || []).length;
  const mediaQueryCount = (html.match(/@media/gi) || []).length + (stylesheetText.match(/@media/gi) || []).length;
  const viewportMentionsDeviceWidth = /device-width/i.test(viewportContent || '');
  const viewportMentionsNoScaling = /user-scalable\s*=\s*no|max(?:imum)?-scale\s*=\s*1/i.test(viewportContent || '');
  const usesBootstrap = /bootstrap/i.test(html);
  const usesReactShell = /reactdom\.render|createRoot|react\.production|__next|nuxt/i.test(html);
  const hasAppMountRoot = $('#root, #app, #__next, [data-reactroot]').length > 0;
  const loginShellDetected = /login|otp|forgot password|signin|sign in|username|password/i.test(bodyText + ' ' + html.slice(0, 4000));
  const likelyDesktopPortal =
    (!viewportMentionsDeviceWidth && tableCount >= 2) ||
    widthHintCount >= 3 ||
    /portal|erp|dashboard|student|faculty|admin/i.test(bodyText.slice(0, 5000)) ||
    ((usesBootstrap || usesReactShell) && hasAppMountRoot && loginShellDetected);

  return {
    hasViewportMeta: Boolean(viewportContent),
    viewportContent,
    viewportMentionsDeviceWidth,
    viewportMentionsNoScaling,
    mediaQueryCount,
    hasResponsiveClasses: responsiveClassCount > 0,
    hasDesktopWidthHints: widthHintCount > 0,
    tableCount,
    likelyDesktopPortal,
    usesBootstrap,
    usesReactShell,
    hasAppMountRoot,
    loginShellDetected,
    bodyTextLength: bodyText.length
  };
}

function extractBranding($, baseUrl) {
  const siteName =
    clean($('meta[property="og:site_name"]').attr('content')) ||
    clean($('meta[name="application-name"]').attr('content')) ||
    clean($('meta[name="apple-mobile-web-app-title"]').attr('content')) ||
    null;

  const themeColor =
    clean($('meta[name="theme-color"]').attr('content')) ||
    clean($('meta[name="msapplication-TileColor"]').attr('content')) ||
    null;

  const logoCandidates = [
    $('img[alt*="logo" i]').first().attr('src'),
    $('[class*="logo" i] img').first().attr('src'),
    $('[id*="logo" i] img').first().attr('src'),
    $('header img').first().attr('src')
  ].map((value) => absolutize(value, baseUrl)).filter(Boolean);

  const iconCandidates = [
    $('link[rel="apple-touch-icon"]').first().attr('href'),
    $('link[rel="apple-touch-icon-precomposed"]').first().attr('href'),
    $('link[rel="icon"]').first().attr('href'),
    $('link[rel="shortcut icon"]').first().attr('href'),
    '/favicon.ico'
  ].map((value) => absolutize(value, baseUrl)).filter(Boolean);

  const ogImageUrl = absolutize(
    $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content'),
    baseUrl
  );

  return {
    logoUrl: logoCandidates[0] || null,
    iconUrl: iconCandidates[0] || null,
    ogImageUrl: ogImageUrl || null,
    themeColor,
    siteName
  };
}

function createFallbackStyleTokens() {
  return {
    typography: { titleSize: '28px', bodySize: '15px', titleWeight: '800', bodyWeight: '400', align: 'left' },
    spacing: { paddingX: '20px', paddingY: '20px', gap: '12px', sectionGap: '16px' },
    colors: { background: '#ffffff', text: '#172033', accent: '#2563eb', gradient: null },
    layout: { columns: 1, fullBleed: false, imageRatio: null, imageFit: 'contain' }
  };
}

function extractPageStyleTokens($, components) {
  const bodyTokens = extractElementStyleTokens($, $('body').first(), { role: 'page' });
  const heroTokens = components.find((component) => component.nativeType === 'hero-banner' || component.nativeType === 'hero')?.styleTokens;
  const headerTokens = components.find((component) => component.nativeType === 'brand-header' || component.nativeType === 'nav-bar')?.styleTokens;
  return mergeStyleTokens(createFallbackStyleTokens(), bodyTokens, headerTokens, heroTokens);
}

function extractElementStyleTokens($, element, options = {}) {
  const node = element?.cheerio ? element : $(element);
  const style = parseInlineStyle(node?.attr?.('style'));
  const heading = node.find('h1, h2, h3').first();
  const paragraph = node.find('p').first();
  const roleTypography = typographyDefaultsForRole(options.role);
  const roleSpacing = spacingDefaultsForRole(options.role);
  const paragraphStyle = paragraph.length ? parseInlineStyle(paragraph.attr('style')) : {};

  return {
    typography: {
      titleSize: style['font-size'] || fontSizeForTag(heading.get(0)?.tagName) || roleTypography.titleSize,
      bodySize: paragraphStyle['font-size'] || roleTypography.bodySize,
      titleWeight: style['font-weight'] || fontWeightForTag(heading.get(0)?.tagName) || roleTypography.titleWeight,
      bodyWeight: paragraphStyle['font-weight'] || roleTypography.bodyWeight,
      align: normalizeAlign(options.align || style['text-align'] || (node.hasClass('text-center') ? 'center' : 'left'))
    },
    spacing: {
      paddingX: style['padding-left'] || style['padding-right'] || roleSpacing.paddingX,
      paddingY: style['padding-top'] || style['padding-bottom'] || roleSpacing.paddingY,
      gap: style.gap || roleSpacing.gap,
      sectionGap: roleSpacing.sectionGap
    },
    colors: {
      background: normalizeColor(style['background-color'] || style.background),
      text: normalizeColor(style.color),
      accent: normalizeColor(style['border-color'] || style['text-decoration-color']),
      gradient: style['background-image']?.includes('gradient') ? style['background-image'] : null
    },
    layout: {
      columns: options.columns || 1,
      fullBleed: Boolean(options.fullBleed),
      imageRatio: options.imageRatio || null,
      imageFit: options.fullBleed ? 'cover' : 'contain'
    }
  };
}

function mergeStyleTokens(...tokens) {
  return tokens.filter(Boolean).reduce((acc, token) => ({
    typography: { ...acc.typography, ...(token.typography || {}) },
    spacing: { ...acc.spacing, ...(token.spacing || {}) },
    colors: { ...acc.colors, ...(token.colors || {}) },
    layout: { ...acc.layout, ...(token.layout || {}) }
  }), createFallbackStyleTokens());
}

function parseInlineStyle(value = '') {
  return String(value)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const [key, ...rest] = part.split(':');
      if (!key || !rest.length) return acc;
      acc[key.trim().toLowerCase()] = rest.join(':').trim();
      return acc;
    }, {});
}

function typographyDefaultsForRole(role) {
  if (role === 'hero') return { titleSize: '44px', bodySize: '18px', titleWeight: '800', bodyWeight: '400' };
  if (role === 'navigation') return { titleSize: '18px', bodySize: '14px', titleWeight: '700', bodyWeight: '500' };
  return { titleSize: '28px', bodySize: '15px', titleWeight: '700', bodyWeight: '400' };
}

function spacingDefaultsForRole(role) {
  if (role === 'hero') return { paddingX: '24px', paddingY: '28px', gap: '16px', sectionGap: '20px' };
  if (role === 'navigation') return { paddingX: '20px', paddingY: '14px', gap: '12px', sectionGap: '12px' };
  return { paddingX: '20px', paddingY: '18px', gap: '12px', sectionGap: '16px' };
}

function fontSizeForTag(tagName) {
  if (tagName === 'h1') return '44px';
  if (tagName === 'h2') return '32px';
  if (tagName === 'h3') return '24px';
  return null;
}

function fontWeightForTag(tagName) {
  if (tagName === 'h1' || tagName === 'h2') return '800';
  if (tagName === 'h3') return '700';
  return null;
}

function inferTextAlign(element) {
  const style = parseInlineStyle(element?.attr?.('style'));
  return normalizeAlign(style['text-align'] || (element?.hasClass?.('text-center') ? 'center' : 'left'));
}

function normalizeAlign(value) {
  return value === 'center' || value === 'spread' ? value : 'left';
}

function normalizeColor(value) {
  const text = clean(value || '');
  return text || null;
}

function extractImageAspectRatio(node) {
  if (!node?.length) return null;
  const width = Number(node.attr('width'));
  const height = Number(node.attr('height'));
  if (width > 0 && height > 0) return Number((width / height).toFixed(3));
  return null;
}

function toCardItem($, element, pageUrl) {
  const imageNode = $(element).find('img').first();
  const title =
    clean($(element).find('h1, h2, h3, h4').first().text()) ||
    clean(imageNode.attr('alt')) ||
    clean($(element).text()).slice(0, 72);
  if (!title) return null;

  return {
    title,
    subtitle: clean($(element).find('p, .price, [class*="price" i], small').first().text()) || null,
    description: clean($(element).text()).slice(0, 120) || null,
    image: absolutize(imageNode.attr('src') || imageNode.attr('data-src') || imageNode.attr('srcset')?.split(',')[0]?.trim()?.split(/\s+/)[0], pageUrl),
    aspectRatio: extractImageAspectRatio(imageNode),
    href: absolutize($(element).find('a').first().attr('href'), pageUrl),
    badge: clean($(element).find('[class*="tag" i], [class*="badge" i], [class*="label" i]').first().text()) || null
  };
}

function isSameOrigin(candidate, baseUrl) {
  try {
    return new URL(candidate).origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

function absolutize(value, baseUrl) {
  const cleaned = clean(value);
  if (!cleaned) return null;
  if (/^(mailto:|tel:|javascript:|#)/i.test(cleaned)) return null;
  try {
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return null;
  }
}

function pageIdFromUrl(url) {
  const path = safePath(url).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
  return path || 'home';
}

function shortPageTitle(value) {
  return clean(String(value || '')).slice(0, 42) || 'Screen';
}

function safePath(url) {
  try {
    const parsed = new URL(url);
    return parsed.pathname === '/' ? 'home' : parsed.pathname;
  } catch {
    return 'home';
  }
}

function hostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Generated App';
  }
}

function titleCase(value) {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function dedupeLinks(links) {
  return uniqueBy(links, (link) => link.href);
}

function dedupeForms(forms) {
  return uniqueBy(forms, (form) => `${form.pageId}:${form.action}:${form.method}`);
}

function dedupeEndpoints(endpoints) {
  return uniqueBy(endpoints, (endpoint) => endpoint.url);
}

function uniqueBy(values, getKey) {
  const seen = new Set();
  return values.filter((value) => {
    const key = getKey(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clean(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}
