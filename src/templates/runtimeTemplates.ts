import type { GeneratedFile, InstallContext } from '../core/types.js';

const SECURITY_SCANNER_MJS = `import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';

const SCANNABLE_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.py', '.go', '.rs', '.json']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.agentflow', 'coverage', '.venv', 'venv', 'target']);
const ISO_DATE_RE = /^\\d{4}-\\d{2}-\\d{2}$/;

function todayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function ensureParent(filePath) {
  mkdirSync(dirname(filePath), { recursive: true });
}

function lineNumber(text, index) {
  let ln = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\\n') ln++;
  }
  return ln;
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const items = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      if (SKIP_DIRS.has(item.name)) continue;
      walkFiles(full, out);
    } else if (item.isFile() && SCANNABLE_EXTS.has(extname(item.name))) {
      out.push(full);
    }
  }
  return out;
}

function isTestFile(rel) {
  return (
    rel.startsWith('tests/') ||
    rel.includes('/__tests__/') ||
    /\\.test\\.[a-z]+$/i.test(rel) ||
    /_test\\.(?:py|go)$/i.test(rel)
  );
}

export function resolveNpmSpawnSpec(args) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /\\.(?:js|cjs|mjs)$/i.test(npmExecPath) && existsSync(npmExecPath)) {
    return { command: process.execPath, args: [npmExecPath, ...args] };
  }
  if (process.platform === 'win32') {
    const bundled = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(bundled)) {
      return { command: process.execPath, args: [bundled, ...args] };
    }
    return { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'npm.cmd', ...args] };
  }
  return { command: 'npm', args };
}

export function loadConfig(rootDir) {
  const p = join(rootDir, '.agentflow', 'config.json');
  if (!existsSync(p)) {
    return {
      stack: { kind: 'generic', scaCommand: [], scaParser: 'none' },
      security: { blockingSeverities: ['critical', 'high'], cacheTtlHours: 24 },
    };
  }
  return JSON.parse(readFileSync(p, 'utf-8'));
}

export function loadAllowlist(rootDir) {
  const p = join(rootDir, 'docs', 'security', 'allowlist.json');
  if (!existsSync(p)) return { allowlist: { version: 1, waivers: [] } };
  try {
    const raw = JSON.parse(readFileSync(p, 'utf-8'));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.waivers)) {
      return { allowlist: { version: 1, waivers: [] }, parseError: 'allowlist.json must have a waivers array' };
    }
    return { allowlist: raw };
  } catch (err) {
    return { allowlist: { version: 1, waivers: [] }, parseError: String(err.message || err) };
  }
}

export function evaluateWaivers(allowlist, now = new Date()) {
  const activeWaivers = [];
  const expiredWaivers = [];
  const findings = [];
  const today = todayIso(now);

  for (const w of allowlist.waivers) {
    const ok =
      w &&
      typeof w.id === 'string' && w.id.trim() &&
      typeof w.reason === 'string' && w.reason.trim() &&
      typeof w.approvedBy === 'string' && w.approvedBy.trim() &&
      typeof w.expiresAt === 'string' && ISO_DATE_RE.test(w.expiresAt.trim());
    if (!ok) {
      findings.push({
        id: 'WAIVER-INVALID:' + ((w && w.id) || 'unknown'),
        ruleId: 'WAIVER-INVALID',
        category: 'waiver',
        severity: 'critical',
        title: 'Invalid waiver entry in allowlist.json',
        detail: 'Required fields: id, reason, approvedBy, expiresAt (YYYY-MM-DD).',
        file: 'docs/security/allowlist.json',
      });
      continue;
    }
    if (w.expiresAt.trim() < today) {
      expiredWaivers.push(w);
      findings.push({
        id: 'WAIVER-EXPIRED:' + w.id,
        ruleId: 'WAIVER-EXPIRED',
        category: 'waiver',
        severity: 'critical',
        title: 'Expired waiver: ' + w.id,
        detail: 'Expired on ' + w.expiresAt + ' (today ' + today + ').',
        file: 'docs/security/allowlist.json',
      });
      continue;
    }
    activeWaivers.push(w);
  }
  return { activeWaivers, expiredWaivers, findings };
}

function runInternalSast(rootDir) {
  const findings = [];
  const files = walkFiles(rootDir);
  for (const full of files) {
    const rel = relative(rootDir, full).replace(/\\\\/g, '/');
    if (isTestFile(rel) || rel.startsWith('docs/')) continue;
    if (rel === 'src/templates/runtimeTemplates.ts') continue;
    if (rel === 'src/orchestrator/securityScanner.ts') continue;
    const text = readFileSync(full, 'utf-8');

    const secretRules = [
      ['Private key header', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
      ['AWS access key', /\\bAKIA[0-9A-Z]{16}\\b/],
      ['GitHub PAT', /\\bgh[pousr]_[A-Za-z0-9_]{36,}\\b/],
    ];
    for (const [label, re] of secretRules) {
      const m = re.exec(text);
      if (m) {
        const ln = lineNumber(text, m.index);
        findings.push({
          id: 'SEC-001:' + rel + ':' + ln,
          ruleId: 'SEC-001',
          category: 'sast',
          severity: 'critical',
          title: 'Possible hardcoded secret (' + label + ')',
          detail: 'Matched ' + label + ' in ' + rel + ':' + ln,
          file: rel,
          line: ln,
          remediation: 'Remove secret and read from environment variables.',
        });
      }
    }

    if (/\\.(?:ts|tsx|js|mjs|cjs)$/.test(rel)) {
      const evalRe = /\\b(?:eval\\s*\\(|new\\s+Function\\s*\\()/g;
      let m;
      while ((m = evalRe.exec(text)) !== null) {
        const ln = lineNumber(text, m.index);
        findings.push({
          id: 'SEC-002:' + rel + ':' + ln,
          ruleId: 'SEC-002',
          category: 'sast',
          severity: 'high',
          title: 'Dynamic code execution',
          detail: 'Found ' + m[0].trim(),
          file: rel,
          line: ln,
          remediation: 'Avoid eval/new Function; use safe parsers.',
        });
      }

      const domRe = /(?:dangerouslySetInnerHTML|\\bdocument\\.write\\s*\\(|\\.outerHTML\\s*=)/g;
      while ((m = domRe.exec(text)) !== null) {
        const ln = lineNumber(text, m.index);
        findings.push({
          id: 'SEC-003:' + rel + ':' + ln,
          ruleId: 'SEC-003',
          category: 'sast',
          severity: 'high',
          title: 'Unsafe DOM HTML sink',
          detail: 'Found ' + m[0].trim(),
          file: rel,
          line: ln,
          remediation: 'Use safe rendering or textContent.',
        });
      }

      const shellTrueRe = /\\b(?:spawn|spawnSync)\\s*\\([\\s\\S]{0,240}?\\bshell\\s*:\\s*true\\b/g;
      while ((m = shellTrueRe.exec(text)) !== null) {
        const ln = lineNumber(text, m.index);
        findings.push({
          id: 'SEC-004:' + rel + ':shell:' + ln,
          ruleId: 'SEC-004',
          category: 'sast',
          severity: 'high',
          title: 'Unsafe shell: true option in spawn/spawnSync (DEP0190)',
          detail: 'Use shell: false and explicit argument arrays.',
          file: rel,
          line: ln,
          remediation: 'Switch to shell: false.',
        });
      }

      const protoRe = /(?:\\b__proto__\\b|\\bconstructor\\.prototype\\b)/g;
      while ((m = protoRe.exec(text)) !== null) {
        const ln = lineNumber(text, m.index);
        findings.push({
          id: 'SEC-007:' + rel + ':' + ln,
          ruleId: 'SEC-007',
          category: 'sast',
          severity: 'high',
          title: 'Potential prototype pollution gadget',
          detail: 'Found ' + m[0],
          file: rel,
          line: ln,
          remediation: 'Use Map or Object.create(null).',
        });
      }
    }
  }
  return findings;
}

function parseNpmAudit(raw, rootDir) {
  if (!raw || typeof raw !== 'object' || !raw.vulnerabilities || typeof raw.vulnerabilities !== 'object') {
    return null;
  }
  let runtime = new Set();
  const pkgPath = join(rootDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      runtime = new Set(Object.keys(pkg.dependencies || {}));
    } catch {}
  }
  const out = [];
  for (const [pkgName, info] of Object.entries(raw.vulnerabilities)) {
    const sev = ['critical', 'high', 'moderate', 'low'].includes(String(info.severity).toLowerCase())
      ? String(info.severity).toLowerCase()
      : 'low';
    const scope = runtime.has(pkgName) ? 'runtime' : 'dev';
    const via = Array.isArray(info.via) ? info.via : [];
    const adv = via.find((v) => v && typeof v === 'object');
    const title = adv && adv.title ? adv.title : 'Vulnerable dependency';
    const advId = adv && typeof adv.url === 'string' && adv.url.match(/GHSA-[a-z0-9-]+/i)
      ? adv.url.match(/GHSA-[a-z0-9-]+/i)[0]
      : pkgName;
    out.push({
      id: 'SCA:' + pkgName + ':' + advId,
      ruleId: 'SCA-NPM-AUDIT',
      category: 'sca',
      severity: sev,
      title: pkgName + ' (' + scope + ') — ' + title,
      detail: 'Range: ' + String(info.range || '*'),
      packageName: pkgName,
      dependencyScope: scope,
      remediation: info.fixAvailable ? 'Run npm audit fix or upgrade package' : 'Evaluate replacement or approved waiver',
    });
  }
  return out;
}

function runSca(rootDir, config, allowCacheFallback, now) {
  const stack = config.stack || {};
  const parser = stack.scaParser || 'none';
  if (parser === 'none') {
    return { source: 'skipped', findings: [] };
  }
  const cachePath = join(rootDir, 'docs', 'security', 'audit-cache.json');
  const ttlHours = (config.security && config.security.cacheTtlHours) || 24;
  let liveError = '';

  if (parser === 'npm') {
    const spec = resolveNpmSpawnSpec(['audit', '--json']);
    const res = spawnSync(spec.command, spec.args, {
      cwd: rootDir,
      encoding: 'utf-8',
      shell: false,
      timeout: 45000,
      maxBuffer: 10 * 1024 * 1024,
    });
    if (res.stdout && res.stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(res.stdout);
        const findings = parseNpmAudit(parsed, rootDir);
        if (findings !== null) {
          ensureParent(cachePath);
          writeFileSync(cachePath, JSON.stringify({ cachedAt: now.toISOString(), auditJson: parsed }, null, 2) + '\\n', 'utf-8');
          return { source: 'live', findings };
        }
        liveError = (parsed.error && parsed.error.summary) || parsed.message || 'Invalid npm audit output';
      } catch (e) {
        liveError = String(e.message || e);
      }
    } else {
      liveError = (res.error && res.error.message) || (res.stderr || '').trim() || 'npm audit unavailable';
    }
  } else {
    const cmd = Array.isArray(stack.scaCommand) ? stack.scaCommand : [];
    if (cmd.length > 0) {
      const res = spawnSync(cmd[0], cmd.slice(1), {
        cwd: rootDir,
        encoding: 'utf-8',
        shell: false,
        timeout: 45000,
      });
      if (res.error) {
        liveError = res.error.message;
      } else if (res.status === 0) {
        return { source: 'live', findings: [] };
      } else {
        return {
          source: 'live',
          findings: [{
            id: 'SCA:' + parser + ':advisory',
            ruleId: 'SCA-' + parser.toUpperCase(),
            category: 'sca',
            severity: 'high',
            title: parser + ' reported vulnerabilities',
            detail: (res.stdout || res.stderr || '').slice(0, 400),
            remediation: 'Run ' + cmd.join(' ') + ' locally and fix reported advisories.',
          }],
        };
      }
    }
  }

  if (allowCacheFallback && parser === 'npm' && existsSync(cachePath)) {
    try {
      const cached = JSON.parse(readFileSync(cachePath, 'utf-8'));
      const ageMs = now.getTime() - new Date(cached.cachedAt).getTime();
      if (ageMs >= 0 && ageMs <= ttlHours * 3600 * 1000) {
        const findings = parseNpmAudit(cached.auditJson, rootDir);
        if (findings !== null) {
          return { source: 'cache', findings, error: 'Using cached audit from ' + cached.cachedAt + ' (' + liveError + ')' };
        }
      }
    } catch {}
  }

  return { source: 'unavailable', findings: [], error: liveError || 'SCA unavailable and no fresh cache' };
}

export function runSecurityScan(rootDir, options = {}) {
  const now = options.now || new Date();
  const config = loadConfig(rootDir);
  const blockingSeverities = (config.security && config.security.blockingSeverities) || ['critical', 'high'];
  const blockingSet = new Set(blockingSeverities);

  const { allowlist, parseError } = loadAllowlist(rootDir);
  const waiverEval = evaluateWaivers(allowlist, now);
  const waiverFindings = [...waiverEval.findings];
  if (parseError) {
    waiverFindings.push({
      id: 'WAIVER-INVALID:allowlist',
      ruleId: 'WAIVER-INVALID',
      category: 'waiver',
      severity: 'critical',
      title: 'Invalid allowlist.json',
      detail: parseError,
      file: 'docs/security/allowlist.json',
    });
  }

  const sastFindings = runInternalSast(rootDir);
  const sca = runSca(rootDir, config, options.allowCacheFallback !== false, now);
  const findings = [...waiverFindings, ...sastFindings, ...sca.findings];

  const counts = { critical: 0, high: 0, moderate: 0, low: 0, waived: 0, blocking: 0 };
  for (const f of findings) {
    const matched = waiverEval.activeWaivers.find((w) => w.id === f.id || w.id === f.ruleId);
    if (matched && f.category !== 'waiver') {
      f.waived = true;
      f.waiverReason = matched.reason;
      counts.waived++;
      continue;
    }
    counts[f.severity]++;
    if (blockingSet.has(f.severity)) counts.blocking++;
  }

  let verdict = 'PASS';
  if (counts.blocking > 0) verdict = 'FAIL';
  else if (sca.source === 'unavailable') verdict = 'BLOCKED';

  return {
    scannedAt: now.toISOString(),
    verdict,
    blockingSeverities,
    auditSource: sca.source,
    auditError: sca.error,
    counts,
    findings,
    activeWaivers: waiverEval.activeWaivers,
    expiredWaivers: waiverEval.expiredWaivers,
  };
}

export function saveFindings(rootDir, report) {
  const p = join(rootDir, 'docs', 'security', 'findings.json');
  ensureParent(p);
  writeFileSync(p, JSON.stringify(report, null, 2) + '\\n', 'utf-8');
}

export function appendSecurityReport(rootDir, report, taskId = '—') {
  const p = join(rootDir, 'docs', 'security', 'SECURITY_REPORTS.md');
  ensureParent(p);
  if (!existsSync(p)) {
    writeFileSync(p, '# Security Audit Reports\\n\\n| Date | Task | SCA Source | Critical | High | Moderate | Low | Waived | Verdict | Notes |\\n| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\\n', 'utf-8');
  }
  const note = report.auditError
    ? String(report.auditError).replace(/\\|/g, '/').replace(/\\r?\\n/g, ' ').slice(0, 120)
    : (report.counts.blocking > 0 ? 'Blocking findings: ' + report.counts.blocking : 'No blocking findings');
  const row = '| ' + report.scannedAt.slice(0, 10) + ' | ' + taskId + ' | \`' + report.auditSource + '\` | ' +
    report.counts.critical + ' | ' + report.counts.high + ' | ' + report.counts.moderate + ' | ' +
    report.counts.low + ' | ' + report.counts.waived + ' | \`' + report.verdict + '\` | ' + note + ' |\\n';
  writeFileSync(p, readFileSync(p, 'utf-8').trimEnd() + '\\n' + row, 'utf-8');
}

export function exitCodeForVerdict(verdict) {
  if (verdict === 'PASS') return 0;
  if (verdict === 'FAIL') return 1;
  return 2;
}
`;

