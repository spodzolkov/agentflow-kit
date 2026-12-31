import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveProjectName,
  detectStack,
  slugifyPrefix,
} from '../src/core/stackDetector.js';

describe('stackDetector', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const makeDir = () => {
    const d = mkdtempSync(join(tmpdir(), 'af-stack-'));
    dirs.push(d);
    return d;
  };

  it('detects node projects with pnpm/yarn/npm and available scripts', () => {
    const d = makeDir();
    writeFileSync(
      join(d, 'package.json'),
      JSON.stringify({
        name: '@acme/web-app',
        scripts: { typecheck: 'tsc', test: 'vitest', build: 'vite build' },
      })
    );
    writeFileSync(join(d, 'pnpm-lock.yaml'), '');
    const profile = detectStack(d);
    expect(profile.kind).toBe('node');
    expect(profile.packageManager).toBe('pnpm');
    expect(profile.verifyCommands).toEqual([
      'pnpm run typecheck',
      'pnpm run test',
      'pnpm run build',
    ]);
    expect(profile.scaParser).toBe('npm');
    expect(deriveProjectName(d)).toBe('web-app');
    expect(slugifyPrefix('@acme/My Web_App!')).toBe('my-web-app');
  });

  it('detects python, go, rust, and generic repositories', () => {
    const py = makeDir();
    writeFileSync(join(py, 'pyproject.toml'), '[project]\nname="x"\n');
    expect(detectStack(py).kind).toBe('python');
    expect(detectStack(py).scaParser).toBe('pip-audit');

    const go = makeDir();
    writeFileSync(join(go, 'go.mod'), 'module example.com/app\n');
    expect(detectStack(go).kind).toBe('go');
    expect(detectStack(go).scaParser).toBe('govulncheck');

    const rs = makeDir();
    writeFileSync(join(rs, 'Cargo.toml'), '[package]\nname="app"\n');
    expect(detectStack(rs).kind).toBe('rust');
    expect(detectStack(rs).scaParser).toBe('cargo-audit');

    const gen = makeDir();
    expect(detectStack(gen).kind).toBe('generic');
    expect(detectStack(gen).scaParser).toBe('none');
    expect(detectStack(gen, 'python').kind).toBe('python');
  });
});
