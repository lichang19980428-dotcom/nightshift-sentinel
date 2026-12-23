// shift.js — the night-shift loop. Two Omega agents (Watcher + Fixer)
// work in rounds. Every step is persisted before moving on, so killing
// the process at any point loses at most the step in flight; on restart
// the loop resumes from state/checkpoint.json and the on-disk queue.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logLine, readJson, stamp, writeJsonAtomic, ROOT } from './util.js';
import { patrol } from './watcher.js';
import { attemptFix } from './fixer.js';
import { summariseRound } from './model.js';

const RUNS = join(ROOT, 'runs');
const STATE = join(ROOT, 'state');
const CHECKPOINT = join(STATE, 'checkpoint.json');
const QUEUE = join(STATE, 'queue.json');

function loadDotEnv() {
  const path = join(ROOT, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const log = (scope, msg) => logLine(RUNS, scope, msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function enqueue(queue, findings) {
  let added = 0;
  for (const f of findings) {
    const existing = queue.items.find((i) => i.key === f.key);
    if (existing) {
      existing.lastSeen = stamp();
      if (existing.status === 'fixed') existing.status = 'queued', existing.note = 'reappeared after fix';
      continue;
    }
    queue.items.push({
      id: `q${queue.items.length + 1}-${Date.now().toString(36)}`,
      ...f, status: 'queued', attempts: 0,
      firstSeen: stamp(), lastSeen: stamp(), history: [],
    });
    added++;
  }
  return added;
}

async function oneRound(cp, queue) {
  cp.round++;
  log('shift', `round ${cp.round} start`);
  const results = await patrol();
  let newFindings = 0;
  for (const r of results) {
    log('watcher', r.summary);
    newFindings += enqueue(queue, r.findings);
  }
  // Reconcile: an open item whose finding no longer reproduces is cleared,
  // so the queue never fills with ghosts of already-gone problems.
  const liveKeys = new Set(results.flatMap((r) => r.findings.map((f) => f.key)));
  for (const item of queue.items) {
    if ((item.status === 'queued' || item.status === 'blocked') && !liveKeys.has(item.key)) {
      item.status = 'cleared';
      item.history.push({ at: stamp(), status: 'cleared', note: 'finding no longer reproduces' });
      log('watcher', `cleared stale queue item ${item.key}`);
    }
  }
  cp.stats.roundsCompleted++;
  cp.stats.findingsTotal += newFindings;
  log('watcher', `queued ${newFindings} new item(s); queue depth ${queue.items.filter((i) => i.status === 'queued').length}`);

  const next = queue.items.find((i) => i.status === 'queued');
  if (next) {
    next.status = 'fixing';
    writeJsonAtomic(QUEUE, queue);
    log('fixer', `working on ${next.key} (${next.type}) attempt ${next.attempts + 1}`);
    const outcome = await attemptFix(next, (m) => log('fixer', m));
    next.attempts++;
    next.status = outcome.status;
    next.history.push({ at: stamp(), status: outcome.status, note: outcome.note });
    if (outcome.status === 'fixed') cp.stats.fixed++;
    if (outcome.status === 'needs-human') cp.stats.needsHuman++;
    if (outcome.status === 'blocked') cp.stats.blocked++;
    log('fixer', `${next.key} -> ${outcome.status}: ${outcome.note}`);
  } else {
    log('fixer', 'queue empty — nothing to repair this round');
  }

  const summary = await summariseRound({ round: cp.round, results, queue });
  log('crew', `round ${cp.round} summary: ${summary.text}${summary.modelUsed ? '' : ' (model unavailable — template summary)'}`);

  cp.lastRoundAt = stamp();
  writeJsonAtomic(QUEUE, queue);
  writeJsonAtomic(CHECKPOINT, cp);
  log('shift', `round ${cp.round} done; checkpoint saved`);
}

async function main() {
  loadDotEnv();
  const once = process.argv.includes('--once');
  const intervalMs = Math.max(1, Number(process.env.ROUND_INTERVAL_MINUTES || 10)) * 60_000;
  const cp = readJson(CHECKPOINT, null) ?? {
    shiftStartedAt: stamp(), round: 0,
    stats: { roundsCompleted: 0, findingsTotal: 0, fixed: 0, needsHuman: 0, blocked: 0 },
    lastRoundAt: null,
  };
  const queue = readJson(QUEUE, { items: [] });
  const resumed = cp.round > 0 || queue.items.length > 0;
  log('shift', `night shift ${resumed ? 'RESUMED' : 'started'} — shift began ${cp.shiftStartedAt}, ${cp.stats.roundsCompleted} round(s) already completed, ${queue.items.length} item(s) in queue`);

  let stopping = false;
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      log('shift', `received ${sig} — checkpoint already on disk; exiting cleanly`);
      stopping = true;
      process.exit(0);
    });
  }

  for (;;) {
    try {
      await oneRound(cp, queue);
    } catch (error) {
      log('shift', `round error (will retry next round): ${error.message}`);
      writeJsonAtomic(CHECKPOINT, cp);
      writeJsonAtomic(QUEUE, queue);
    }
    if (once || stopping) break;
    log('shift', `sleeping ${intervalMs / 60_000} min until next round`);
    await sleep(intervalMs);
  }
  log('shift', 'shift process exiting');
}

main().catch((error) => {
  log('shift', `fatal: ${error.stack ?? error.message}`);
  process.exitCode = 1;
});
