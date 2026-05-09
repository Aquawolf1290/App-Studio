import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getConversionJobRecord, getOutputRootForJob, saveJob } from './conversionService.js';

export async function ensureExpoProjectForJob(jobId) {
  const job = await getConversionJobRecord(jobId);
  if (!job) {
    const error = new Error('Conversion job not found');
    error.status = 404;
    throw error;
  }

  const projectDir = path.join(getOutputRootForJob(jobId), 'mobile-app');
  const generatedPath = path.join(projectDir, 'src', 'config', 'generated.json');
  const generated = await readJson(generatedPath);

  if (job.expoProject?.projectId) {
    await persistProjectConfig(generatedPath, generated, job.expoProject);
    return job.expoProject;
  }

  if (generated?.easProjectId) {
    const expoProject = {
      projectId: generated.easProjectId,
      owner: generated.expoOwner || process.env.EXPO_OWNER || null,
      linkedAt: new Date().toISOString(),
      source: 'generated-config'
    };
    await saveJob({ jobId, expoProject });
    return expoProject;
  }

  if (process.env.EXPO_PROJECT_ID) {
    const expoProject = {
      projectId: process.env.EXPO_PROJECT_ID,
      owner: process.env.EXPO_OWNER || generated?.expoOwner || null,
      linkedAt: new Date().toISOString(),
      source: 'env'
    };
    await persistProjectConfig(generatedPath, generated, expoProject);
    await saveJob({ jobId, expoProject });
    return expoProject;
  }

  if (!process.env.EXPO_TOKEN || !process.env.EXPO_OWNER) {
    return null;
  }

  const env = {
    ...process.env,
    EXPO_TOKEN: process.env.EXPO_TOKEN,
    EXPO_OWNER: process.env.EXPO_OWNER
  };

  const existing = await readProjectInfo(projectDir, env);
  if (existing?.projectId) {
    await persistProjectConfig(generatedPath, generated, existing);
    await saveJob({ jobId, expoProject: existing });
    return existing;
  }

  const initResult = await runNpxCommand(['eas-cli@latest', 'project:init', '--non-interactive', '--force'], projectDir, env);
  if (initResult.code !== 0) {
    const createdFromInit = parseProjectFromText(`${initResult.stdout}\n${initResult.stderr}`, env);
    if (createdFromInit?.projectId) {
      await persistProjectConfig(generatedPath, generated, createdFromInit);
      await saveJob({ jobId, expoProject: createdFromInit });
      return createdFromInit;
    }

    const error = new Error(initResult.stderr.trim() || 'Failed to create/link Expo project');
    error.status = 500;
    throw error;
  }

  const created = await readProjectInfo(projectDir, env);
  if (!created?.projectId) {
    const error = new Error('Expo project was initialized but projectId could not be determined');
    error.status = 500;
    throw error;
  }

  await persistProjectConfig(generatedPath, generated, created);
  await saveJob({ jobId, expoProject: created });
  return created;
}

async function readProjectInfo(projectDir, env) {
  const infoResult = await runNpxCommand(['eas-cli@latest', 'project:info'], projectDir, env);
  if (infoResult.code !== 0) return null;

  return parseProjectFromText(`${infoResult.stdout}\n${infoResult.stderr}`, env);
}

async function persistProjectConfig(generatedPath, generated, expoProject) {
  if (!generated) return;
  const next = {
    ...generated,
    expoOwner: expoProject.owner || generated.expoOwner || null,
    easProjectId: expoProject.projectId
  };
  await fs.writeFile(generatedPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function runCommand(command, args, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, shell: false, windowsHide: true });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }));
    child.on('error', (error) => resolve({ stdout, stderr: `${stderr}\n${error.message}`, code: 1 }));
  });
}

async function runNpxCommand(args, cwd, env) {
  if (process.platform === 'win32') {
    return runCommand('cmd.exe', ['/c', 'npx.cmd', ...args], cwd, env);
  }

  return runCommand('npx', args, cwd, env);
}

function extractUuid(text) {
  const match = text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i);
  return match ? match[0] : null;
}

function extractOwner(text) {
  const accountMatch = text.match(/@?([a-zA-Z0-9_-]+)\/[a-zA-Z0-9._-]+/);
  return accountMatch ? accountMatch[1] : null;
}

function parseProjectFromText(text, env) {
  const projectId = extractUuid(text);
  if (!projectId) return null;

  return {
    projectId,
    owner: env.EXPO_OWNER || extractOwner(text) || null,
    linkedAt: new Date().toISOString(),
    source: 'eas-cli'
  };
}
