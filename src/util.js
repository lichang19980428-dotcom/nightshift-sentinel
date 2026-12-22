// util.js — shared plumbing: timestamps, run log, atomic JSON state.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function stamp(date = new Date()) {
  return date.toISOString();
}

export function logLine(runsDir, scope, message) {
  const line = `[${stamp()}] [${scope}] ${message}`;
  console.log(line);
  mkdirSync(runsDir, { recursive: true });
  const day = stamp().slice(0, 10);
  appendFileSync(join(runsDir, `run-${day}.log`), line + '\n', 'utf8');
  return line;
}

// Atomic JSON write: write to a temp file then rename, so a power cut
// mid-write can never leave a half-written state file behind.
export function writeJsonAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, path);
}

export function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}
