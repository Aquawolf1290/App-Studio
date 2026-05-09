export function buildPlatformAdapter({ analysis, structure, ui }) {
  if (detectShopifyStore({ analysis, ui })) {
    return buildShopifyAdapter({ analysis, structure, ui });
  }

  return null;
}

function detectShopifyStore({ analysis, ui }) {
  const host = safeHost(analysis?.url);
  if (host.includes('myshopify.com')) return true;

  let score = 0;
  const links = [
    ...(analysis?.navigationLinks || []).map((item) => item.href),
    ...(analysis?.pages || []).map((item) => item.url),
    ...(analysis?.forms || []).map((item) => item.action),
    ...(analysis?.dataEndpoints || []).map((item) => item.url),
    ...flattenComponentLinks(analysis?.pages || []),
    ...flattenComponentLinks(ui?.screens || [])
  ].filter(Boolean);

  if ((analysis?.siteCategory || '') === 'ecommerce') score += 1;
  if (links.some((value) => /\/collections?(\/|$)/i.test(value))) score += 1;
  if (links.some((value) => /\/products?(\/|$)|\/products\.json/i.test(value))) score += 1;
  if (links.some((value) => /\/cart(\/|$)|\/account\/login/i.test(value))) score += 1;

  return score >= 3;
}

function buildShopifyAdapter({ analysis, structure, ui }) {
  const origin = safeOrigin(analysis?.url);
  const brandName = analysis?.branding?.siteName || structure?.appName || safeHost(analysis?.url);
  const homePage = (analysis?.pages || []).find((page) => page.kind === 'home') || analysis?.pages?.[0] || null;
  const homeScreen = (ui?.screens || []).find((screen) => screen.kind === 'home') || ui?.screens?.[0] || null;
  const allComponents = [
    ...(homePage?.components || []),
    ...(homeScreen?.components || []),
    ...((analysis?.pages || []).flatMap((page) => page.components || []).slice(0, 24))
  ];

  const heroComponent = allComponents.find((component) => component.nativeType === 'hero');
  const productItems = uniqueItems(
    collectItems(allComponents, 'card-grid')
      .concat(collectItems(allComponents, 'media-strip'))
      .concat(collectItems(allComponents, 'list'))
  )
    .map((item) => normalizeStoreItem(item, origin))
    .filter((item) => item.image || item.href)
    .slice(0, 10);

  const collectionItems = uniqueItems(
    collectItems(allComponents, 'nav-bar')
      .concat(collectItems(allComponents, 'button-group'))
      .filter((item) => /\/collections?(\/|$)/i.test(item?.href || ''))
  )
    .map((item) => normalizeCollectionItem(item, origin))
    .filter((item) => item.href)
    .slice(0, 8);

  const quickLinks = uniqueItems((analysis?.navigationLinks || []).map((link) => ({
    title: link.label,
    href: link.href
  })))
    .map((item) => ({
      title: shortText(item.title, 28),
      subtitle: summarizeStoreRoute(item.href, origin),
      href: item.href
    }))
    .slice(0, 8);

  return {
    id: 'shopify-storefront',
    platform: 'shopify',
    mode: 'native-connected',
    displayName: 'Shopify',
    brandName,
    origin,
    capabilities: {
      products: true,
      collections: true,
      productDetail: true,
      cart: true,
      account: true,
      checkout: true,
      search: true,
      notifications: Boolean(structure?.nativeFeatures?.pushNotifications)
    },
    endpoints: {
      featuredProducts: `${origin}/products.json?limit=12`,
      catalogProducts: `${origin}/collections/all/products.json?limit=16`,
      collections: `${origin}/collections.json?limit=12`,
      searchProducts: `${origin}/products.json?limit=24`
    },
    routeMap: {
      home: origin,
      shop: `${origin}/collections/all`,
      collections: `${origin}/collections`,
      cart: `${origin}/cart`,
      account: `${origin}/account/login`,
      checkout: `${origin}/cart`,
      search: `${origin}/search`
    },
    fallbackFlows: ['account-authentication', 'checkout-payment'],
    entrypoints: {
      hero: {
        title: heroComponent?.label || structure?.appName || brandName,
        subtitle: heroComponent?.text || analysis?.metaDescription || `Shop ${brandName} in a connected native storefront.`,
        image: productItems.find((item) => item.image)?.image || analysis?.branding?.ogImageUrl || analysis?.branding?.logoUrl || null
      },
      featuredProducts: productItems,
      collections: collectionItems,
      quickLinks
    }
  };
}

function flattenComponentLinks(entries) {
  return (entries || []).flatMap((entry) => (entry?.components || []).flatMap((component) => {
    const links = [];
    if (component?.href) links.push(component.href);
    if (component?.action) links.push(component.action);
    for (const item of component?.items || []) {
      if (item?.href) links.push(item.href);
    }
    return links;
  }));
}

function collectItems(components, nativeType) {
  return (components || [])
    .filter((component) => component?.nativeType === nativeType)
    .flatMap((component) => component.items || []);
}

function normalizeStoreItem(item, origin) {
  const href = absolutize(item?.href, origin);
  const price = extractPrice(item?.subtitle || item?.badge || item?.description || '');
  return {
    title: shortText(item?.title || 'Product', 52),
    subtitle: price || shortText(item?.subtitle || item?.badge || 'View details', 40),
    description: shortText(item?.description || item?.subtitle || '', 120),
    image: item?.image || null,
    href,
    kind: /\/products?(\/|$)/i.test(href || '') ? 'product' : 'content'
  };
}

function normalizeCollectionItem(item, origin) {
  const href = absolutize(item?.href, origin);
  return {
    title: shortText(item?.title || 'Collection', 28),
    subtitle: shortText(item?.subtitle || summarizeStoreRoute(href, origin), 50),
    href,
    kind: 'collection'
  };
}

function summarizeStoreRoute(value, origin) {
  try {
    const parsed = new URL(value || origin, origin);
    if (/\/cart(\/|$)/i.test(parsed.pathname)) return 'Cart';
    if (/\/account/i.test(parsed.pathname)) return 'Account';
    if (/\/collections?(\/|$)/i.test(parsed.pathname)) return 'Collection';
    if (/\/products?(\/|$)/i.test(parsed.pathname)) return 'Product';
    return parsed.pathname === '/' ? safeHost(origin) : parsed.pathname.replace(/^\/+/, '').replace(/[-_/]+/g, ' ');
  } catch {
    return 'Open';
  }
}

function extractPrice(value) {
  const match = String(value || '').match(/(?:[$€£]|₹)\s?[0-9][0-9.,]*/);
  return match ? match[0].trim() : null;
}

function uniqueItems(items) {
  const seen = new Set();
  return (items || []).filter((item) => {
    const key = `${String(item?.title || '').toLowerCase()}|${String(item?.href || '').toLowerCase()}|${String(item?.image || '').toLowerCase()}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function shortText(value, limit) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}...`;
}

function absolutize(value, baseUrl) {
  try {
    return value ? new URL(value, baseUrl).toString() : null;
  } catch {
    return null;
  }
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'generated.app';
  }
}

function safeOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return 'https://example.com';
  }
}
