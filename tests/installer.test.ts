import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseTargets } from '../src/adapters/index.js';
import { runDoctor } from '../src/core/doctor.js';
import { executeInstall } from '../src/core/installer.js';

describe('installer & doctor', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeDir = () => {
    const d = mkdtempSync(join(tmpdir(), 'af-inst-'));
    dirs.push(d);
    return d;
  };

  it('supports dry-run, idempotent skip, --force overwrite, --wire-scripts, and doctor validation', () => {
    const d = makeDir();
    writeFileSync(
      join(d, 'package.json'),
      JSON.stringify({ name: 'sample', scripts: { test: 'echo ok' } }, null, 2)
    );

    // 1. Dry-run writes nothing
    const dry = executeInstall({
      targetDir: d,
      targets: parseTargets('all'),
      prefix: 'smp',
      dryRun: true,
      wireScripts: true,
    });
    expect(dry.createdCount).toBeGreaterThan(40);
    expect(existsSync(join(d, 'AGENTS.md'))).toBe(false);
    expect(existsSync(join(d, '.agentflow', 'orchestrator.mjs'))).toBe(false);

    // 2. Real install
    const applied = executeInstall({
      targetDir: d,
      targets: parseTargets('all'),
      prefix: 'smp',
      wireScripts: true,
    });
    expect(applied.createdCount).toBe(dry.createdCount);
    expect(applied.wiredScripts).toEqual(['orch', 'security:scan', 'dashboard']);

    const pkg = JSON.parse(readFileSync(join(d, 'package.json'), 'utf-8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.test).toBe('echo ok');
    expect(pkg.scripts.orch).toBe('node .agentflow/orchestrator.mjs');

    // 3. Doctor passes on fresh install
    const docOk = runDoctor(d);
    expect(docOk.valid).toBe(true);
    expect(docOk.errors).toHaveLength(0);

    // 4. Re-run skips user-edited files without --force
    writeFileSync(join(d, 'AGENTS.md'), '# Custom user rule\n', 'utf-8');
    const rerun = executeInstall({
      targetDir: d,
      targets: parseTargets('all'),
      prefix: 'smp',
    });
    expect(rerun.createdCount).toBe(0);
    expect(rerun.skippedCount).toBe(applied.createdCount);
    expect(readFileSync(join(d, 'AGENTS.md'), 'utf-8')).toBe(
      '# Custom user rule\n'
    );

    // 5. --force overwrites
    const forced = executeInstall({
      targetDir: d,
      targets: parseTargets('all'),
      prefix: 'smp',
      force: true,
    });
    expect(forced.overwrittenCount).toBe(applied.createdCount);
    expect(readFileSync(join(d, 'AGENTS.md'), 'utf-8')).toContain(
      'Multi-Agent Governance Rules'
    );

    // 6. Doctor detects expired waiver
    writeFileSync(
      join(d, 'docs', 'security', 'allowlist.json'),
      JSON.stringify({
        version: 1,
        waivers: [
          {
            id: 'SEC-999',
            reason: 'old',
            approvedBy: 'lead',
            expiresAt: '2020-01-01',
          },
        ],
      })
    );
    const docExpired = runDoctor(d);
    expect(docExpired.valid).toBe(false);
    expect(docExpired.errors.some((e) => e.includes('expired'))).toBe(true);
  });
});
