import { spawn } from 'node:child_process';

export async function runCommand(command, args, cwd, env) {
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

export function parseJsonFromText(text) {
  const value = String(text || '');
  const candidates = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reverse();

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Keep scanning.
    }
  }

  const firstSquare = value.indexOf('[');
  const lastSquare = value.lastIndexOf(']');
  if (firstSquare >= 0 && lastSquare > firstSquare) {
    try {
      return JSON.parse(value.slice(firstSquare, lastSquare + 1));
    } catch {
      // Keep scanning for object payloads.
    }
  }

  const firstCurly = value.indexOf('{');
  const lastCurly = value.lastIndexOf('}');
  if (firstCurly >= 0 && lastCurly > firstCurly) {
    try {
      return JSON.parse(value.slice(firstCurly, lastCurly + 1));
    } catch {
      return null;
    }
  }

  return null;
}

export function getNpxCommand() {
  return process.platform === 'win32' ? 'cmd.exe' : 'npx';
}

export function getNpxArgs(args) {
  return process.platform === 'win32' ? ['/c', 'npx.cmd', ...args] : args;
}

export function getNpmCommand() {
  return process.platform === 'win32' ? 'cmd.exe' : 'npm';
}

export function getNpmArgs(args) {
  return process.platform === 'win32' ? ['/c', 'npm.cmd', ...args] : args;
}

export function normalizeExpoStatus(status) {
  const value = String(status || 'in-queue').trim().toLowerCase().replace(/_/g, '-');
  if (value === 'new' || value === 'pending') return 'queued';
  if (value === 'finished') return 'finished';
  if (value === 'in-queue' || value === 'queued') return 'in-queue';
  if (value === 'in-progress') return 'in-progress';
  if (value === 'errored') return 'failed';
  return value || 'in-queue';
}

export function extractUuid(text) {
  const value = typeof text === 'string' ? text : '';
  const match = value.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i);
  return match ? match[0] : null;
}

export function sanitizeLogs(text) {
  return String(text || '').trim().split(/\r?\n/).slice(-30).join('\n');
}
