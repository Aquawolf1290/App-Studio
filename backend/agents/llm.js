import { ChatOpenAI } from '@langchain/openai';

export function hasOpenAI() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function createModel() {
  if (!hasOpenAI()) return null;

  return new ChatOpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    temperature: 0.2
  });
}

