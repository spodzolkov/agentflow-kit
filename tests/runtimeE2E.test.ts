import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseTargets } from '../src/adapters/index.js';
import { executeInstall } from '../src/core/installer.js';

describe('generated .agentflow runtime E2E', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function runOrch(cwd: string, args: string[]) {
    return spawnSync(process.execPath, ['.agentflow/orchestrator.mjs', ...args], {
      cwd,
      encoding: 'utf-8',
      shell: false,
    });
  }

  it('executes status, task:new, adr:new, verify --docs-only, and SAST security:scan', () => {
    const dir = mkdtempSync(join(tmpdir(), 'af-e2e-'));
    dirs.push(dir);

    executeInstall({
      targetDir: dir,
      targets: parseTargets('all'),
      prefix: 'e2e',
      stackOverride: 'generic',
    });

    const st = runOrch(dir, ['status']);
    expect(st.status).toBe(0);
    expect(st.stdout).toContain('Governance: VALID');

    const tk = runOrch(dir, ['task:new', 'Add Health Endpoint', '--type', 'feature']);
    expect(tk.status).toBe(0);
    expect(tk.stdout).toContain('TASK-0002');

    const adr = runOrch(dir, ['adr:new', 'Health Schema', '--task', 'TASK-0002']);
    expect(adr.status).toBe(0);
    expect(adr.stdout).toContain('ADR-0002');

    const ver = runOrch(dir, ['verify', '--docs-only']);
    expect(ver.status).toBe(0);
    expect(ver.stdout).toContain('Governance: PASS');

    // Clean generic repo passes security:scan
    const secOk = runOrch(dir, ['security:scan']);
    expect(secOk.status).toBe(0);
    expect(secOk.stdout).toContain('Verdict: PASS');

    // Inject fake AWS key -> security:scan MUST FAIL with exit code 1
    writeFileSync(
      join(dir, 'app.js'),
      'export const leak = "AKIA1234567890ABCDEF";\n',
      'utf-8'
    );
    const secFail = runOrch(dir, ['security:scan']);
    expect(secFail.status).toBe(1);
    expect(secFail.stdout).toContain('SEC-001');
  });
});
