// watcher.js — the patrol agent's checks. Every check is deterministic
// and really executed: run the tests, diff the README against the code,
// ask npm about dependency health, read the SonarQube gate status file.
// Findings come back as work items for the fixer.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, ROOT } from './util.js';

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, timeout: options.timeoutMs ?? 120_000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ code: error?.code ?? 0, stdout: String(stdout), stderr: String(stderr) });
      });
  });
}

export async function checkTests() {
  const res = await run('node', ['--test', '--test-reporter=tap'], { timeoutMs: 180_000 });
  const failLines = res.stdout.split('\n').filter((l) => l.startsWith('not ok'));
  const passCount = (res.stdout.match(/^ok /gm) || []).length;
  const findings = failLines.map((line) => ({
    type: 'test-failure',
    key: `test:${line.replace(/^not ok \d+ - /, '').trim()}`,
    detail: line.trim(),
  }));
  return { summary: `tests: ${passCount} passed, ${failLines.length} failed`, findings };
}

export function checkDocsDrift() {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const apiSection = (readme.split('## API of the guarded library')[1] ?? '').split('\n## ')[0];
  const documented = new Set([...apiSection.matchAll(/^- `(\w+)/gm)].map((m) => m[1]));
  const source = readFileSync(join(ROOT, 'src/freight-rules.js'), 'utf8');
  const exported = new Set(
    [...source.matchAll(/export (?:function|const) (\w+)/g)].map((m) => m[1]),
  );
  const findings = [];
  for (const name of exported) {
    if (!documented.has(name)) {
      findings.push({ type: 'doc-drift', key: `doc:missing:${name}`, detail: `${name} is exported but not documented in README` });
    }
  }
  for (const name of documented) {
    if (!exported.has(name)) {
      findings.push({ type: 'doc-drift', key: `doc:stale:${name}`, detail: `${name} is documented in README but no longer exported` });
    }
  }
  return { summary: `docs drift: ${findings.length} item(s)`, findings };
}

export async function checkDeps() {
  const outdated = await run('npm', ['outdated', '--json']);
  let outdatedNames = [];
  try { outdatedNames = Object.keys(JSON.parse(outdated.stdout || '{}')); } catch { /* npm prints nothing when clean */ }
  const audit = await run('npm', ['audit', '--json']);
  let vulns = 0;
  try {
    const parsed = JSON.parse(audit.stdout || '{}');
    vulns = parsed?.metadata?.vulnerabilities?.total ?? 0;
  } catch { /* audit unavailable offline */ }
  const findings = [];
  if (vulns > 0) {
    findings.push({ type: 'dep-vuln', key: 'deps:audit', detail: `npm audit reports ${vulns} vulnerabilit(ies) — review before updating` });
  }
  return { summary: `deps: ${outdatedNames.length} outdated (${outdatedNames.join(', ') || 'none'}), ${vulns} audit vulnerabilit(ies)`, findings };
}

export function checkSonar() {
  const status = readJson(join(ROOT, 'state/sonar-status.json'), null);
  if (!status) {
    return {
      summary: 'sonar: not connected yet (import into SonarQube Cloud pending)',
      findings: [{ type: 'sonar-not-connected', key: 'sonar:connect', detail: 'Repository not yet imported into SonarQube Cloud; quality gate status unknown.' }],
    };
  }
  const findings = [];
  if (status.qualityGate && status.qualityGate !== 'OK') {
    findings.push({ type: 'sonar-gate', key: 'sonar:gate', detail: `quality gate is ${status.qualityGate}` });
  }
  for (const issue of status.openIssues ?? []) {
    findings.push({ type: 'sonar-issue', key: `sonar:${issue.key}`, detail: `${issue.severity} ${issue.rule}: ${issue.message} (${issue.file}:${issue.line})` });
  }
  return { summary: `sonar: gate=${status.qualityGate ?? 'unknown'}, ${status.openIssues?.length ?? 0} open issue(s)`, findings };
}

export async function patrol() {
  const results = [];
  results.push(await checkTests());
  results.push(checkDocsDrift());
  results.push(await checkDeps());
  results.push(checkSonar());
  return results;
}
