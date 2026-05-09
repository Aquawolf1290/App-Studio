import { scraperTool } from '../tools/scraperTool.js';

export async function runWebsiteAnalyzerAgent({ url, memory }) {
  const scraped = JSON.parse(await scraperTool.invoke({ url }));
  await memory?.saveContext?.(
    { input: `Analyze website ${url}` },
    { output: JSON.stringify(scraped) }
  );

  return {
    agent: 'website-analyzer',
    toolsUsed: [scraperTool.name],
    ...scraped
  };
}
