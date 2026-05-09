import { ChatPromptTemplate } from '@langchain/core/prompts';
import { createModel, hasOpenAI } from './llm.js';
import { uiSchema } from './schemas.js';

export async function runUiMapperAgent({ analysis, structure, conversionProfile, memory }) {
  const fallback = buildUiFromAnalysis({ analysis, structure });

  if (hasOpenAI()) {
    const model = createModel().withStructuredOutput(uiSchema, { name: 'UiMapping' });
    const prompt = ChatPromptTemplate.fromMessages([
      ['system', [
        'Map website pages into real native mobile screens.',
        'Use screen types such as catalog, feed, dashboard, form, and content.',
        'Prefer native blocks and mark fallback only for unsupported pages.'
      ].join(' ')],
      ['human', 'Analysis: {analysis}\nStructure: {structure}\nConversion profile: {conversionProfile}']
    ]);
    const chain = prompt.pipe(model);
    const output = await chain.invoke({
      analysis: JSON.stringify(analysis),
      structure: JSON.stringify(structure),
      conversionProfile: JSON.stringify(conversionProfile)
    });
    const normalized = mergeUi(fallback, output);
    await memory?.saveContext?.({ input: 'Map UI screens' }, { output: JSON.stringify(normalized) });
    return normalized;
  }

  await memory?.saveContext?.({ input: 'Map UI screens' }, { output: JSON.stringify(fallback) });
  return fallback;
}

function buildUiFromAnalysis({ analysis, structure }) {
  const pagesById = new Map((analysis.pages || []).map((page) => [page.id, page]));
  const screens = structure.screens.map((screen) => {
    const page = pagesById.get(screen.sourcePageId);
    const endpoint = chooseEndpoint({ analysis, page });
    return {
      id: screen.id,
      route: screen.route,
      title: screen.title,
      kind: screen.kind,
      summary: page?.summary || `${screen.title} native screen`,
      sourcePageId: screen.sourcePageId,
      supportLevel: page?.supportLevel || 'native',
      styleTokens: page?.styleTokens || {},
      dataSource: {
        type: endpoint
          ? 'json'
          : page?.components.some((component) => component.nativeType === 'form')
            ? 'form'
            : page?.supportLevel === 'fallback'
              ? 'fallback-web'
              : 'static',
        endpoint: endpoint?.url || page?.components.find((component) => component.nativeType === 'form')?.action || null,
        cacheKey: `screen:${screen.id}`
      },
      components: preserveSemanticComponents(page?.components || [])
    };
  });

  return {
    screens,
    reusableComponents: inferReusableComponents(screens),
    unsupportedPages: screens
      .filter((screen) => screen.supportLevel !== 'native')
      .map((screen) => ({
        title: screen.title,
        url: pagesById.get(screen.sourcePageId)?.url || analysis.url,
        reason: screen.supportLevel === 'fallback'
          ? 'Complex interactions need a selective fallback page.'
          : 'This screen mixes native blocks with a fallback entry point.'
      }))
  };
}

function chooseEndpoint({ analysis, page }) {
  const samePageEndpoint = (page?.dataEndpoints || []).find((endpoint) => endpoint.kind === 'json' || endpoint.kind === 'graphql');
  if (samePageEndpoint) return samePageEndpoint;
  return (analysis.dataEndpoints || []).find((endpoint) => endpoint.kind === 'json');
}

function inferReusableComponents(screens) {
  const reusable = new Set(['NativeScaffold', 'SectionHeading']);
  for (const screen of screens) {
    for (const component of screen.components) {
      if (component.nativeType === 'hero' || component.nativeType === 'hero-banner') reusable.add('HeroBanner');
      if (component.nativeType === 'brand-header' || component.nativeType === 'nav-bar') reusable.add('BrandHeader');
      if (component.nativeType === 'promo-section') reusable.add('PromoSection');
      if (component.nativeType === 'product-carousel') reusable.add('ProductCarousel');
      if (component.nativeType === 'category-strip') reusable.add('CategoryStrip');
      if (component.nativeType === 'feature-grid' || component.nativeType === 'card-grid') reusable.add('FeatureGrid');
      if (component.nativeType === 'full-width-image-section' || component.nativeType === 'media-strip') reusable.add('FullWidthImageSection');
      if (component.nativeType === 'form') reusable.add('ValidatedForm');
      if (component.nativeType === 'list') reusable.add('ContentList');
      if (component.nativeType === 'button-group') reusable.add('ActionCluster');
    }
  }
  return [...reusable];
}

function preserveSemanticComponents(components) {
  return components.map((component) => {
    if (component.nativeType === 'card-grid' && /product/i.test(component.role || '')) {
      return { ...component, nativeType: 'product-carousel' };
    }
    if (component.nativeType === 'button-group' && /promo/i.test(component.role || '')) {
      return { ...component, nativeType: 'promo-section' };
    }
    return component;
  });
}

function mergeUi(fallback, candidate) {
  return {
    screens: Array.isArray(candidate?.screens) && candidate.screens.length ? candidate.screens : fallback.screens,
    reusableComponents: Array.isArray(candidate?.reusableComponents) && candidate.reusableComponents.length
      ? candidate.reusableComponents
      : fallback.reusableComponents,
    unsupportedPages: Array.isArray(candidate?.unsupportedPages) ? candidate.unsupportedPages : fallback.unsupportedPages
  };
}
