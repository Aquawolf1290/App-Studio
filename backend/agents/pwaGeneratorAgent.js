import { buildPwaFiles } from '../tools/templateRenderer.js';

export async function runPwaGeneratorAgent({ analysis, structure, memory }) {
  const output = buildPwaFiles({ analysis, structure });
  await memory?.saveContext?.({ input: 'Generate PWA files' }, { output: JSON.stringify(output) });
  return output;
}

