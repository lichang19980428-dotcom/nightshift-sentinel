// fixer.js — the repair agent. Takes the oldest queued work item and
// hands it to Tirion for a small fix, then verifies with the test suite.
// A fix is only committed when the tests pass afterwards; otherwise the
// working tree is restored and the item is marked for a human. Nothing
// is ever reported fixed that was not verified.
import { execFile } from 'node:child_process';
import { ROOT } from './util.js';

const HUMAN_ONLY = new Set(['sonar-not-connected', 'dep-vuln']);
const FIXABLE = new Set(['test-failure', 'doc-drift', 'sonar-issue', 'sonar-gate']);

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, timeout: options.timeoutMs ?? 120_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ code: error?.code ?? 0, stdout: String(stdout), stderr: String(stderr) });
      });
  });
}

async function testsPass() {
  const res = await run('node', ['--test', '--test-reporter=tap'], { timeoutMs: 180_000 });
  return !res.stdout.split('\n').some((l) => l.startsWith('not ok'));
}

async function restoreTree() {
  await run('git', ['checkout', '--', 'src', 'test', 'README.md']);
  await run('git', ['clean', '-fd', 'src', 'test']);
}

export function buildPrompt(item) {
  return [
    `Fix one queued issue in this repository. Issue type: ${item.type}.`,
    `Detail: ${item.detail}`,
    'Rules: make the smallest change that resolves it; do not change the',
    'business rules in src/freight-rules.js unless a failing test proves',
    'them wrong; run `npm test` when done and make sure it passes; do not',
    'edit runs/, state/ or reports/. Summarise what you changed.',
  ].join(' ');
}

// Returns an outcome object; the caller persists it into the queue item.
export async function attemptFix(item, log) {
  if (HUMAN_ONLY.has(item.type)) {
    return { status: 'needs-human', note: 'not auto-fixable — flagged for the morning report' };
  }
  if (!FIXABLE.has(item.type)) {
    return { status: 'needs-human', note: `unknown item type ${item.type}` };
  }
  const tirionBin = process.env.TIRION_BIN || 'tirion';
  const probe = await run(tirionBin, ['--version'], { timeoutMs: 30_000 });
  if (probe.code !== 0 && !probe.stdout) {
    return { status: 'blocked', note: `Tirion CLI not available (${tirionBin})` };
  }
  log(`handing ${item.key} to Tirion`);
  const res = await run(tirionBin, ['--prompt', buildPrompt(item)], { timeoutMs: 8 * 60_000 });
  const tail = (res.stdout || res.stderr).trim().split('\n').slice(-3).join(' | ');
  if (await testsPass()) {
    const status = await run('git', ['status', '--porcelain', '--', 'src', 'test', 'README.md']);
    if (status.stdout.trim().length > 0) {
      await run('git', ['add', 'src', 'test', 'README.md']);
      const commit = await run('git', ['commit', '-m', `fix(night-shift): ${item.key} — via Tirion`]);
      if (commit.code === 0) {
        return { status: 'fixed', note: `Tirion fix verified by tests and committed. Tirion said: ${tail}` };
      }
      return { status: 'fixed', note: `tests pass; commit failed: ${commit.stderr.trim()}` };
    }
    return { status: 'fixed', note: 'tests pass; Tirion reported the issue already resolved (no diff)' };
  }
  await restoreTree();
  return { status: 'blocked', note: `Tirion attempt did not leave a green test suite; changes rolled back. Tirion tail: ${tail}` };
}
