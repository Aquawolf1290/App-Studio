import { BufferMemory } from 'langchain/memory';

export function createAgentMemory() {
  return new BufferMemory({
    memoryKey: 'agent_history',
    returnMessages: true
  });
}

