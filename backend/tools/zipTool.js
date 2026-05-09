import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import archiver from 'archiver';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';

export const zipTool = new DynamicStructuredTool({
  name: 'zip_output',
  description: 'Zips a generated app directory.',
  schema: z.object({ sourceDir: z.string(), zipPath: z.string() }),
  func: async ({ sourceDir, zipPath }) => {
    await zipDirectory(sourceDir, zipPath);
    return JSON.stringify({ zipPath });
  }
});

export async function zipDirectory(sourceDir, zipPath) {
  await fsPromises.mkdir(path.dirname(zipPath), { recursive: true });

  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    archive.glob('**/*', {
      cwd: sourceDir,
      ignore: [path.basename(zipPath)]
    });
    archive.finalize();
  });
}

