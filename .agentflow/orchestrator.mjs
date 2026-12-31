#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { startDashboard } from './dashboard.mjs';
import {
  appendSecurityReport,
  evaluateWaivers,
  exitCodeForVerdict,
  loadAllowlist,
  loadConfig,
  resolveNpmSpawnSpec,
  runSecurityScan,
  saveFindings,
} from './security-scanner.mjs';

const BOOL_FLAGS = new Set(['--docs-only', '--record', '--create-tasks', '--no-cache']);

function getFlag(args, flag) {
  const i = args.indexOf(flag);
  return i !== -1 && i + 1 < args.length ? args[i + 1] : undefined;
}

function hasFlag(args, flag) {
  return args.includes(flag);
}

function getPositional(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      if (!BOOL_FLAGS.has(args[i])) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function writeText(p, text) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text, 'utf-8');
}

function readJson(p, fallback) {
  if (!existsSync(p)) return fallback;
  return JSON.parse(readFileSync(p, 'utf-8'));
}

function renderHistory(reg) {
  const lines = [
    '# Project Task History',
    '',
    '| ID | Title | Type | Status | ADR | Docs | Tests | Security | Updated |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  ];
  for (const t of [...reg.tasks].sort((a, b) => b.id.localeCompare(a.id))) {
    lines.push(
      '| [' + t.id + '](./' + t.id + '.md) | ' + t.title + ' | `' + t.type + '` | `' + t.status +
      '` | ' + ((t.adrs && t.adrs.length) ? t.adrs.join(', ') : '—') +
      ' | ' + (t.docVersion ? 'v' + t.docVersion : '—') +
      ' | `' + (t.testStatus || 'pending') + '` | `' + (t.securityStatus || 'pending') + '` | ' + t.updatedAt + ' |'
    );
  }
  return lines.join('\n') + '\n';
}

function createTask(rootDir, title, type = 'feature', summary = '') {
  const regPath = join(rootDir, 'docs', 'tasks', 'registry.json');
  const reg = readJson(regPath, { lastNumber: 0, tasks: [] });
  const nextNum = reg.lastNumber + 1;
  const id = 'TASK-' + String(nextNum).padStart(4, '0');
  const date = today();
  const task = {
    id, title, type, status: 'open', createdAt: date, updatedAt: date,
    adrs: [], testStatus: 'pending', securityStatus: 'pending', summary,
  };
  reg.lastNumber = nextNum;
  reg.tasks.push(task);
  writeText(regPath, JSON.stringify(reg, null, 2) + '\n');
  writeText(join(rootDir, 'docs', 'tasks', 'HISTORY.md'), renderHistory(reg));
  writeText(
    join(rootDir, 'docs', 'tasks', id + '.md'),
    '# ' + id + ': ' + title + '\n\n- **Type**: `' + type + '`\n- **Status**: `open`\n- **Created**: ' + date +
    '\n\n## Goal & Scope\n\n' + (summary || '_Describe task scope._') +
    '\n\n## Dialogue & Agreed Decisions\n\n_Pending._\n\n## Related ADRs\n\n_None._\n\n## Changed Files\n\n_Pending._\n\n## QA Verification\n\n- Status: `pending`\n'
  );
  return task;
}

function updateTask(rootDir, taskId, status, patch = {}) {
  const regPath = join(rootDir, 'docs', 'tasks', 'registry.json');
  const reg = readJson(regPath, { lastNumber: 0, tasks: [] });
  const t = reg.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error('Task not found: ' + taskId);
  if (status) t.status = status;
  if (patch.tests) t.testStatus = patch.tests;
  if (patch.security) t.securityStatus = patch.security;
  if (patch.addAdr && !t.adrs.includes(patch.addAdr)) t.adrs.push(patch.addAdr);
  if (patch.docVersion) t.docVersion = patch.docVersion;
  t.updatedAt = today();
  writeText(regPath, JSON.stringify(reg, null, 2) + '\n');
  writeText(join(rootDir, 'docs', 'tasks', 'HISTORY.md'), renderHistory(reg));
  return t;
}

function validateDocs(rootDir) {
  const errors = [];
  const required = [
    '.agentflow/config.json',
    'docs/VERSION.json',
    'docs/CHANGELOG.md',
    'docs/ARCHITECTURE.md',
    'docs/FEATURES.md',
    'docs/AGENTS_WORKFLOW.md',
    'docs/adr/INDEX.md',
    'docs/tasks/registry.json',
    'docs/tasks/HISTORY.md',
    'docs/qa/TEST_REPORTS.md',
    'docs/security/allowlist.json',
    'docs/security/SECURITY_REPORTS.md',
  ];
  for (const rel of required) {
    if (!existsSync(join(rootDir, rel))) errors.push('Missing required file: ' + rel);
  }
  const ver = readJson(join(rootDir, 'docs', 'VERSION.json'), { docVersion: '' });
  if (!/^\d+\.\d+\.\d+$/.test(ver.docVersion || '')) {
    errors.push('Invalid docVersion in docs/VERSION.json');
  } else if (!existsSync(join(rootDir, 'docs', 'versions', 'v' + ver.docVersion, 'SNAPSHOT.md'))) {
    errors.push('Missing snapshot docs/versions/v' + ver.docVersion + '/SNAPSHOT.md');
  }
  const { allowlist, parseError } = loadAllowlist(rootDir);
  if (parseError) errors.push(parseError);
  else {
    for (const f of evaluateWaivers(allowlist).findings) {
      errors.push(f.ruleId + ': ' + f.title);
    }
  }
  return { valid: errors.length === 0, docVersion: ver.docVersion, errors };
}

function runVerifyCommand(rootDir, cmdLine) {
  const parts = cmdLine.trim().split(/\s+/);
  if (parts.length === 0) return true;
  if (parts[0] === 'npm') {
    const spec = resolveNpmSpawnSpec(parts.slice(1));
    const r = spawnSync(spec.command, spec.args, { cwd: rootDir, stdio: 'inherit', shell: false });
    return r.status === 0;
  }
  const r = spawnSync(parts[0], parts.slice(1), { cwd: rootDir, stdio: 'inherit', shell: false });
  return r.status === 0;
}

const args = process.argv.slice(2);
const cmd = args[0];
const rest = args.slice(1);
const rootDir = process.cwd();

if (!cmd || cmd === 'help' || cmd === '--help') {
  console.log('AgentFlow Orchestrator CLI: status | task:new | task:status | adr:new | docs:bump | dispatch | security:scan | dashboard | verify');
  process.exit(0);
}

if (cmd === 'status') {
  const cfg = loadConfig(rootDir);
  const ver = readJson(join(rootDir, 'docs', 'VERSION.json'), { docVersion: '1.0.0' });
  const reg = readJson(join(rootDir, 'docs', 'tasks', 'registry.json'), { tasks: [] });
  const gov = validateDocs(rootDir);
  console.log('=== AgentFlow Status (' + (cfg.projectName || 'Project') + ') ===');
  console.log('Docs Version: v' + ver.docVersion + ' | Tasks: ' + reg.tasks.length + ' | Governance: ' + (gov.valid ? 'VALID' : 'ERRORS'));
  for (const e of gov.errors) console.error('  ERROR: ' + e);
  process.exit(gov.valid ? 0 : 1);
}

if (cmd === 'task:new') {
  const title = getPositional(rest)[0];
  if (!title) { console.error('Task title required'); process.exit(1); }
  const created = createTask(rootDir, title, getFlag(rest, '--type') || 'feature', getFlag(rest, '--summary') || '');
  console.log('Created ' + created.id + ': ' + created.title);
  process.exit(0);
}

if (cmd === 'task:status') {
  const taskId = getPositional(rest)[0];
  if (!taskId) { console.error('Task ID required'); process.exit(1); }
  const t = updateTask(rootDir, taskId, getFlag(rest, '--status'), {
    tests: getFlag(rest, '--tests'),
    security: getFlag(rest, '--security'),
  });
  console.log('Updated ' + t.id + ' -> status=' + t.status + ', tests=' + t.testStatus + ', security=' + t.securityStatus);
  process.exit(0);
}

if (cmd === 'adr:new') {
  const title = getPositional(rest)[0];
  if (!title) { console.error('ADR title required'); process.exit(1); }
  const adrDir = join(rootDir, 'docs', 'adr');
  mkdirSync(adrDir, { recursive: true });
  const existing = readdirSync(adrDir).filter((f) => /^ADR-\d{4}/.test(f));
  let max = 0;
  for (const f of existing) { const m = f.match(/^ADR-(\d{4})/); if (m) max = Math.max(max, Number(m[1])); }
  const id = 'ADR-' + String(max + 1).padStart(4, '0');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'decision';
  const file = id + '-' + slug + '.md';
  const taskId = getFlag(rest, '--task');
  writeText(
    join(adrDir, file),
    '# ' + id + ': ' + title + '\n\n- **Status**: Accepted\n- **Date**: ' + today() + '\n- **Task**: ' + (taskId || 'N/A') +
    '\n\n## Context\n\n_Pending._\n\n## Decision\n\n_Pending._\n\n## Alternatives Considered\n\n- _Pending._\n\n## Consequences\n\n- _Pending._\n'
  );
  const idxPath = join(adrDir, 'INDEX.md');
  const idxText = existsSync(idxPath) ? readFileSync(idxPath, 'utf-8') : '# ADR Index\n\n| ID | Title | Status | Task | Date |\n| :--- | :--- | :--- | :--- | :--- |\n';
  writeText(idxPath, idxText.trimEnd() + '\n| [' + id + '](./' + file + ') | ' + title + ' | Accepted | ' + (taskId || '—') + ' | ' + today() + ' |\n');
  if (taskId) { try { updateTask(rootDir, taskId, undefined, { addAdr: id }); } catch {} }
  console.log('Created ' + id + ': docs/adr/' + file);
  process.exit(0);
}

if (cmd === 'docs:bump') {
  const level = getPositional(rest)[0];
  const summary = getFlag(rest, '--summary');
  if (!['patch', 'minor', 'major'].includes(level) || !summary) {
    console.error('Usage: docs:bump <patch|minor|major> --summary "<text>" [--task TASK-XXXX]');
    process.exit(1);
  }
  const verPath = join(rootDir, 'docs', 'VERSION.json');
  const ver = readJson(verPath, { docVersion: '1.0.0', appVersion: '1.0.0', history: [] });
  const parts = String(ver.docVersion).split('.').map(Number);
  const nextVer = level === 'major' ? (parts[0] + 1) + '.0.0' : level === 'minor' ? parts[0] + '.' + (parts[1] + 1) + '.0' : parts[0] + '.' + parts[1] + '.' + (parts[2] + 1);
  const taskId = getFlag(rest, '--task');
  ver.docVersion = nextVer;
  ver.updatedAt = today();
  ver.history.unshift({ version: nextVer, date: today(), level, summary, tasks: taskId ? [taskId] : [], adrs: [] });
  writeText(verPath, JSON.stringify(ver, null, 2) + '\n');
  const clPath = join(rootDir, 'docs', 'CHANGELOG.md');
  const clText = existsSync(clPath) ? readFileSync(clPath, 'utf-8') : '# Documentation Changelog\n\n';
  writeText(clPath, clText.trimEnd() + '\n\n## [v' + nextVer + '] — ' + today() + ' (`' + level + '`)\n\n- **Changes**: ' + summary + '\n');
  writeText(join(rootDir, 'docs', 'versions', 'v' + nextVer, 'SNAPSHOT.md'), '# Documentation Snapshot — v' + nextVer + '\n\n- **Date**: ' + today() + '\n- **Summary**: ' + summary + '\n');
  if (taskId) { try { updateTask(rootDir, taskId, undefined, { docVersion: nextVer }); } catch {} }
  console.log('Bumped docs to v' + nextVer);
  process.exit(0);
}

if (cmd === 'dispatch') {
  const role = getPositional(rest)[0] || 'orchestrator';
  const cfg = loadConfig(rootDir);
  const taskId = getFlag(rest, '--task');
  console.log('=== AGENTFLOW DISPATCH BRIEF ===');
  console.log('Role: ' + (cfg.prefix || 'proj') + '-' + role);
  console.log('Task: ' + (taskId || 'Latest'));
  console.log('Project: ' + (cfg.projectName || 'Project'));
  process.exit(0);
}

if (cmd === 'security:scan') {
  const report = runSecurityScan(rootDir, { allowCacheFallback: !hasFlag(rest, '--no-cache') });
  saveFindings(rootDir, report);
  if (hasFlag(rest, '--record')) appendSecurityReport(rootDir, report, getFlag(rest, '--task') || '—');
  console.log('[Security] Verdict: ' + report.verdict + ' (SCA: ' + report.auditSource + ') | critical=' + report.counts.critical + ' high=' + report.counts.high + ' moderate=' + report.counts.moderate + ' low=' + report.counts.low + ' waived=' + report.counts.waived + ' blocking=' + report.counts.blocking);
  for (const f of report.findings.filter((x) => !x.waived)) {
    console.log('  [' + f.severity.toUpperCase() + '] ' + f.id + (f.file ? ' (' + f.file + (f.line ? ':' + f.line : '') + ')' : '') + ' — ' + f.title);
  }
  if (hasFlag(rest, '--create-tasks')) {
    const reg = readJson(join(rootDir, 'docs', 'tasks', 'registry.json'), { tasks: [] });
    for (const f of report.findings.filter((x) => !x.waived && report.blockingSeverities.includes(x.severity))) {
      const exists = reg.tasks.some((t) => (t.status === 'open' || t.status === 'in_progress') && t.title.includes(f.id));
      if (!exists) {
        const created = createTask(rootDir, 'Security [' + f.severity.toUpperCase() + '] ' + f.id, 'security', f.title + ' — ' + f.detail);
        reg.tasks.push(created);
        console.log('Created remediation task: ' + created.id);
      }
    }
  }
  process.exit(exitCodeForVerdict(report.verdict));
}

if (cmd === 'dashboard') {
  const portRaw = Number(getFlag(rest, '--port') || 4310);
  startDashboard(rootDir, Number.isFinite(portRaw) ? portRaw : 4310);
} else if (cmd === 'verify') {
  const gov = validateDocs(rootDir);
  console.log('[Verify] Governance: ' + (gov.valid ? 'PASS' : 'FAIL') + ' (docs v' + gov.docVersion + ')');
  for (const e of gov.errors) console.error('  ERROR: ' + e);
  if (!gov.valid) process.exit(1);
  if (!hasFlag(rest, '--docs-only')) {
    const cfg = loadConfig(rootDir);
    const cmds = (cfg.stack && Array.isArray(cfg.stack.verifyCommands)) ? cfg.stack.verifyCommands : [];
    for (const c of cmds) {
      console.log('\n[Verify] Running: ' + c);
      if (!runVerifyCommand(rootDir, c)) {
        console.error('[Verify] FAILED at: ' + c);
        process.exit(1);
      }
    }
    console.log('\n[Verify] Running Security Gate (#6)...');
    const sec = runSecurityScan(rootDir);
    saveFindings(rootDir, sec);
    console.log('[Security] Verdict: ' + sec.verdict + ' (SCA: ' + sec.auditSource + ') | critical=' + sec.counts.critical + ' high=' + sec.counts.high + ' moderate=' + sec.counts.moderate + ' low=' + sec.counts.low + ' blocking=' + sec.counts.blocking);
    const code = exitCodeForVerdict(sec.verdict);
    if (code !== 0) process.exit(code);
    console.log('\n[Verify] ALL QUALITY GATES PASSED!');
  }
  process.exit(0);
} else {
  console.error('Unknown command: ' + cmd);
  process.exit(1);
}