const DASHBOARD_MJS = `import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAllowlist, runSecurityScan, saveFindings, appendSecurityReport } from './security-scanner.mjs';

function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try { return JSON.parse(readFileSync(filePath, 'utf-8')); } catch { return fallback; }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function renderHtml(projectName) {
  return '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8" />' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0" />' +
    '<title>' + projectName + ' — AgentFlow Dashboard</title>' +
    '<style>' +
    ':root{--bg:#f4f5f7;--card:#fff;--border:#e2e6ec;--text:#1a1d21;--muted:#5c6370;--accent:#64ad18;--ok:#15803d;--ok-bg:#dcfce7;--err:#b91c1c;--err-bg:#fee2e2;--warn:#b45309;--warn-bg:#fef3c7}' +
    '[data-theme="dark"]{--bg:#121212;--card:#1e1e1e;--border:#2f2f2f;--text:#f5f5f5;--muted:#a8a8a8;--accent:#78c228;--ok:#86efac;--ok-bg:#14532d;--err:#fca5a5;--err-bg:#7f1d1d;--warn:#fcd34d;--warn-bg:#78350f}' +
    '*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);font-size:14px}' +
    'header{display:flex;justify-content:space-between;align-items:center;padding:12px 20px;background:var(--card);border-bottom:1px solid var(--border)}' +
    'main{max-width:1280px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:14px}' +
    '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}' +
    '.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px}' +
    'button{padding:6px 12px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);cursor:pointer}' +
    '.primary{background:var(--accent);color:#fff;border-color:var(--accent);font-weight:600}' +
    '.badge{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:700}' +
    '.PASS,.done{background:var(--ok-bg);color:var(--ok)}.FAIL,.BLOCKED,.high,.critical{background:var(--err-bg);color:var(--err)}.moderate,.pending{background:var(--warn-bg);color:var(--warn)}' +
    'table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border)}' +
    '</style></head><body>' +
    '<header><strong>' + projectName + ' — AgentFlow Dashboard</strong>' +
    '<div style="display:flex;gap:8px"><button id="scanBtn" class="primary">Run Security Scan</button><button id="themeBtn">Theme</button></div></header>' +
    '<main><div class="grid" id="kpis"></div><div class="card"><h3>Tasks</h3><div id="tasks"></div></div>' +
    '<div class="card"><h3>Security Findings</h3><div id="findings"></div></div></main>' +
    '<script>' +
    'const esc=s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");' +
    'async function load(){const r=await fetch("/api/overview");const d=await r.json();' +
    'const sec=d.security?d.security.verdict:"PENDING";' +
    'document.getElementById("kpis").innerHTML=' +
    '"<div class=\\"card\\"><small>Docs Version</small><h2>v"+esc(d.version.docVersion)+"</h2></div>"+' +
    '"<div class=\\"card\\"><small>Tasks</small><h2>"+esc(d.tasks.tasks.length)+"</h2></div>"+' +
    '"<div class=\\"card\\"><small>Security Gate</small><h2><span class=\\"badge "+esc(sec)+"\\">"+esc(sec)+"</span></h2></div>"+' +
    '"<div class=\\"card\\"><small>Waivers</small><h2>"+esc((d.allowlist.waivers||[]).length)+"</h2></div>";' +
    'const trows=(d.tasks.tasks||[]).map(t=>"<tr><td><b>"+esc(t.id)+"</b></td><td>"+esc(t.title)+"</td><td>"+esc(t.type)+"</td><td><span class=\\"badge "+esc(t.status)+"\\">"+esc(t.status)+"</span></td><td>"+esc(t.testStatus||"pending")+"</td><td>"+esc(t.securityStatus||"pending")+"</td></tr>").join("");' +
    'document.getElementById("tasks").innerHTML="<table><thead><tr><th>ID</th><th>Title</th><th>Type</th><th>Status</th><th>Tests</th><th>Security</th></tr></thead><tbody>"+trows+"</tbody></table>";' +
    'const frows=((d.security&&d.security.findings)||[]).map(f=>"<tr><td><span class=\\"badge "+esc(f.severity)+"\\">"+esc(f.severity)+"</span></td><td>"+esc(f.id)+"</td><td>"+esc(f.title)+"</td></tr>").join("");' +
    'document.getElementById("findings").innerHTML=frows?"<table><thead><tr><th>Severity</th><th>ID</th><th>Title</th></tr></thead><tbody>"+frows+"</tbody></table>":"<p>No security findings.</p>";}' +
    'document.getElementById("scanBtn").onclick=async()=>{await fetch("/api/security/scan",{method:"POST"});await load();};' +
    'document.getElementById("themeBtn").onclick=()=>{const r=document.documentElement;r.dataset.theme=r.dataset.theme==="dark"?"light":"dark";};' +
    'load();' +
    '</script></body></html>';
}

export function startDashboard(rootDir, port = 4310) {
  const config = readJson(join(rootDir, '.agentflow', 'config.json'), { projectName: 'Project' });
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1:' + port);
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderHtml(String(config.projectName || 'Project').replace(/[<>]/g, '')));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/overview') {
      sendJson(res, 200, {
        config,
        version: readJson(join(rootDir, 'docs', 'VERSION.json'), { docVersion: '1.0.0', history: [] }),
        tasks: readJson(join(rootDir, 'docs', 'tasks', 'registry.json'), { lastNumber: 0, tasks: [] }),
        allowlist: loadAllowlist(rootDir).allowlist,
        security: readJson(join(rootDir, 'docs', 'security', 'findings.json'), null),
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/security/scan') {
      const report = runSecurityScan(rootDir);
      saveFindings(rootDir, report);
      appendSecurityReport(rootDir, report, 'dashboard');
      sendJson(res, 200, report);
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  });

  server.listen(port, '127.0.0.1', () => {
    console.log('AgentFlow Dashboard running at http://127.0.0.1:' + port);
  });
  return server;
}
`;

