import { ChatPromptTemplate } from '@langchain/core/prompts';
import { createModel, hasOpenAI } from './llm.js';
import { conversionModeSchema } from './schemas.js';

export async function runConversionModeAgent({ analysis, memory }) {
  const heuristic = inferConversionMode(analysis);

  if (hasOpenAI()) {
    const model = createModel().withStructuredOutput(conversionModeSchema, { name: 'ConversionMode' });
    const prompt = ChatPromptTemplate.fromMessages([
      ['system', [
        'Classify the website for native app reconstruction.',
        'The goal is a real native app, not a website wrapper.',
        'Choose native-reconstruction whenever the content can be mapped into native lists, cards, forms, or navigation.',
        'Choose native-reconstruction-with-fallback only when a selective fallback is still required for unsupported pages.',
        'Keep reasons concise and practical.'
      ].join(' ')],
      ['human', 'Website analysis: {analysis}\nHeuristic recommendation: {heuristic}']
    ]);
    const chain = prompt.pipe(model);
    const output = await chain.invoke({
      analysis: JSON.stringify(analysis),
      heuristic: JSON.stringify(heuristic)
    });
    const normalized = normalizeConversionProfile(output, heuristic);
    await memory?.saveContext?.({ input: 'Choose conversion mode' }, { output: JSON.stringify(normalized) });
    return normalized;
  }

  await memory?.saveContext?.({ input: 'Choose conversion mode' }, { output: JSON.stringify(heuristic) });
  return heuristic;
}

export function inferConversionMode(analysis) {
  const category = analysis.siteCategory || 'generic';
  const mobile = analysis.mobileSignals || {};
  const pageKinds = new Set((analysis.pages || []).map((page) => page.kind));
  const unsupportedPages = (analysis.pages || []).filter((page) => page.supportLevel !== 'native');
  const hasForms = (analysis.forms || []).length > 0;
  const hasApiSignals = (analysis.dataEndpoints || []).length > 0;
  const dashboardSignals =
    category === 'dashboard' ||
    category === 'portal' ||
    ((pageKinds.has('dashboard') || pageKinds.has('account')) && !['ecommerce', 'blog', 'marketing'].includes(category));

  if (category === 'ecommerce' || category === 'blog' || hasForms || hasApiSignals) {
    return {
      siteReadiness: 'content-structured',
      conversionMode: unsupportedPages.length ? 'native-reconstruction-with-fallback' : 'native-reconstruction',
      layoutStrategy: 'mobile-first',
      confidence: unsupportedPages.length ? 0.79 : 0.88,
      summary: 'The website has enough structure to rebuild the primary user journeys as native screens.',
      reasons: [
        category === 'ecommerce' ? 'Catalog, product, and CTA patterns map well to native cards and lists.' : 'The page structure is readable enough for native reconstruction.',
        hasForms ? 'Forms can be converted into native validated inputs.' : 'Navigation and content sections can be mapped into reusable native blocks.',
        unsupportedPages.length ? 'Only edge routes need selective fallback.' : 'The core pages can stay fully native.'
      ],
      recommendedEnhancements: [
        'Use native stack and tab navigation instead of page reloads.',
        'Cache fetched payloads locally for offline startup and repeat visits.',
        'Add native media upload and push notifications around the core journeys.'
      ]
    };
  }

  if (dashboardSignals || mobile.likelyDesktopPortal) {
    return {
      siteReadiness: 'portal-complex',
      conversionMode: 'native-reconstruction-with-fallback',
      layoutStrategy: 'dashboard-density',
      confidence: 0.83,
      summary: 'This site needs a native-first app shell with structured screens and selective fallback for the most complex pages.',
      reasons: [
        'The content includes portal or dashboard-style workflows.',
        mobile.tableCount > 0 ? 'Tabular or dense workflows need custom native layouts.' : 'Some interactions are too complex to reconstruct perfectly in one pass.',
        unsupportedPages.length ? 'A small number of pages should remain hybrid fallbacks.' : 'The main journeys can still be reconstructed natively.'
      ],
      recommendedEnhancements: [
        'Promote dashboards, schedules, and forms into dedicated native screens.',
        'Use a selective fallback only for unsupported pages, not as the main experience.',
        'Persist session and cached data locally for faster repeat visits.'
      ]
    };
  }

  return {
    siteReadiness: 'interaction-heavy',
    conversionMode: 'native-reconstruction-with-fallback',
    layoutStrategy: 'adaptive-native',
    confidence: 0.72,
    summary: 'The site can still become a native app, but some sections will need a hybrid bridge until richer reconstruction rules are added.',
    reasons: [
      'The structure is mixed and not every page maps cleanly into reusable native blocks yet.',
      unsupportedPages.length ? 'Unsupported sections have already been identified.' : 'The parser found content but limited interaction detail.',
      'A hybrid fallback should remain an edge-case safety net only.'
    ],
    recommendedEnhancements: [
      'Keep primary navigation, content feeds, and forms native.',
      'Isolate unsupported pages behind explicit fallback routes.',
      'Expand parser rules for repeated cards, tables, and dense layouts.'
    ]
  };
}

function normalizeConversionProfile(candidate, fallback) {
  const confidence = Number(candidate?.confidence);
  return {
    siteReadiness: candidate?.siteReadiness || fallback.siteReadiness,
    conversionMode: candidate?.conversionMode || fallback.conversionMode,
    layoutStrategy: candidate?.layoutStrategy || fallback.layoutStrategy,
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : fallback.confidence,
    summary: candidate?.summary || fallback.summary,
    reasons: Array.isArray(candidate?.reasons) && candidate.reasons.length ? candidate.reasons.slice(0, 4) : fallback.reasons,
    recommendedEnhancements: Array.isArray(candidate?.recommendedEnhancements) && candidate.recommendedEnhancements.length
      ? candidate.recommendedEnhancements.slice(0, 4)
      : fallback.recommendedEnhancements
  };
}
