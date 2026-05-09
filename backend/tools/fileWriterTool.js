import fs from 'node:fs/promises';
import path from 'node:path';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';

export const fileWriterTool = new DynamicStructuredTool({
  name: 'file_writer',
  description: 'Writes generated file objects to a target directory.',
  schema: z.object({
    baseDir: z.string(),
    files: z.array(z.object({ path: z.string(), content: z.string() }))
  }),
  func: async ({ baseDir, files }) => {
    await writeFiles(baseDir, files);
    return JSON.stringify({ written: files.length });
  }
});

export async function writeFiles(baseDir, files) {
  await fs.mkdir(baseDir, { recursive: true });

  for (const file of files) {
    const safePath = path.normalize(file.path).replace(/^(\.\.[/\\])+/, '');
    const target = path.resolve(baseDir, safePath);
    if (!target.startsWith(path.resolve(baseDir))) {
      throw new Error(`Refusing to write outside output directory: ${file.path}`);
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
  }
}