const ORCHESTRATOR_MJS = `#!/usr/bin/env node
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
      '| [' + t.id + '](./' + t.id + '.md) | ' + t.title + ' | \`' + t.type + '\` | \`' + t.status +
      '\` | ' + ((t.adrs && t.adrs.length) ? t.adrs.join(', ') : '—') +
      ' | ' + (t.docVersion ? 'v' + t.docVersion : '—') +
      ' | \`' + (t.testStatus || 'pending') + '\` | \`' + (t.securityStatus || 'pending') + '\` | ' + t.updatedAt + ' |'
    );
  }
  return lines.join('\\n') + '\\n';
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
  writeText(regPath, JSON.stringify(reg, null, 2) + '\\n');
  writeText(join(rootDir, 'docs', 'tasks', 'HISTORY.md'), renderHistory(reg));
  writeText(
    join(rootDir, 'docs', 'tasks', id + '.md'),
    '# ' + id + ': ' + title + '\\n\\n- **Type**: \`' + type + '\`\\n- **Status**: \`open\`\\n- **Created**: ' + date +
    '\\n\\n## Goal & Scope\\n\\n' + (summary || '_Describe task scope._') +
    '\\n\\n## Dialogue & Agreed Decisions\\n\\n_Pending._\\n\\n## Related ADRs\\n\\n_None._\\n\\n## Changed Files\\n\\n_Pending._\\n\\n## QA Verification\\n\\n- Status: \`pending\`\\n'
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
  writeText(regPath, JSON.stringify(reg, null, 2) + '\\n');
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
  if (!/^\\d+\\.\\d+\\.\\d+$/.test(ver.docVersion || '')) {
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
  const parts = cmdLine.trim().split(/\\s+/);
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
  const existing = readdirSync(adrDir).filter((f) => /^ADR-\\d{4}/.test(f));
  let max = 0;
  for (const f of existing) { const m = f.match(/^ADR-(\\d{4})/); if (m) max = Math.max(max, Number(m[1])); }
  const id = 'ADR-' + String(max + 1).padStart(4, '0');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'decision';
  const file = id + '-' + slug + '.md';
  const taskId = getFlag(rest, '--task');
  writeText(
    join(adrDir, file),
    '# ' + id + ': ' + title + '\\n\\n- **Status**: Accepted\\n- **Date**: ' + today() + '\\n- **Task**: ' + (taskId || 'N/A') +
    '\\n\\n## Context\\n\\n_Pending._\\n\\n## Decision\\n\\n_Pending._\\n\\n## Alternatives Considered\\n\\n- _Pending._\\n\\n## Consequences\\n\\n- _Pending._\\n'
  );
  const idxPath = join(adrDir, 'INDEX.md');
  const idxText = existsSync(idxPath) ? readFileSync(idxPath, 'utf-8') : '# ADR Index\\n\\n| ID | Title | Status | Task | Date |\\n| :--- | :--- | :--- | :--- | :--- |\\n';
  writeText(idxPath, idxText.trimEnd() + '\\n| [' + id + '](./' + file + ') | ' + title + ' | Accepted | ' + (taskId || '—') + ' | ' + today() + ' |\\n');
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
  writeText(verPath, JSON.stringify(ver, null, 2) + '\\n');
  const clPath = join(rootDir, 'docs', 'CHANGELOG.md');
  const clText = existsSync(clPath) ? readFileSync(clPath, 'utf-8') : '# Documentation Changelog\\n\\n';
  writeText(clPath, clText.trimEnd() + '\\n\\n## [v' + nextVer + '] — ' + today() + ' (\`' + level + '\`)\\n\\n- **Changes**: ' + summary + '\\n');
  writeText(join(rootDir, 'docs', 'versions', 'v' + nextVer, 'SNAPSHOT.md'), '# Documentation Snapshot — v' + nextVer + '\\n\\n- **Date**: ' + today() + '\\n- **Summary**: ' + summary + '\\n');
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
      console.log('\\n[Verify] Running: ' + c);
      if (!runVerifyCommand(rootDir, c)) {
        console.error('[Verify] FAILED at: ' + c);
        process.exit(1);
      }
    }
    console.log('\\n[Verify] Running Security Gate (#6)...');
    const sec = runSecurityScan(rootDir);
    saveFindings(rootDir, sec);
    console.log('[Security] Verdict: ' + sec.verdict + ' (SCA: ' + sec.auditSource + ') | critical=' + sec.counts.critical + ' high=' + sec.counts.high + ' moderate=' + sec.counts.moderate + ' low=' + sec.counts.low + ' blocking=' + sec.counts.blocking);
    const code = exitCodeForVerdict(sec.verdict);
    if (code !== 0) process.exit(code);
    console.log('\\n[Verify] ALL QUALITY GATES PASSED!');
  }
  process.exit(0);
} else {
  console.error('Unknown command: ' + cmd);
  process.exit(1);
}
`;

export function generateRuntimeFiles(ctx: InstallContext): GeneratedFile[] {
  const config = {
    version: 1,
    projectName: ctx.projectName,
    prefix: ctx.prefix,
    targets: ctx.targets,
    stack: ctx.stack,
    security: {
      blockingSeverities: ['critical', 'high'],
      cacheTtlHours: 24,
    },
  };

  return [
    {
      path: '.agentflow/config.json',
      content: JSON.stringify(config, null, 2) + '\n',
      source: 'runtime',
    },
    {
      path: '.agentflow/security-scanner.mjs',
      content: SECURITY_SCANNER_MJS,
      source: 'runtime',
    },
    {
      path: '.agentflow/dashboard.mjs',
      content: DASHBOARD_MJS,
      source: 'runtime',
    },
    {
      path: '.agentflow/orchestrator.mjs',
      content: ORCHESTRATOR_MJS,
      source: 'runtime',
    },
  ];
}
