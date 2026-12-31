import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';

const SCANNABLE_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.py', '.go', '.rs', '.json']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.agentflow', 'coverage', '.venv', 'venv', 'target']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function ensureParent(filePath) {
  mkdirSync(dirname(filePath), { recursive: true });
}

function lineNumber(text, index) {
  let ln = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') ln++;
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
    /\.test\.[a-z]+$/i.test(rel) ||
    /_test\.(?:py|go)$/i.test(rel)
  );
}

export function resolveNpmSpawnSpec(args) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /\.(?:js|cjs|mjs)$/i.test(npmExecPath) && existsSync(npmExecPath)) {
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
    const rel = relative(rootDir, full).replace(/\\/g, '/');
    if (isTestFile(rel) || rel.startsWith('docs/')) continue;
    if (rel === 'src/templates/runtimeTemplates.ts') continue;
    if (rel === 'src/orchestrator/securityScanner.ts') continue;
    const text = readFileSync(full, 'utf-8');

    const secretRules = [
      ['Private key header', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
      ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
      ['GitHub PAT', /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/],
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

    if (/\.(?:ts|tsx|js|mjs|cjs)$/.test(rel)) {
      const evalRe = /\b(?:eval\s*\(|new\s+Function\s*\()/g;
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

      const domRe = /(?:dangerouslySetInnerHTML|\bdocument\.write\s*\(|\.outerHTML\s*=)/g;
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

      const shellTrueRe = /\b(?:spawn|spawnSync)\s*\([\s\S]{0,240}?\bshell\s*:\s*true\b/g;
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

      const protoRe = /(?:\b__proto__\b|\bconstructor\.prototype\b)/g;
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
          writeFileSync(cachePath, JSON.stringify({ cachedAt: now.toISOString(), auditJson: parsed }, null, 2) + '\n', 'utf-8');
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
  writeFileSync(p, JSON.stringify(report, null, 2) + '\n', 'utf-8');
}

export function appendSecurityReport(rootDir, report, taskId = '—') {
  const p = join(rootDir, 'docs', 'security', 'SECURITY_REPORTS.md');
  ensureParent(p);
  if (!existsSync(p)) {
    writeFileSync(p, '# Security Audit Reports\n\n| Date | Task | SCA Source | Critical | High | Moderate | Low | Waived | Verdict | Notes |\n| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n', 'utf-8');
  }
  const note = report.auditError
    ? String(report.auditError).replace(/\|/g, '/').replace(/\r?\n/g, ' ').slice(0, 120)
    : (report.counts.blocking > 0 ? 'Blocking findings: ' + report.counts.blocking : 'No blocking findings');
  const row = '| ' + report.scannedAt.slice(0, 10) + ' | ' + taskId + ' | `' + report.auditSource + '` | ' +
    report.counts.critical + ' | ' + report.counts.high + ' | ' + report.counts.moderate + ' | ' +
    report.counts.low + ' | ' + report.counts.waived + ' | `' + report.verdict + '` | ' + note + ' |\n';
  writeFileSync(p, readFileSync(p, 'utf-8').trimEnd() + '\n' + row, 'utf-8');
}

export function exitCodeForVerdict(verdict) {
  if (verdict === 'PASS') return 0;
  if (verdict === 'FAIL') return 1;
  return 2;
}
