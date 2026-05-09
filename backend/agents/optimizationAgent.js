import { ChatPromptTemplate } from '@langchain/core/prompts';
import { createModel, hasOpenAI } from './llm.js';
import { optimizationSchema } from './schemas.js';

export async function runOptimizationAgent({ analysis, structure, ui, conversionProfile, memory }) {
  if (hasOpenAI()) {
    const model = createModel().withStructuredOutput(optimizationSchema, { name: 'OptimizationPlan' });
    const prompt = ChatPromptTemplate.fromMessages([
      ['system', 'Suggest concise product, offline, performance, and native UX improvements for a generated mobile app.'],
      ['human', 'Analysis: {analysis}\nConversion profile: {conversionProfile}\nStructure: {structure}\nUI: {ui}']
    ]);
    const chain = prompt.pipe(model);
    const output = await chain.invoke({
      analysis: JSON.stringify(analysis),
      conversionProfile: JSON.stringify(conversionProfile),
      structure: JSON.stringify(structure),
      ui: JSON.stringify(ui)
    });
    await memory?.saveContext?.({ input: 'Optimize app' }, { output: JSON.stringify(output) });
    return output;
  }

  const output = {
    suggestions: [
      'Promote the highest-traffic journeys into native screens first and keep fallback pages isolated.',
      structure.appType === 'dashboard'
        ? 'Use denser list and metric layouts for dashboard screens instead of long content stacks.'
        : 'Use native cards, lists, and forms instead of mirroring website sections one-to-one.',
      'Store recent payloads locally so the app opens with content even before the network finishes.'
    ],
    offlineStrategy: 'Cache screen payloads and screen schemas in local storage or SQLite, then revalidate in the background on app open.',
    notificationIdeas: [
      'Send content update alerts for new posts, products, or account events.',
      'Deep link notifications directly into native screens instead of generic landing pages.',
      'Group notifications by content type so users can opt into what matters to them.'
    ],
    performancePlan: [
      'Use lazy image loading and deferred data requests for below-the-fold sections.',
      'Avoid re-rendering every screen block by keeping block props stable and screen data normalized.',
      'Preload the first two navigation targets after app launch.'
    ]
  };
  await memory?.saveContext?.({ input: 'Optimize app' }, { output: JSON.stringify(output) });
  return output;
}
