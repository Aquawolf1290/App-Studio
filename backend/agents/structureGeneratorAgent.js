import { ChatPromptTemplate } from '@langchain/core/prompts';
import { createModel, hasOpenAI } from './llm.js';
import { structureSchema } from './schemas.js';
import { deriveAppName } from '../services/urlService.js';

export async function runStructureGeneratorAgent({ analysis, conversionProfile, builderConfig, memory }) {
  const fallback = buildStructureFromAnalysis({ analysis, conversionProfile, builderConfig });

  if (hasOpenAI()) {
    const model = createModel().withStructuredOutput(structureSchema, { name: 'AppStructure' });
    const prompt = ChatPromptTemplate.fromMessages([
      ['system', [
        'You convert website analysis into a native mobile app architecture.',
        'Return a production-friendly structure with screens, navigation, data strategy, native features, and selective fallback only when required.'
      ].join(' ')],
      ['human', '{analysis}\n{conversionProfile}\n{builderConfig}']
    ]);
    const chain = prompt.pipe(model);
    const output = await chain.invoke({
      analysis: JSON.stringify(analysis),
      conversionProfile: JSON.stringify(conversionProfile),
      builderConfig: JSON.stringify(builderConfig || {})
    });
    const normalized = applyBuilderOverrides(output, fallback, builderConfig);
    await memory?.saveContext?.({ input: 'Generate structure' }, { output: JSON.stringify(normalized) });
    return normalized;
  }

  await memory?.saveContext?.({ input: 'Generate structure' }, { output: JSON.stringify(fallback) });
  return fallback;
}

function buildStructureFromAnalysis({ analysis, conversionProfile, builderConfig }) {
  const normalizedAppName = deriveAppName({
    url: analysis.url,
    title: analysis.title || analysis.url,
    brandingSiteName: analysis.branding?.siteName
  });
  const screens = (analysis.pages || []).map((page) => ({
    id: page.id,
    route: routeName(page.title || page.id),
    title: shortTitle(page.title),
    kind: page.kind,
    sourcePageId: page.id
  }));
  const navigation = buildDefaultNavigation({ analysis, screens });
  const fallbackPages = (analysis.pages || [])
    .filter((page) => page.supportLevel !== 'native')
    .map((page) => page.id);

  return applyBuilderOverrides({
    appName: normalizedAppName,
    appType: normalizeAppType(analysis.siteCategory),
    tabs: navigation.map((item) => item.name),
    theme: {
      primary: normalizeColor(analysis.branding?.themeColor) || '#0f766e',
      background: '#f8fafc',
      text: '#172033',
      accent: normalizeAccent(analysis.siteCategory)
    },
    navigation,
    screens,
    dataStrategy: {
      client: 'fetch',
      cache: analysis.siteCategory === 'dashboard' || analysis.siteCategory === 'portal' ? 'sqlite' : 'async-storage',
      offlineMode: Boolean(builderConfig?.plugins?.offline ?? true)
    },
    nativeFeatures: {
      pushNotifications: Boolean(builderConfig?.plugins?.push ?? true),
      cameraUpload: true,
      fileUpload: true,
      gestures: true
    },
    fallback: {
      enabled: conversionProfile.conversionMode === 'native-reconstruction-with-fallback',
      unsupportedPages: fallbackPages
    }
  }, null, builderConfig);
}

function buildDefaultNavigation({ analysis, screens }) {
  const catalogScreen = screens.find((screen) => screen.kind === 'catalog') || screens[1] || screens[0];
  const accountScreen = screens.find((screen) => screen.kind === 'account' || screen.kind === 'form') || screens[0];

  if (analysis.siteCategory === 'ecommerce') {
    return [
      { name: 'Home', route: 'Home', source: 'template', pageId: screens[0]?.id || null },
      { name: 'Shop', route: 'Shop', source: 'template', pageId: catalogScreen?.id || screens[0]?.id || null },
      { name: 'Saved', route: 'Saved', source: 'template', pageId: screens[2]?.id || catalogScreen?.id || screens[0]?.id || null },
      { name: 'Cart', route: 'Cart', source: 'template', pageId: accountScreen?.id || catalogScreen?.id || screens[0]?.id || null }
    ];
  }

  return screens.slice(0, 4).map((screen) => ({
    name: screen.title,
    route: screen.route,
    source: 'analysis',
    pageId: screen.id
  }));
}

function applyBuilderOverrides(candidate, fallback, builderConfig = {}) {
  const source = fallback || candidate;
  const navigation = Array.isArray(builderConfig.navigation) && builderConfig.navigation.length
    ? builderConfig.navigation.map((item, index) => ({
      name: item.label,
      route: routeName(item.label || `Screen ${index + 1}`),
      source: 'builder',
      pageId: source.screens[index]?.id || null
    }))
    : normalizeTemplateNavigation({
      appType: candidate.appType || source.appType,
      screens: candidate.screens || source.screens || [],
      navigation: candidate.navigation || source.navigation || []
    });

  return {
    ...source,
    ...candidate,
    appName: builderConfig.appName || candidate.appName || source.appName,
    theme: {
      ...(source.theme || {}),
      ...(candidate.theme || {}),
      ...(builderConfig.theme || {})
    },
    navigation,
    tabs: navigation.map((item) => item.name)
  };
}

function normalizeTemplateNavigation({ appType, screens, navigation }) {
  if (appType === 'ecommerce') {
    const catalogScreen = screens.find((screen) => screen.kind === 'catalog') || screens[1] || screens[0];
    const accountScreen = screens.find((screen) => screen.kind === 'account' || screen.kind === 'form') || screens[0];
    return [
      { name: 'Home', route: 'Home', source: 'template', pageId: screens[0]?.id || null },
      { name: 'Shop', route: 'Shop', source: 'template', pageId: catalogScreen?.id || screens[0]?.id || null },
      { name: 'Saved', route: 'Saved', source: 'template', pageId: screens[2]?.id || catalogScreen?.id || screens[0]?.id || null },
      { name: 'Cart', route: 'Cart', source: 'template', pageId: accountScreen?.id || catalogScreen?.id || screens[0]?.id || null }
    ];
  }

  return navigation;
}

function normalizeAppType(value) {
  if (['ecommerce', 'blog', 'dashboard', 'portal'].includes(value)) return value === 'portal' ? 'dashboard' : value;
  return 'generic';
}

function normalizeAccent(siteCategory) {
  if (siteCategory === 'ecommerce') return '#ea580c';
  if (siteCategory === 'blog') return '#2563eb';
  if (siteCategory === 'dashboard' || siteCategory === 'portal') return '#7c3aed';
  return '#0f766e';
}

function normalizeColor(value) {
  const color = String(value || '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : null;
}

function routeName(value) {
  const cleaned = String(value || 'Screen').replace(/[^a-z0-9]+/gi, ' ').trim();
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('') || 'Screen';
}

function shortTitle(value) {
  return String(value || 'Screen').replace(/\s+/g, ' ').trim().slice(0, 18) || 'Screen';
}
